import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import {
  CommandError,
  DaemonUnreachable,
  EngineBusy,
  EngineCrashed,
  EngineError,
  EngineFailure,
  ERROR_CODES,
  ErrorBody,
  ExhError,
  exitCodeFor,
  FeatureUnavailable,
  HTTP_STATUS,
  InternalError,
  InvalidInput,
  isExhError,
  NotFound,
  SessionBusy,
  SessionExists,
  SessionNotFound,
  SetupRequired,
  TermsRequired,
  toErrorBody,
  Unauthorized,
  UnknownCommand,
} from "../src/index.ts";

const fixtures: ReadonlyArray<ExhError> = [
  new InvalidInput({
    reason: "Body must be {command, input?, session?, cwd?, client?, coalesce?}.",
  }),
  new InvalidInput({
    reason: "Invalid input for hair.color.",
    command: "hair.color",
    issues: [{ path: "color", message: "Use a #RRGGBB color" }],
    hint: "See `exh describe hair.color`.",
  }),
  new UnknownCommand({ command: "hair.colour", kind: "command", hint: "Run `exh help`." }),
  new UnknownCommand({ command: "hair_colour", kind: "tool" }),
  new SessionNotFound({ session: null, reason: "notSelected" }),
  new SessionNotFound({ session: "hero", reason: "notFound" }),
  new SessionNotFound({ session: "hero", reason: "notLive" }),
  new SessionNotFound({ session: "hero", reason: "notOpen", hint: "Run `exh session.open hero`." }),
  new SessionExists({ session: "hero", live: true }),
  new SessionExists({ session: "hero", live: false, hint: "Pass --replace true." }),
  new SessionBusy({ session: "hero", queued: 3 }),
  new EngineBusy({ operation: "render" }),
  new EngineCrashed({
    session: "hero",
    reason: "Target closed",
    hint: "Run `exh session.open hero` to recover.",
  }),
  new EngineFailure({ reason: "WebGL context lost", stage: "render" }),
  new EngineFailure({ reason: "TypeError: x is undefined", stage: "command", command: "pose.set" }),
  new FeatureUnavailable({
    feature: "animation export",
    reason: "The character has no rig.",
    hint: "Open a rigged preset.",
  }),
  new NotFound({ resource: "snapshot", id: "before" }),
  new NotFound({ resource: "statePath", id: "look.nothing" }),
  new NotFound({ resource: "file", id: "/tmp/missing.png" }),
  new NotFound({ resource: "foreignFile", id: "/etc/hosts" }),
  new NotFound({ resource: "projectFile", id: "./hero.humanoit" }),
  new NotFound({ resource: "undo", id: "hero" }),
  new NotFound({ resource: "redo", id: "hero" }),
  new NotFound({ resource: "route", id: "GET /v1/nothing" }),
  new SetupRequired({ missing: ["epic-character", "converters"] }),
  new SetupRequired({
    missing: [],
    reason: "asset manifest unreadable",
    hint: "Run `exh setup --check`.",
  }),
  new TermsRequired({ requestedBy: "person", terms: "Synthetic terms text for the test." }),
  new TermsRequired({ requestedBy: "agent", hint: "Ask the person to run `exh setup`." }),
  new DaemonUnreachable({ reason: "notStarted", logPath: "/tmp/exhuman/daemon.log" }),
  new DaemonUnreachable({ reason: "connectionLost" }),
  new Unauthorized({ reason: "token" }),
  new Unauthorized({ reason: "host" }),
  new Unauthorized({ reason: "origin", origin: "https://example.invalid" }),
  new Unauthorized({ reason: "loginCode", hint: "Run `exh ui` again." }),
  new Unauthorized({ reason: "codeNeedsToken" }),
  new InternalError({ operation: "journal.persist" }),
];

const fieldsOf = (error: object) => ({ ...error });

const binaryCodecFor = Effect.runSync(
  RpcSerialization.RpcSerialization.pipe(Effect.provide(RpcSerialization.layerSchemaBinary())),
).codecFor;

