import * as Schema from "effect/Schema";
import { OpenStruct } from "./command.ts";
import { IsoDateTime, Revision, StateHash } from "./primitives.ts";

export const SessionStatus = Schema.Literals(["starting", "ready", "crashed", "closed", "parked"]);
export type SessionStatus = typeof SessionStatus.Type;

export const Preset = Schema.Literals(["asian", "neutral"]);
export type Preset = typeof Preset.Type;

export const OpenPhases = Schema.Struct({
  engineMs: Schema.Finite,
  pageMs: Schema.Finite,
  hookMs: Schema.Finite,
});

export const SessionInfo = OpenStruct({
  name: Schema.String,
  status: SessionStatus,
  busy: Schema.Boolean,
  preset: Schema.String,
  characterName: Schema.NullOr(Schema.String),
  revision: Revision,
  undo: Schema.Int,
  redo: Schema.Int,
  snapshots: Schema.Array(Schema.String),
  queued: Schema.optionalKey(Schema.Int),
  stateHash: Schema.optionalKey(Schema.NullOr(StateHash)),
  createdAt: Schema.optionalKey(IsoDateTime),
  lastUsed: Schema.optionalKey(Schema.NullOr(IsoDateTime)),
  openMs: Schema.optionalKey(Schema.Finite),
  openPhases: Schema.optionalKey(OpenPhases),
  source: Schema.optionalKey(Schema.NullOr(Schema.String)),
  savedPath: Schema.optionalKey(Schema.NullOr(Schema.String)),
  crashReason: Schema.optionalKey(Schema.String),
});
export type SessionInfo = typeof SessionInfo.Type;
