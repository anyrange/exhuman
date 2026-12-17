import * as Schema from "effect/Schema";
import { OpenStruct } from "./command.ts";
import { IsoDateTime } from "./primitives.ts";

export const SetupGroup = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  use: Schema.String,
  publisher: Schema.String,
  license: Schema.String,
  downloadBytes: Schema.Int,
  ready: Schema.Boolean,
  missing: Schema.Int,
});
export type SetupGroup = typeof SetupGroup.Type;

export const SetupOptionalPackage = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  publisher: Schema.String,
  license: Schema.String,
  installed: Schema.Boolean,
});

export const SetupTools = Schema.Struct({
  python: Schema.NullOr(Schema.String),
  decoder: Schema.String,
  reason: Schema.optionalKey(Schema.String),
});

export const SetupStatus = Schema.Struct({
  ready: Schema.Boolean,
  root: Schema.String,
  groups: Schema.Array(SetupGroup),
  optional: Schema.Array(SetupOptionalPackage),
  tools: SetupTools,
});
export type SetupStatus = typeof SetupStatus.Type;

export const SetupGroupTiming = Schema.Struct({ id: Schema.String, seconds: Schema.Finite });

export const SetupOutput = OpenStruct({
  ready: Schema.Boolean,
  root: Schema.optionalKey(Schema.String),
  groups: Schema.optionalKey(Schema.Array(Schema.Union([SetupGroup, SetupGroupTiming]))),
  optional: Schema.optionalKey(Schema.Array(SetupOptionalPackage)),
  tools: Schema.optionalKey(SetupTools),
  seconds: Schema.optionalKey(Schema.Finite),
  status: Schema.optionalKey(SetupStatus),
});

export const SetupSummary = Schema.Struct({
  ready: Schema.Boolean,
  root: Schema.optionalKey(Schema.String),
  missing: Schema.optionalKey(Schema.Array(Schema.String)),
  tools: Schema.optionalKey(SetupTools),
  error: Schema.optionalKey(Schema.String),
});

export const SetupPhase = Schema.Literals([
  "idle",
  "tools",
  "download",
  "convert",
  "optional",
  "done",
  "failed",
]);
export type SetupPhase = typeof SetupPhase.Type;

export const SetupProgress = Schema.Struct({
  phase: SetupPhase,
  group: Schema.NullOr(Schema.String),
  bytes: Schema.optionalKey(Schema.Int),
  totalBytes: Schema.optionalKey(Schema.Int),
  message: Schema.String,
  at: IsoDateTime,
});
export type SetupProgress = typeof SetupProgress.Type;
