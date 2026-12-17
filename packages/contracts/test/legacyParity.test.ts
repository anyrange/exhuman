// TEMPORARY. Compares these contracts with the zod command spec they replace
// (exhuman/src/commands, or apps/server/src/commands after the restructure).
// Delete this file, the `zod` devDependency and the zod alias in vite.config.ts
// together with the zod spec.
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import * as Exit from "effect/Exit";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";
import { allCommands, commandsByName } from "../src/commands/index.ts";
import type { AnyCommand } from "../src/command.ts";
import {
  describeCommand,
  fields,
  jsonSchema,
  type FieldInfo,
  type JsonSchema,
} from "../src/derive.ts";

interface ZodLike {
  readonly safeParse: (input: unknown) => { readonly success: boolean; readonly data?: unknown };
}

interface LegacyExample {
  readonly cli: string;
  readonly input?: Record<string, unknown>;
  readonly note?: string;
}

interface LegacyCommand {
  readonly name: string;
  readonly group: string;
  readonly summary: string;
  readonly description?: string;
  readonly scope: string;
  readonly readOnly: boolean;
  readonly journal?: boolean;
  readonly batchable?: boolean;
  readonly mcp?: boolean;
  readonly positional?: ReadonlyArray<string>;
  readonly assignments?: string;
  readonly examples?: ReadonlyArray<LegacyExample>;
  readonly notices?: ReadonlyArray<string>;
  readonly input: ZodLike;
  readonly output: ZodLike;
  readonly page?: unknown;
  readonly run?: unknown;
}

interface LegacyRegistry {
  readonly commands: ReadonlyArray<LegacyCommand>;
}

interface LegacySpec {
  readonly fields: (schema: ZodLike) => ReadonlyArray<Record<string, unknown>>;
  readonly jsonSchema: (schema: ZodLike, io: "input" | "output") => JsonSchema;
}

interface LegacyMeta {
  readonly describeCommand: (def: LegacyCommand, verbose?: boolean) => Record<string, unknown>;
}

interface LegacyArgv {
  readonly splitGlobals: (argv: ReadonlyArray<string>) => { readonly rest: ReadonlyArray<string> };
  readonly parseCommandArgs: (
    def: LegacyCommand,
    args: ReadonlyArray<string>,
  ) => Record<string, unknown>;
}

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const legacyRoot = ["apps/server/src", "exhuman/src"]
  .map((dir) => `${repoRoot}${dir}`)
  .find((dir) => existsSync(`${dir}/commands/body.ts`) && existsSync(`${dir}/spec.ts`));

const load = async <A>(file: string): Promise<A> =>
  (await import(pathToFileURL(`${legacyRoot}/${file}`).href)) as A;

const PAGE_VIA_DAEMON_WRAPPER = new Set(["hands.set", "feet.set"]);

const shellWords = (line: string): ReadonlyArray<string> => {
  const words: Array<string> = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let started = false;
  for (const char of line) {
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
      else current += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (char === " ") {
      if (started) words.push(current);
      current = "";
      started = false;
    } else {
      current += char;
      started = true;
    }
  }
  if (started) words.push(current);
  return words;
};

const dropUndefined = (value: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));

const fieldRecord = (field: FieldInfo) => dropUndefined({ ...field });

const asSchema = (value: unknown): JsonSchema | undefined =>
  Predicate.isObject(value) && !Array.isArray(value) ? (value as JsonSchema) : undefined;

type Shape =
  | { readonly kind: "unknown" | "string" | "number" | "boolean" | "null" }
  | { readonly kind: "nullable"; readonly inner: Shape }
  | { readonly kind: "array"; readonly item: Shape }
  | { readonly kind: "record"; readonly value: Shape }
  | {
      readonly kind: "object";
      readonly props: Record<string, { readonly required: boolean; readonly shape: Shape }>;
    }
  | { readonly kind: "union"; readonly members: ReadonlyArray<Shape> };

