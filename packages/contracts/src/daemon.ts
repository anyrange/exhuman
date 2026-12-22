import * as Schema from 'effect/Schema'
import {OpenStruct} from './command.ts'
import {Revision} from './primitives.ts'
import {SessionStatus} from './session.ts'
import {SetupSummary} from './setup.ts'

export const GpuMode = Schema.Literals(['metal', 'gl', 'swiftshader', 'default'])
export type GpuMode = typeof GpuMode.Type

export const EngineInfo = Schema.Struct({
  url: Schema.String,
  gpuMode: GpuMode,
  renderer: Schema.optionalKey(Schema.String),
  /** Starting the engine page's server; in a checkout this includes a rebuild of changed sources. */
  serverMs: Schema.Finite,
  browserMs: Schema.Finite,
  chromeVersion: Schema.optionalKey(Schema.String),
})
export type EngineInfo = typeof EngineInfo.Type

/** What the browser renders with, or only `error` when it could not be asked. */
export const GpuProbe = Schema.Struct({
  renderer: Schema.optionalKey(Schema.String),
  vendor: Schema.optionalKey(Schema.String),
  gpuMode: Schema.optionalKey(GpuMode),
  error: Schema.optionalKey(Schema.String),
})

export const DaemonStatus = OpenStruct({
  pid: Schema.Int,
  version: Schema.optionalKey(Schema.String),
  uptimeSeconds: Schema.optionalKey(Schema.Finite),
  home: Schema.optionalKey(Schema.String),
  viewers: Schema.optionalKey(Schema.Int),
  engine: Schema.optionalKey(Schema.NullOr(EngineInfo)),
  gpu: Schema.optionalKey(GpuProbe),
  setup: Schema.optionalKey(SetupSummary),
  sessions: Schema.optionalKey(
    Schema.Array(Schema.Struct({name: Schema.String, status: SessionStatus, revision: Revision})),
  ),
  idleShutdownSeconds: Schema.optionalKey(Schema.Finite),
  sessionIdleSeconds: Schema.optionalKey(Schema.Finite),
})
export type DaemonStatus = typeof DaemonStatus.Type

export const Health = Schema.Struct({
  ok: Schema.Boolean,
  api: Schema.Int,
  pid: Schema.Int,
})
