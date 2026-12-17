import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import * as Stream from "effect/Stream";
import { groupControls } from "~/components/body/params";
import { confirmedAtom } from "~/components/inspector/scope";
import * as FrameRenderer from "~/fake/FrameRenderer";
import { layerClient } from "~/fake/layer";
import { commandOf, invokeAny } from "~/rpc/commands";
import { describeError } from "~/rpc/errors";
import { commandQueryAtom, runCommandAtom } from "./commands";
import { sessionInfoAtom } from "./daemon";
import { connectionAtom, eventLogAtom, lastOutsideChangeAtom, revisionAtom } from "./events";
import { clientLayerAtom, exhRuntime } from "./runtime";

const makeRegistry = () =>
  AtomRegistry.make({
    initialValues: [
      [
        clientLayerAtom,
        layerClient(
          { latency: 0, sessions: [{ name: "hero", preset: "asian" }] },
          FrameRenderer.layerStub,
        ),
      ],
    ],
  });

const until = <A>(
  registry: AtomRegistry.AtomRegistry,
  atom: Parameters<typeof AtomRegistry.toStream<A>>[1],
  check: (value: A) => boolean,
) =>
  AtomRegistry.toStream(registry, atom).pipe(
    Stream.filter(check),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("2 seconds"),
  );

const agentEdit = exhRuntime.fn((hip: number) =>
  invokeAny(commandOf("body.set"), { values: { hip } }, { client: "mcp.claude", session: "hero" }),
);

describe("data layer against the fake daemon", () => {
  it.effect("connects, reads typed command output and decodes body.params", () =>
    Effect.gen(function* () {
      const registry = makeRegistry();
      yield* until(registry, connectionAtom, (state) => state === "connected");
      const result = yield* AtomRegistry.getResult(
        registry,
        commandQueryAtom("body.params", {}, "hero"),
      );
      const waist = result.output.controls.find((control) => control.key === "waist");
      assert.strictEqual(waist?.value, 66);
      assert.isTrue(waist?.pinned);
      assert.deepStrictEqual(
        groupControls(result.output.controls).map((group) => group.name),
        ["Global", "Upper Torso", "Lower Torso", "Neck", "Arms", "Legs", "Diagnostics"],
      );
      const info = yield* AtomRegistry.getResult(registry, sessionInfoAtom("hero"));
      assert.strictEqual(info.status, "ready");
    }),
  );

  it.effect("refetches queries when our own edit bumps the revision", () =>
    Effect.gen(function* () {
      const registry = makeRegistry();
      const query = commandQueryAtom("body.params", {}, "hero");
      registry.mount(query);
      yield* AtomRegistry.getResult(registry, query);
      registry.set(runCommandAtom("test"), {
        name: "body.set",
        input: { values: { waist: 72 } },
        session: "hero",
      });
      const run = yield* AtomRegistry.getResult(registry, runCommandAtom("test"));
      assert.strictEqual(run.change?.revision, 1);
      yield* until(registry, revisionAtom("hero"), (revision) => revision === 1);
      const after = yield* AtomRegistry.getResult(registry, query);
      assert.strictEqual(
        after.output.controls.find((control) => control.key === "waist")?.value,
        72,
      );
      assert.isUndefined(registry.get(lastOutsideChangeAtom("hero")));
    }),
  );

  it.effect("follows an edit made by an agent elsewhere", () =>
    Effect.gen(function* () {
      const registry = makeRegistry();
      const query = commandQueryAtom("body.params", {}, "hero");
      registry.mount(query);
      registry.mount(lastOutsideChangeAtom("hero"));
      yield* until(registry, connectionAtom, (state) => state === "connected");
      registry.set(agentEdit, 97);
      const change = yield* until(
        registry,
        lastOutsideChangeAtom("hero"),
        (value) => value !== undefined,
      );
      assert.strictEqual(change?.source, "mcp");
      assert.deepStrictEqual(change?.changed, ["targets.11"]);
      const after = yield* AtomRegistry.getResult(registry, query);
      assert.strictEqual(after.output.controls.find((control) => control.key === "hip")?.value, 97);
      const agentEntry = registry
        .get(eventLogAtom)
        .activity.find((entry) => entry.client === "mcp.claude");
      assert.strictEqual(agentEntry?.command, "body.set");
      assert.strictEqual(agentEntry?.source, "mcp");
      assert.deepStrictEqual(agentEntry?.changed, ["targets.11"]);
    }),
  );

  it.effect("reads catalogs once per connection, and a section confirms what it has read", () =>
    Effect.gen(function* () {
      const registry = makeRegistry();
      const catalog = commandQueryAtom("catalog.list", { kind: "hairstyles" }, "hero");
      const confirmed = confirmedAtom("body.params", {}, "hero");
      const seen: Array<number> = [];
      registry.mount(catalog);
      registry.subscribe(confirmed, (value) => seen.push(value), { immediate: true });
      yield* until(registry, connectionAtom, (state) => state === "connected");
      const before = yield* AtomRegistry.getResult(registry, catalog);
      yield* until(registry, confirmed, (value) => value === 0);
      registry.set(agentEdit, 97);
      yield* until(registry, confirmed, (value) => value === 1);
      assert.strictEqual(yield* AtomRegistry.getResult(registry, catalog), before);
      const log = registry.get(eventLogAtom);
      const reads = log.reads.filter((entry) => entry.command === "catalog.list");
      assert.strictEqual(
        reads.reduce((total, entry) => total + entry.repeats, 0),
        1,
      );
      assert.deepStrictEqual(seen.slice(-2), [-1, 1]);
    }),
  );

  it.effect("surfaces tagged errors from failed commands", () =>
    Effect.gen(function* () {
      const registry = makeRegistry();
      registry.set(runCommandAtom("bad"), {
        name: "body.set",
        input: { values: { waist: 500 } },
        session: "hero",
      });
      yield* until(
        registry,
        runCommandAtom("bad"),
        (result) => !AsyncResult.isWaiting(result) && !AsyncResult.isInitial(result),
      );
      const result = registry.get(runCommandAtom("bad"));
      assert.isTrue(AsyncResult.isFailure(result));
      const error = yield* AtomRegistry.getResult(registry, runCommandAtom("bad")).pipe(
        Effect.flip,
      );
      const view = describeError(error);
      assert.strictEqual(view.tag, "InvalidInput");
      assert.strictEqual(view.title, "Invalid input");
      assert.isTrue(view.issues.length > 0 || error.message.includes("55"));

      registry.set(runCommandAtom("missing"), {
        name: "body.params",
        input: {},
        session: "nobody",
      });
      const missing = yield* AtomRegistry.getResult(registry, runCommandAtom("missing")).pipe(
        Effect.flip,
      );
      assert.strictEqual(describeError(missing).tag, "SessionNotFound");
    }),
  );
});