const shapeOf = (input: JsonSchema | undefined): Shape => {
  if (input === undefined) return { kind: "unknown" };
  const members = [
    ...(Array.isArray(input.anyOf) ? input.anyOf : []),
    ...(Array.isArray(input.oneOf) ? input.oneOf : []),
  ].map((member) => shapeOf(asSchema(member)));
  if (members.length > 0) {
    const nonNull = members.filter((member) => member.kind !== "null");
    const nullable = nonNull.length < members.length;
    const kinds = new Set(nonNull.map((member) => JSON.stringify(member)));
    const [only] = nonNull;
    const inner: Shape =
      kinds.size === 1 && only !== undefined ? only : { kind: "union", members: nonNull };
    return nullable ? { kind: "nullable", inner } : inner;
  }
  if (Array.isArray(input.type)) {
    const types: ReadonlyArray<unknown> = input.type;
    const nonNull = types.filter((type) => type !== "null");
    const [first] = nonNull;
    const inner = shapeOf({ ...input, type: first });
    return types.includes("null") ? { kind: "nullable", inner } : inner;
  }
  switch (input.type) {
    case "string":
      return { kind: "string" };
    case "number":
    case "integer":
      return { kind: "number" };
    case "boolean":
      return { kind: "boolean" };
    case "null":
      return { kind: "null" };
    case "array": {
      const prefix = Array.isArray(input.prefixItems) ? input.prefixItems : [];
      return { kind: "array", item: shapeOf(asSchema(input.items) ?? asSchema(prefix[0])) };
    }
    case "object": {
      const properties = asSchema(input.properties);
      if (properties === undefined) {
        return { kind: "record", value: shapeOf(asSchema(input.additionalProperties)) };
      }
      const required = new Set(Array.isArray(input.required) ? input.required : []);
      return {
        kind: "object",
        props: Object.fromEntries(
          Object.entries(properties).map(([key, value]) => [
            key,
            { required: required.has(key), shape: shapeOf(asSchema(value)) },
          ]),
        ),
      };
    }
    default:
      return { kind: "unknown" };
  }
};

interface Comparison {
  readonly mismatches: Array<string>;
  readonly additions: Array<string>;
  readonly refinements: Array<string>;
}

const compareShapes = (path: string, legacy: Shape, next: Shape, out: Comparison): void => {
  if (legacy.kind === "unknown") {
    if (next.kind !== "unknown") out.refinements.push(`${path}: unknown → ${next.kind}`);
    return;
  }
  if (legacy.kind !== next.kind) {
    out.mismatches.push(`${path}: ${legacy.kind} → ${next.kind}`);
    return;
  }
  switch (legacy.kind) {
    case "nullable":
      if (next.kind === "nullable") compareShapes(`${path}?`, legacy.inner, next.inner, out);
      return;
    case "array":
      if (next.kind === "array") compareShapes(`${path}[]`, legacy.item, next.item, out);
      return;
    case "record":
      if (next.kind === "record") compareShapes(`${path}{}`, legacy.value, next.value, out);
      return;
    case "union":
      if (next.kind === "union") {
        const left = legacy.members.map((member) => JSON.stringify(member)).sort();
        const right = next.members.map((member) => JSON.stringify(member)).sort();
        if (JSON.stringify(left) !== JSON.stringify(right))
          out.mismatches.push(`${path}: union members differ`);
      }
      return;
    case "object":
      if (next.kind !== "object") return;
      for (const [key, prop] of Object.entries(legacy.props)) {
        const counterpart = next.props[key];
        if (counterpart === undefined) {
          out.mismatches.push(`${path}.${key}: missing`);
          continue;
        }
        if (counterpart.required !== prop.required) {
          out.mismatches.push(
            `${path}.${key}: required ${prop.required} → ${counterpart.required}`,
          );
        }
        compareShapes(`${path}.${key}`, prop.shape, counterpart.shape, out);
      }
      for (const [key, prop] of Object.entries(next.props)) {
        if (key in legacy.props) continue;
        if (prop.required) out.mismatches.push(`${path}.${key}: new required field`);
        else out.additions.push(`${path}.${key}`);
      }
      return;
    default:
      return;
  }
};

