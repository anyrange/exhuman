import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import {
  allCommands,
  CATALOG_KINDS,
  CATALOG_ROWS,
  catalogList,
  commandDescriptor,
  CommandDescriptor,
  commands,
  DAEMON_EVENT_TYPES,
  DaemonEvent,
  decodeCommandInput,
  describeCommand,
  EngineRpcs,
  ExhRpcs,
  findCommand,
  invokeRequest,
  InvokeRequest,
  jsonSchema,
  mcpToolCommand,
  mcpTools,
  personOnlyViolation,
  runsInDaemon,
  toolName,
} from "../src/index.ts";

const propertyNames = (schema: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(schema)) {
    for (const item of schema) propertyNames(item, out);
  } else if (Predicate.isObject(schema)) {
    for (const [key, value] of Object.entries(schema)) {
      if (key === "properties" && Predicate.isObject(value))
        for (const name of Object.keys(value)) out.add(name);
      propertyNames(value, out);
    }
  }
  return out;
};

describe("command contracts", () => {
  it("decode every example input and keep CLI examples without the program name", () => {
    for (const command of allCommands) {
      for (const example of command.examples) {
        assert.isFalse(example.cli.startsWith("exh "), example.cli);
        if (example.input === undefined) continue;
        const exit = Schema.decodeUnknownExit(command.input)(example.input);
        assert.isTrue(Exit.isSuccess(exit), `${command.name}: ${example.cli}`);
      }
    }
  });

  it("derive descriptors, describe output and JSON Schemas for every command", () => {
    for (const command of allCommands) {
      const descriptor = commandDescriptor(command);
      assert.deepStrictEqual(Schema.decodeUnknownSync(CommandDescriptor)(descriptor), descriptor);
      assert.deepStrictEqual(
        JSON.parse(JSON.stringify(descriptor)),
        descriptor,
        `${command.name} is plain JSON`,
      );
      assert.strictEqual(jsonSchema(command.input).type, "object", command.name);
      assert.strictEqual(describeCommand(command).name, command.name);
    }
  });

  it("derive the MCP tool list from mcp: true commands plus describe and invoke", () => {
    const tools = mcpTools();
    const names = tools.map((tool) => tool.name);
    assert.strictEqual(new Set(names).size, names.length);
    assert.deepStrictEqual(names, [
      ...allCommands.filter((command) => command.mcp).map((command) => toolName(command.name)),
      "describe",
      "invoke",
    ]);
    for (const command of allCommands.filter((candidate) => candidate.mcp)) {
      assert.strictEqual(mcpToolCommand(toolName(command.name)), command);
    }
  });

  it("validate input with structured issues and apply defaults", () =>
    Effect.gen(function* () {
      const render = findCommand("render");
      assert.isDefined(render);
      if (render === undefined) return;
      const ok = yield* decodeCommandInput(render, { view: "face" });
      assert.deepStrictEqual(ok, { view: "face", width: 768, height: 1024, transparent: false });
      const failure = yield* Effect.flip(
        decodeCommandInput(render, { width: 10, background: "red" }),
      );
      assert.strictEqual(failure._tag, "InvalidInput");
      assert.deepStrictEqual((failure.issues ?? []).map((issue) => issue.path).sort(), [
        "background",
        "width",
      ]);
    }).pipe(Effect.runSync));

  it("type invoke payloads from the command registry", () => {
    const payload = invokeRequest(
      "hair.color",
      { color: "#7b4731" },
      { session: "hero", client: "cli" },
    );
    assert.deepStrictEqual(Schema.decodeUnknownSync(InvokeRequest)(payload), payload);
    assert.strictEqual(commands.length, allCommands.length);
  });
});

describe("licence terms stay with the person", () => {
  const personOnly = new Set(allCommands.flatMap((command) => command.personOnly));

  it("marks setup --accept-terms as person-only and keeps setup out of the daemon", () => {
    const setup = findCommand("setup");
    assert.isDefined(setup);
    if (setup === undefined) return;
    assert.deepStrictEqual(setup.personOnly, ["acceptTerms"]);
    assert.isFalse(runsInDaemon(setup));
    assert.isFalse(setup.mcp);
    assert.strictEqual(personOnlyViolation(setup, { acceptTerms: true })?._tag, "TermsRequired");
    assert.strictEqual(personOnlyViolation(setup, { acceptTerms: true })?.requestedBy, "agent");
    assert.isUndefined(personOnlyViolation(setup, { check: true }));
    assert.isUndefined(personOnlyViolation(setup, { acceptTerms: false }));
  });

  it("has no RPC whose payload can carry a person-only field", () => {
    for (const group of [ExhRpcs, EngineRpcs]) {
      for (const [tag, rpc] of group.requests) {
        const names = propertyNames(jsonSchema(rpc.payloadSchema));
        for (const field of personOnly) assert.isFalse(names.has(field), `${tag} accepts ${field}`);
        assert.isFalse(/setup\.(run|accept|install)/i.test(tag), tag);
      }
    }
  });

  it("exposes no MCP tool that takes a person-only field", () => {
    for (const tool of mcpTools()) {
      const names = propertyNames(tool.inputSchema);
      for (const field of personOnly)
        assert.isFalse(names.has(field), `${tool.name} accepts ${field}`);
    }
  });
});

describe("events", () => {
  it("list every event type in the union", () => {
    const types = DaemonEvent.members.map((member) => member.fields.type.literal);
    assert.deepStrictEqual([...types].sort(), [...DAEMON_EVENT_TYPES].sort());
  });
});

describe("catalog.list", () => {
  const decode = Schema.decodeUnknownExit(catalogList.output);

  it("has a row shape for every kind", () => {
    assert.deepStrictEqual(Object.keys(CATALOG_ROWS), [...CATALOG_KINDS]);
  });

  it("reads one kind as rows and drops what the contract does not name", () => {
    const exit = decode({
      garments: [
        { id: "tee", name: "Tee", type: "tee", slot: "top", accessory: false, internal: 1 },
      ],
    });
    assert.deepStrictEqual(Exit.getSuccess(exit).pipe(Option.getOrUndefined), {
      garments: [{ id: "tee", name: "Tee", type: "tee", slot: "top", accessory: false }],
    });
  });

  it("reads every kind as ids when no kind was asked for", () => {
    assert.isTrue(Exit.isSuccess(decode({ poses: ["study", "t"], eyes: [1, 2], clips: [] })));
  });

  it("rejects rows of another shape", () => {
    assert.isTrue(Exit.isFailure(decode({ garments: [{ id: "tee" }] })));
    assert.isTrue(Exit.isFailure(decode({ eyes: ["1"] })));
  });
});
