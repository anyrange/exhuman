import {FeedEvent, ThreadTimeline} from '@anyrange/nest/schemas'
import * as Schema from 'effect/Schema'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import {type CommandInput, type KnownCommandName} from './commands/index.ts'
import {DaemonStatus, Health} from './daemon.ts'
import {CommandDescriptor} from './derive.ts'
import {CommandError, NotFound, SessionNotFound, TooManyStreams} from './errors.ts'
import {DaemonEvent, DaemonEventType} from './events.ts'
import {FilePart, FileRequest} from './files.ts'
import {
  API_VERSION,
  ChangeSummary,
  ClientLabel,
  CoalesceKey,
  CommandName,
  EditorState,
  EncodedImage,
  Revision,
  SessionName,
  StateHash,
} from './primitives.ts'
import {SessionInfo} from './session.ts'
import {SetupProgress, SetupStatus} from './setup.ts'
import {Frame, FrameRequest, ViewportTarget} from './viewport.ts'

export const ApiVersion = Schema.Literal(API_VERSION)

export const InvokeRequest = Schema.Struct({
  command: CommandName,
  input: Schema.optionalKey(
    Schema.Unknown.annotate({
      description: "The command's encoded input; decoded by the daemon per command",
    }),
  ),
  session: Schema.optionalKey(SessionName),
  cwd: Schema.optionalKey(Schema.String.annotate({description: 'Working directory for relative paths in the input'})),
  client: Schema.optionalKey(ClientLabel),
  coalesce: Schema.optionalKey(
    CoalesceKey.annotate({
      description: 'Merge consecutive journal steps with the same key into one undo step',
    }),
  ),
  includeImage: Schema.optionalKey(
    Schema.Boolean.annotate({description: 'Attach the rendered image bytes for render commands'}),
  ),
})
export type InvokeRequest = typeof InvokeRequest.Type

export const Attachment = Schema.Struct({
  kind: Schema.Literal('image'),
  path: Schema.optionalKey(Schema.String),
  image: EncodedImage,
})
export type Attachment = typeof Attachment.Type

export const InvokeResult = Schema.Struct({
  output: Schema.Unknown.annotate({description: "The command's encoded output"}),
  outputMismatch: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      'Set when the output did not match the contract. The command ran (and `change` says what it changed); `output` is then the plain JSON the daemon produced.',
  }),
  change: Schema.optionalKey(ChangeSummary),
  attachments: Schema.Array(Attachment),
  ms: Schema.Finite.annotate({
    description: 'Time in the daemon: validation, queue, engine, journal',
  }),
})
export type InvokeResult = typeof InvokeResult.Type

export const invokeRequest = <N extends KnownCommandName>(
  command: N,
  input: CommandInput<N>,
  options: Omit<typeof InvokeRequest.Encoded, 'command' | 'input'> = {},
): typeof InvokeRequest.Encoded => ({...options, command, input})

export const SessionState = Schema.Struct({
  state: EditorState,
  revision: Revision,
  stateHash: StateHash,
})
export type SessionState = typeof SessionState.Type

export const CommandList = Schema.Struct({
  api: ApiVersion,
  commands: Schema.Array(CommandDescriptor),
})
export type CommandList = typeof CommandList.Type

export const SessionRef = {session: SessionName}

export const ViewportRequest = Schema.Struct({...ViewportTarget, request: FrameRequest})
export type ViewportRequest = typeof ViewportRequest.Type

export const DaemonHealthRpc = Rpc.make('Daemon.Health', {success: Health})

export const DaemonStatusRpc = Rpc.make('Daemon.Status', {success: DaemonStatus})

export const CommandListRpc = Rpc.make('Command.List', {
  payload: {search: Schema.optionalKey(Schema.String)},
  success: CommandList,
})

export const CommandInvokeRpc = Rpc.make('Command.Invoke', {
  payload: InvokeRequest,
  success: InvokeResult,
  error: CommandError,
})

export const SessionGetRpc = Rpc.make('Session.Get', {
  payload: SessionRef,
  success: SessionInfo,
  error: SessionNotFound,
})

export const SessionGetStateRpc = Rpc.make('Session.GetState', {
  payload: SessionRef,
  success: SessionState,
  error: CommandError,
})

export const EventsSubscribeRpc = Rpc.make('Events.Subscribe', {
  payload: {
    session: Schema.optionalKey(SessionName),
    types: Schema.optionalKey(Schema.Array(DaemonEventType)),
  },
  success: DaemonEvent,
  error: TooManyStreams,
  stream: true,
})

export const ViewportFrameRpc = Rpc.make('Viewport.Frame', {
  payload: ViewportRequest,
  success: Schema.NullOr(Frame).annotate({
    description: 'null when a newer request from the same viewer replaced this one',
  }),
  error: CommandError,
})

export const ViewportOpenRpc = Rpc.make('Viewport.Open', {
  payload: ViewportRequest,
  success: Frame,
  error: Schema.Union([CommandError, TooManyStreams]),
  stream: true,
})

export const ViewportUpdateRpc = Rpc.make('Viewport.Update', {
  payload: ViewportRequest,
  error: CommandError,
})

export const FilesReadRpc = Rpc.make('Files.Read', {
  payload: FileRequest,
  success: FilePart,
  error: NotFound,
  stream: true,
})

export const AgentWatchRpc = Rpc.make('Agent.Watch', {
  payload: {thread: Schema.String},
  // As JSON texts: the unions in them have members that the binary format cannot tell apart.
  success: Schema.Union([
    Schema.Struct({type: Schema.Literal('timeline'), timeline: Schema.fromJsonString(ThreadTimeline)}),
    Schema.Struct({type: Schema.Literal('event'), event: Schema.fromJsonString(FeedEvent)}),
  ]).annotate({
    description: 'The conversation as it is, then each event that changes it (applyEvent of @anyrange/nest/schemas)',
  }),
  error: Schema.Union([CommandError, TooManyStreams]),
  stream: true,
})

/** A picture from a browser, which has no path to give. Commands then take the path that comes back. */
export const AgentKeepPictureRpc = Rpc.make('Agent.KeepPicture', {
  payload: {bytes: Schema.Uint8Array},
  success: Schema.Struct({path: Schema.String}),
  error: CommandError,
})

export const SetupStatusRpc = Rpc.make('Setup.Status', {success: SetupStatus})

export const SetupWatchRpc = Rpc.make('Setup.Watch', {success: SetupProgress, stream: true})

export const ExhRpcs = RpcGroup.make(
  DaemonHealthRpc,
  DaemonStatusRpc,
  CommandListRpc,
  CommandInvokeRpc,
  SessionGetRpc,
  SessionGetStateRpc,
  EventsSubscribeRpc,
  ViewportFrameRpc,
  ViewportOpenRpc,
  ViewportUpdateRpc,
  FilesReadRpc,
  AgentWatchRpc,
  AgentKeepPictureRpc,
  SetupStatusRpc,
  SetupWatchRpc,
)