const isOpenStruct = (schema: Schema.Top) =>
  SchemaAST.isObjects(schema.ast) && schema.ast.indexSignatures.length > 0;

const CONSTRAINT_KEYS = [
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "pattern",
  "enum",
] as const;

const constraintsOf = (
  input: JsonSchema | undefined,
  path: string,
  out: Record<string, unknown>,
) => {
  if (input === undefined) return;
  for (const key of CONSTRAINT_KEYS) if (key in input) out[`${path}.${key}`] = input[key];
  if ("const" in input) out[`${path}.enum`] = [input.const];
  if (Array.isArray(input.prefixItems)) {
    out[`${path}.minItems`] = input.prefixItems.length;
    out[`${path}.maxItems`] = input.prefixItems.length;
    constraintsOf(asSchema(input.prefixItems[0]), `${path}[]`, out);
  }
  constraintsOf(asSchema(input.items), `${path}[]`, out);
  if (input.properties === undefined)
    constraintsOf(asSchema(input.additionalProperties), `${path}{}`, out);
  for (const member of [
    ...(Array.isArray(input.anyOf) ? input.anyOf : []),
    ...(Array.isArray(input.oneOf) ? input.oneOf : []),
  ]) {
    constraintsOf(asSchema(member), `${path}|`, out);
  }
};

const inputConstraints = (schema: JsonSchema) => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(asSchema(schema.properties) ?? {})) {
    constraintsOf(asSchema(value), key, out);
  }
  return out;
};

const decodes = (command: AnyCommand, input: unknown) =>
  Schema.decodeUnknownExit(command.input)(input, { errors: "all" });