const roundTrip = <T>(schema: Schema.Codec<T, unknown>, value: T) => {
  const json = Schema.toCodecJson(schema);
  const binary = binaryCodecFor(schema);
  return [
    Schema.decodeUnknownSync(json)(JSON.parse(JSON.stringify(Schema.encodeSync(json)(value)))),
    Schema.decodeUnknownSync(binary)(Schema.encodeSync(binary)(value)),
  ];
};

describe("domain errors", () => {
  it("cover every error class and every code the daemon returns", () => {
    assert.deepStrictEqual(
      new Set(fixtures.map((error) => error.constructor)),
      new Set<unknown>(ExhError.members),
    );
    assert.deepStrictEqual(new Set(fixtures.map((error) => error.code)), new Set(ERROR_CODES));
  });

  it("round-trip through JSON and schema-binary with their fields, class and message", () => {
    for (const error of fixtures) {
      for (const back of roundTrip(ExhError, error)) {
        assert.strictEqual(back.constructor, error.constructor, error._tag);
        assert.deepStrictEqual(fieldsOf(back), fieldsOf(error));
        assert.strictEqual(back.message, error.message);
        assert.strictEqual(back.code, error.code);
      }
    }
  });

  it("round-trip in the narrower unions they belong to", () => {
    const commandErrors = new Set<unknown>(CommandError.members);
    const engineErrors = new Set<unknown>(EngineError.members);
    for (const error of fixtures) {
      if (Schema.is(CommandError)(error)) {
        assert.isTrue(commandErrors.has(error.constructor));
        for (const back of roundTrip(CommandError, error))
          assert.deepStrictEqual(fieldsOf(back), fieldsOf(error));
      }
      if (Schema.is(EngineError)(error)) {
        assert.isTrue(engineErrors.has(error.constructor));
        for (const back of roundTrip(EngineError, error))
          assert.deepStrictEqual(fieldsOf(back), fieldsOf(error));
      }
    }
  });

  it("keeps a defect cause readable after transport", () => {
    const error = new DaemonUnreachable({
      reason: "connectionLost",
      cause: new globalThis.Error("socket hang up"),
    });
    for (const back of roundTrip(ExhError, error)) {
      assert.strictEqual(back._tag, "DaemonUnreachable");
      const cause = back._tag === "DaemonUnreachable" ? back.cause : undefined;
      assert.isTrue(Predicate.hasProperty(cause, "message") && cause.message === "socket hang up");
    }
  });

  it("map to the legacy wire body, HTTP status and CLI exit code", () => {
    for (const error of fixtures) {
      assert.isTrue(isExhError(error));
      assert.isAbove(error.message.length, 0, error._tag);
      const body = toErrorBody(error);
      assert.deepStrictEqual(Schema.decodeUnknownSync(ErrorBody)(body), body);
      assert.strictEqual(body.code, error.code);
      assert.isDefined(HTTP_STATUS[body.code]);
      assert.strictEqual(
        exitCodeFor(body.code),
        error.code === "invalid_input" || error.code === "unknown_command" ? 2 : 1,
      );
      if ("hint" in error && error.hint !== undefined) assert.strictEqual(body.hint, error.hint);
    }
    const invalid = toErrorBody(fixtures[1] ?? new InternalError({ operation: "missing fixture" }));
    assert.deepStrictEqual(invalid.details, {
      issues: [{ path: "color", message: "Use a #RRGGBB color" }],
    });
    assert.strictEqual(invalid.message, "Invalid input for hair.color: color: Use a #RRGGBB color");
  });

  it("rejects malformed error payloads", () => {
    const decode = Schema.decodeUnknownExit(ExhError);
    assert.isTrue(
      decode({ _tag: "SessionNotFound", session: "hero", reason: "gone" })._tag === "Failure",
    );
    assert.isTrue(
      decode({ _tag: "EngineFailure", reason: "x".repeat(2001), stage: "render" })._tag ===
        "Failure",
    );
    assert.isTrue(decode({ _tag: "Nope" })._tag === "Failure");
  });
});
