import { assert, describe, it } from "@effect/vitest";
import {
  allCommands,
  jsonSchema,
  runsInDaemon,
  ViewportRequest,
  type AnyCommand,
  type DaemonEvent,
} from "@exhuman/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { invoke, invokeAny } from "~/rpc/commands";
import { ExhClient } from "~/rpc/ExhClient";
import * as FrameRenderer from "./FrameRenderer";
import { layerClient } from "./layer";
import { sample } from "./sample";

const layer = () =>
  layerClient(
    { latency: 0, sessions: [{ name: "hero", preset: "asian" }] },
    FrameRenderer.layerStub,
  );

const web = { client: "web.test", session: "hero" };

const exampleInput = (command: AnyCommand) =>
  command.examples.find((example) => example.input !== undefined)?.input ??
  sample(jsonSchema(command.input));

const SKIP_EXAMPLE = new Set([
  "session.open",
  "session.close",
  "daemon.stop",
  "session.reset",
  "run",
]);

describe("fake daemon through ExhRpcs", () => {
  it.effect("answers every daemon command with output its contract decodes", () =>
    Effect.gen(function* () {
      const failures: Array<string> = [];
      for (const command of allCommands.filter(
        (entry) => runsInDaemon(entry) && !SKIP_EXAMPLE.has(entry.name),
      )) {
        const result = yield* invokeAny(command, exampleInput(command), web).pipe(Effect.result);
        if (result._tag === "Failure") {
          const tag = result.failure._tag;
          if (tag !== "NotFound" && tag !== "FeatureUnavailable" && tag !== "InvalidInput") {
            failures.push(`${command.name}: ${tag} ${result.failure.message}`);
          }
        }
      }
      assert.deepStrictEqual(failures, []);
    }).pipe(Effect.provide(layer())),
  );

  it.effect("journals edits, announces them and undoes them", () =>
    Effect.gen(function* () {
      const client = yield* ExhClient;
      const events = yield* client["Events.Subscribe"]({}).pipe(
        Stream.take(4),
        Stream.runCollect,
        Effect.forkChild,
      );
      yield* Effect.yieldNow;
      const set = yield* invoke("body.set", { values: { waist: 80 } }, web);
      assert.strictEqual(set.change?.revision, 1);
      assert.deepStrictEqual(set.change?.changed, ["targets.9"]);
      const params = yield* invoke("body.params", {}, web);
      const waist = params.output.controls.find((control) =>
        Schema.is(Schema.Struct({ key: Schema.Literal("waist"), value: Schema.Number }))(control),
      );
      assert.isDefined(waist);
      const undone = yield* invoke("undo", {}, web);
      assert.strictEqual(undone.output.undone[0]?.command, "body.set");
      const collected: ReadonlyArray<DaemonEvent> = yield* Fiber.join(events);
      assert.deepStrictEqual(
        collected.map((event) => event.type),
        ["hello", "state.changed", "command", "command"],
      );
      const changed = collected[1];
      assert.isTrue(changed?.type === "state.changed" && changed.client === "web.test");
    }).pipe(Effect.provide(layer())),
  );

  it.effect("merges steps that share a coalesce key into one undo step", () =>
    Effect.gen(function* () {
      for (const waist of [70, 71, 72]) {
        yield* invoke("body.set", { values: { waist } }, { ...web, coalesce: "drag-waist" });
      }
      const history = yield* invoke("history", {}, web);
      assert.strictEqual(history.output.undo.length, 1);
      assert.strictEqual(history.output.revision, 3);
      yield* invoke("undo", {}, web);
      const state = yield* invoke("state.get", { path: "targets", depth: 1 }, web);
      assert.deepStrictEqual(state.output.value, { 0: 158, 9: 66 });
    }).pipe(Effect.provide(layer())),
  );

  it.effect("restores snapshots exactly and reports the diff", () =>
    Effect.gen(function* () {
      yield* invoke("snapshot.create", { name: "before" }, web);
      yield* invoke("hair.color", { color: "#7b4731" }, web);
      const diff = yield* invoke("snapshot.diff", { name: "before" }, web);
      assert.isFalse(diff.output.equal);
      assert.deepStrictEqual(
        diff.output.diff.map((entry) => entry.path),
        ["look.hairColor"],
      );
      yield* invoke("snapshot.restore", { name: "before" }, web);
      const again = yield* invoke("snapshot.diff", { name: "before" }, web);
      assert.isTrue(again.output.equal);
    }).pipe(Effect.provide(layer())),
  );

  it.effect("fails with tagged contract errors", () =>
    Effect.gen(function* () {
      const range = yield* invoke("body.set", { values: { waist: 400 } }, web).pipe(Effect.flip);
      assert.strictEqual(range._tag, "InvalidInput");
      const input = yield* invoke("hair.color", { color: "brown" }, web).pipe(Effect.flip);
      assert.isTrue(input._tag === "InvalidInput" && input.issues?.[0]?.path === "color");
      const missing = yield* invoke("snapshot.restore", { name: "nope" }, web).pipe(Effect.flip);
      assert.strictEqual(missing._tag, "NotFound");
      const cli = yield* invoke("setup", { check: true }, web).pipe(Effect.flip);
      assert.strictEqual(cli._tag, "FeatureUnavailable");
      const session = yield* invoke("body.params", {}, { ...web, session: "ghost" }).pipe(
        Effect.flip,
      );
      assert.strictEqual(session._tag, "SessionNotFound");
    }).pipe(Effect.provide(layer())),
  );

  it.effect("streams the latest frame per viewer and re-renders on camera and state changes", () =>
    Effect.gen(function* () {
      const client = yield* ExhClient;
      const request = {
        session: "hero",
        viewer: "v1",
        request: { view: "front", width: 320, height: 480, format: "jpeg", quality: 0.8 },
      } as const;
      const payload = yield* Schema.decodeUnknownEffect(ViewportRequest)(request);
      const frames = yield* client["Viewport.Open"](payload).pipe(
        Stream.take(3),
        Stream.runCollect,
        Effect.forkChild,
      );
      yield* Effect.yieldNow;
      yield* client["Viewport.Update"]({
        ...payload,
        request: { ...payload.request, camera: { position: [2, 1.2, 2], target: [0, 1, 0] } },
      });
      yield* Effect.yieldNow;
      yield* invoke("body.set", { values: { height: 180 } }, web);
      const collected = yield* Fiber.join(frames);
      assert.strictEqual(collected.length, 3);
      assert.deepStrictEqual(collected[1]?.camera.position, [2, 1.2, 2]);
      assert.strictEqual(collected[2]?.revision, 1);
    }).pipe(Effect.provide(layer())),
  );
});