describe.skipIf(legacyRoot === undefined)("legacy zod spec parity", () => {
  it("covers every legacy command with the same metadata, fields, outputs and examples", async () => {
    const { commands: legacy } = await load<LegacyRegistry>("registry.ts");
    const spec = await load<LegacySpec>("spec.ts");
    const argv = await load<LegacyArgv>("argv.ts");
    const meta = await load<LegacyMeta>("commands/meta.ts");

    assert.deepStrictEqual(
      allCommands.map((command) => command.name).sort(),
      legacy.map((command) => command.name).sort(),
    );
    assert.deepStrictEqual(
      allCommands.map((command) => command.name),
      legacy.map((command) => command.name),
      "display order",
    );

    const report = {
      commands: 0,
      fields: 0,
      examples: 0,
      cliExamples: 0,
      fileExamples: 0,
      additions: [] as Array<string>,
      refinements: [] as Array<string>,
    };

    for (const old of legacy) {
      const next = commandsByName.get(old.name);
      assert.isDefined(next, old.name);
      if (next === undefined) continue;
      report.commands += 1;

      const runsIn =
        old.scope === "local"
          ? "cli"
          : old.scope === "daemon"
            ? "daemon"
            : old.run !== undefined && !PAGE_VIA_DAEMON_WRAPPER.has(old.name)
              ? "daemon"
              : "page";
      assert.deepStrictEqual(
        {
          group: next.group,
          summary: next.summary,
          description: next.description,
          scope: next.scope,
          runsIn: next.runsIn,
          readOnly: next.readOnly,
          journaled: next.journaled,
          batchable: next.batchable,
          mcp: next.mcp,
          positional: next.positional,
          assignments: next.assignments,
          examples: next.examples,
          notices: next.notices,
        },
        {
          group: old.group,
          summary: old.summary,
          description: old.description,
          scope: old.scope,
          runsIn,
          readOnly: old.readOnly,
          journaled: old.scope === "session" && (old.journal ?? !old.readOnly),
          batchable: old.batchable ?? old.scope === "session",
          mcp: old.mcp ?? false,
          positional: old.positional ?? [],
          assignments: old.assignments,
          examples: old.examples ?? [],
          notices: old.notices ?? [],
        },
        `${old.name} metadata`,
      );

      const withoutSchemas = ({
        inputSchema: _input,
        outputSchema: _output,
        ...rest
      }: Record<string, unknown>) => rest;
      assert.deepStrictEqual(
        describeCommand(next, false),
        meta.describeCommand(old, false),
        `${old.name} describe`,
      );
      assert.deepStrictEqual(
        withoutSchemas(describeCommand(next, true)),
        withoutSchemas(meta.describeCommand(old, true)),
        `${old.name} describe --verbose`,
      );

      const oldFields = spec.fields(old.input).map(dropUndefined);
      const newFields = fields(next).map(fieldRecord);
      assert.deepStrictEqual(newFields, oldFields, `${old.name} input fields`);
      report.fields += newFields.length;

      assert.deepStrictEqual(
        inputConstraints(jsonSchema(next.input)),
        inputConstraints(spec.jsonSchema(old.input, "input")),
        `${old.name} input constraints`,
      );

      const comparison: Comparison = { mismatches: [], additions: [], refinements: [] };
      compareShapes(
        old.name,
        shapeOf(spec.jsonSchema(old.output, "output")),
        shapeOf(jsonSchema(next.output)),
        comparison,
      );
      assert.deepStrictEqual(comparison.mismatches, [], `${old.name} output shape`);
      const legacyOpen =
        asSchema(spec.jsonSchema(old.output, "output").additionalProperties) !== undefined;
      assert.strictEqual(isOpenStruct(next.output), legacyOpen, `${old.name} output passthrough`);
      report.additions.push(...comparison.additions);
      report.refinements.push(...comparison.refinements);

      for (const example of old.examples ?? []) {
        if (example.input !== undefined) {
          const legacyResult = old.input.safeParse(example.input);
          assert.isTrue(legacyResult.success, `${old.name} legacy accepts ${example.cli}`);
          const decoded = decodes(next, example.input);
          assert.isTrue(
            Exit.isSuccess(decoded),
            `${old.name} decodes example input ${example.cli}`,
          );
          if (Exit.isSuccess(decoded)) assert.deepStrictEqual(decoded.value, legacyResult.data);
          report.examples += 1;
        }
        const { rest } = argv.splitGlobals(shellWords(example.cli));
        const [commandName, ...args] = rest;
        assert.strictEqual(commandName, old.name, example.cli);
        if (old.name === "run" && args[0] !== undefined && !args[0].startsWith("--")) {
          report.fileExamples += 1;
          continue;
        }
        const parsed = argv.parseCommandArgs(old, args);
        const legacyResult = old.input.safeParse(parsed);
        assert.isTrue(legacyResult.success, `${old.name} legacy accepts CLI ${example.cli}`);
        const decoded = decodes(next, parsed);
        assert.isTrue(Exit.isSuccess(decoded), `${old.name} decodes CLI example ${example.cli}`);
        if (Exit.isSuccess(decoded))
          assert.deepStrictEqual(decoded.value, legacyResult.data, example.cli);
        report.cliExamples += 1;
      }
    }

    console.log(
      [
        `legacy parity: ${report.commands} commands, ${report.fields} input fields, ${report.examples} JSON examples, ${report.cliExamples} CLI examples (+${report.fileExamples} reading a steps file)`,
        `documented output additions (${report.additions.length}): ${report.additions.join(", ")}`,
        `output refinements of untyped legacy fields (${report.refinements.length}): ${report.refinements.join(", ")}`,
      ].join("\n"),
    );
    assert.strictEqual(report.commands, legacy.length);
  });
});
