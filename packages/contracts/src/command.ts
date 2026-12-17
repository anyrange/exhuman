import * as Schema from "effect/Schema";
import { COMMAND_NAME_PATTERN } from "./primitives.ts";

export const CommandScope = Schema.Literals(["local", "daemon", "session"]);
export type CommandScope = typeof CommandScope.Type;

export const CommandExecutor = Schema.Literals(["cli", "daemon", "page"]);
export type CommandExecutor = typeof CommandExecutor.Type;

export const COMMAND_GROUPS = [
  "meta",
  "daemon",
  "session",
  "history",
  "snapshot",
  "batch",
  "state",
  "body",
  "face",
  "hair",
  "clothing",
  "pose",
  "scene",
  "output",
] as const;
export const CommandGroup = Schema.Literals(COMMAND_GROUPS);
export type CommandGroup = typeof CommandGroup.Type;

export const CommandExample = Schema.Struct({
  cli: Schema.String,
  input: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  note: Schema.optionalKey(Schema.String),
});
export type CommandExample = typeof CommandExample.Type;

export const OpenStruct = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Unknown)]);

export interface CommandSpec<
  Name extends string,
  Fields extends Schema.Struct.Fields,
  Output extends Schema.Top,
> {
  readonly name: Name;
  readonly group: CommandGroup;
  readonly summary: string;
  readonly description?: string;
  readonly scope: CommandScope;
  readonly runsIn: CommandExecutor;
  readonly readOnly: boolean;
  readonly journal?: boolean;
  readonly batchable?: boolean;
  readonly mcp?: boolean;
  readonly positional?: ReadonlyArray<keyof Fields & string>;
  readonly assignments?: keyof Fields & string;
  readonly personOnly?: ReadonlyArray<keyof Fields & string>;
  readonly examples?: ReadonlyArray<CommandExample>;
  readonly notices?: ReadonlyArray<string>;
  readonly input: Schema.Struct<Fields>;
  readonly output: Output;
}

export interface Command<
  Name extends string = string,
  Fields extends Schema.Struct.Fields = Schema.Struct.Fields,
  Output extends Schema.Top = Schema.Top,
> {
  readonly name: Name;
  readonly group: CommandGroup;
  readonly summary: string;
  readonly description: string | undefined;
  readonly scope: CommandScope;
  readonly runsIn: CommandExecutor;
  readonly readOnly: boolean;
  readonly journaled: boolean;
  readonly batchable: boolean;
  readonly mcp: boolean;
  readonly positional: ReadonlyArray<keyof Fields & string>;
  readonly assignments: (keyof Fields & string) | undefined;
  readonly personOnly: ReadonlyArray<keyof Fields & string>;
  readonly examples: ReadonlyArray<CommandExample>;
  readonly notices: ReadonlyArray<string>;
  readonly input: Schema.Struct<Fields>;
  readonly output: Output;
}

export interface AnyCommand {
  readonly name: string;
  readonly group: CommandGroup;
  readonly summary: string;
  readonly description: string | undefined;
  readonly scope: CommandScope;
  readonly runsIn: CommandExecutor;
  readonly readOnly: boolean;
  readonly journaled: boolean;
  readonly batchable: boolean;
  readonly mcp: boolean;
  readonly positional: ReadonlyArray<string>;
  readonly assignments: string | undefined;
  readonly personOnly: ReadonlyArray<string>;
  readonly examples: ReadonlyArray<CommandExample>;
  readonly notices: ReadonlyArray<string>;
  readonly input: Schema.Codec<unknown, unknown>;
  readonly output: Schema.Codec<unknown, unknown>;
}

export const defineCommand = <
  const Name extends string,
  const Fields extends Schema.Struct.Fields,
  Output extends Schema.Top,
>(
  spec: CommandSpec<Name, Fields, Output>,
): Command<Name, Fields, Output> => {
  if (!COMMAND_NAME_PATTERN.test(spec.name)) {
    throw new globalThis.Error(`Invalid command name ${spec.name}`);
  }
  const keys = Object.keys(spec.input.fields);
  for (const key of [
    ...(spec.positional ?? []),
    ...(spec.assignments ? [spec.assignments] : []),
    ...(spec.personOnly ?? []),
  ]) {
    if (!keys.includes(key)) throw new globalThis.Error(`${spec.name}: no input field "${key}"`);
  }
  const expectedRunsIn: ReadonlyArray<CommandExecutor> =
    spec.scope === "local" ? ["cli"] : spec.scope === "daemon" ? ["daemon"] : ["daemon", "page"];
  if (!expectedRunsIn.includes(spec.runsIn)) {
    throw new globalThis.Error(
      `${spec.name}: a ${spec.scope} command cannot run in ${spec.runsIn}`,
    );
  }
  return {
    name: spec.name,
    group: spec.group,
    summary: spec.summary,
    description: spec.description,
    scope: spec.scope,
    runsIn: spec.runsIn,
    readOnly: spec.readOnly,
    journaled: spec.scope === "session" && (spec.journal ?? !spec.readOnly),
    batchable: spec.batchable ?? spec.scope === "session",
    mcp: spec.mcp ?? false,
    positional: spec.positional ?? [],
    assignments: spec.assignments,
    personOnly: spec.personOnly ?? [],
    examples: spec.examples ?? [],
    notices: spec.notices ?? [],
    input: spec.input,
    output: spec.output,
  };
};
