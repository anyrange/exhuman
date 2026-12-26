import * as Schema from 'effect/Schema'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcGroup from 'effect/rpc/RpcGroup'
import {GameBoneNames, GameFaceHair, GameHair, GameLods, GameTextures, TextureResolution} from './commands/output.ts'
import {AreaChange} from './commands/diff.ts'
import {GpuMode} from './daemon.ts'
import {EngineBusy, EngineFailure, FeatureUnavailable, InvalidInput, SetupRequired} from './errors.ts'
import {OutlineMatch} from './outline.ts'
import {
  Camera,
  CommandName,
  Crop,
  EditorState,
  EncodedImage,
  HexColor,
  ImageFormat,
  ViewAngle,
  Viewpoint,
} from './primitives.ts'
import {Preset} from './session.ts'

export const ENGINE_PROTOCOL = 1
export const ENGINE_RPC_PATH = '/v1/engine-rpc'
export const ENGINE_RPC_SUBPROTOCOL = 'exh-engine-rpc.v1'
export const ENGINE_RPC_AUTH_PREFIX = 'exh-auth.'
/** Maximum single SchemaBinary RPC frame size (256 MiB, covering full GLB/assembly exports). */
export const ENGINE_RPC_MAX_FRAME_BYTES = 256 * 1024 * 1024

export const EngineTransportBootstrap = Schema.Struct({
  url: Schema.String,
  token: Schema.String,
  protocol: Schema.Literal(ENGINE_PROTOCOL),
})
export type EngineTransportBootstrap = typeof EngineTransportBootstrap.Type

export const EngineError = Schema.Union([InvalidInput, FeatureUnavailable, SetupRequired, EngineFailure, EngineBusy])
export type EngineError = typeof EngineError.Type

export const EngineHello = Schema.Struct({
  protocol: Schema.Literal(ENGINE_PROTOCOL),
  renderer: Schema.String,
  vendor: Schema.String,
  gpuMode: Schema.optionalKey(GpuMode),
  version: Schema.optionalKey(Schema.String),
})
export type EngineHello = typeof EngineHello.Type

export const RenderRequest = Schema.Struct({
  view: ViewAngle,
  crop: Crop,
  camera: Schema.optionalKey(Camera),
  width: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 4096})),
  height: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 4096})),
  transparent: Schema.Boolean,
  background: Schema.optionalKey(HexColor),
  format: ImageFormat,
  quality: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({minimum: 0.3, maximum: 1}))),
  settle: Schema.optionalKey(Schema.Boolean),
  /** Draw a drag as it stands: clothes and hair that live edits left are not fitted first. */
  live: Schema.optionalKey(Schema.Boolean),
  /** Draw a scale in cm and the levels of the body over the picture. */
  rulers: Schema.optionalKey(Schema.Boolean),
  /** Answer with a map of the body areas in the picture, for `Render.Diff`. */
  areas: Schema.optionalKey(Schema.Boolean),
})
export type RenderRequest = typeof RenderRequest.Type

/** Which area of the body each cell of a render shows: 0 for the background. */
export const AreaMap = Schema.Struct({width: Schema.Int, height: Schema.Int, cells: Schema.Uint8Array})
export type AreaMap = typeof AreaMap.Type

export const RenderedImage = Schema.Struct({
  image: EncodedImage,
  camera: Viewpoint,
  /** The next frame may differ: hair is still moving, or live edits left something to fit. */
  settling: Schema.optionalKey(Schema.Boolean),
  areas: Schema.optionalKey(AreaMap),
})
export type RenderedImage = typeof RenderedImage.Type

export const SheetTile = Schema.Struct({label: Schema.String, image: EncodedImage})

export const SheetRequest = Schema.Struct({
  tiles: Schema.Array(SheetTile).check(Schema.isBetweenLength(1, 16)),
  columns: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 8})),
  tileWidth: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 2048})),
  tileHeight: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 2048})),
})
export type SheetRequest = typeof SheetRequest.Type

export const CompareRequest = Schema.Struct({
  reference: Schema.Uint8Array,
  /** The part of the reference to use, as fractions of its size: left, top, width, height. */
  area: Schema.optionalKey(Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])),
  /** A transparent render of the character. */
  render: EncodedImage,
  height: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 2048})),
})
export type CompareRequest = typeof CompareRequest.Type

export const ComparedImage = Schema.Struct({
  image: EncodedImage,
  outline: Schema.NullOr(OutlineMatch),
  /** Why the reference has no outline to compare. */
  refused: Schema.optionalKey(Schema.String),
})
export type ComparedImage = typeof ComparedImage.Type

export const DiffRequest = Schema.Struct({
  before: EncodedImage,
  after: EncodedImage,
  maps: Schema.Array(AreaMap),
  labels: Schema.Tuple([Schema.String, Schema.String]),
})
export type DiffRequest = typeof DiffRequest.Type

export const DiffImage = Schema.Struct({
  image: EncodedImage,
  changedPercent: Schema.Finite,
  areas: Schema.Array(AreaChange),
})
export type DiffImage = typeof DiffImage.Type

export const ENGINE_EXPORT_FORMATS = ['glb', 'obj', 'animation', 'csv', 'maps', 'faceMaps', 'assembly'] as const
export const EngineExportFormat = Schema.Literals(ENGINE_EXPORT_FORMATS)
export type EngineExportFormat = typeof EngineExportFormat.Type

export const ExportedFile = Schema.Struct({
  name: Schema.String,
  bytes: Schema.Uint8Array,
  notices: Schema.Array(Schema.String),
})
export type ExportedFile = typeof ExportedFile.Type

export const GameExportRequest = Schema.Struct({
  resolution: Schema.optionalKey(TextureResolution),
  bones: Schema.optionalKey(GameBoneNames),
  twistBones: Schema.optionalKey(Schema.Boolean),
  expressions: Schema.optionalKey(Schema.Boolean),
  fullBody: Schema.optionalKey(Schema.Boolean),
  hair: Schema.optionalKey(GameHair),
  faceHair: Schema.optionalKey(GameFaceHair),
  textures: Schema.optionalKey(GameTextures),
  clips: Schema.optionalKey(Schema.Array(Schema.String)),
  lods: GameLods,
})
export type GameExportRequest = typeof GameExportRequest.Type

/** One level of detail of a game export. Levels are streamed: together they can exceed the frame limit. */
export const ExportedGameLevel = Schema.Struct({
  name: Schema.String,
  triangles: Schema.Int.annotate({description: 'Triangles of the character before any level is simplified'}),
  notices: Schema.Array(Schema.String),
  target: Schema.Finite,
  error: Schema.Finite.annotate({description: 'How far the surface may be from the full mesh, in metres'}),
  bytes: Schema.Uint8Array,
})
export type ExportedGameLevel = typeof ExportedGameLevel.Type

export const ProjectFile = Schema.Struct({
  name: Schema.String,
  bytes: Schema.Uint8Array,
})
export type ProjectFile = typeof ProjectFile.Type

export const EngineHelloRpc = Rpc.make('Engine.Hello', {
  payload: {protocol: Schema.Literal(ENGINE_PROTOCOL)},
  success: EngineHello,
  error: EngineError,
})

export const EngineIdleRpc = Rpc.make('Engine.Idle', {error: EngineError})

export const DocumentGetRpc = Rpc.make('Document.Get', {
  success: Schema.Struct({state: EditorState}),
  error: EngineError,
})

export const DocumentRestoreRpc = Rpc.make('Document.Restore', {
  payload: {state: EditorState},
  error: EngineError,
})

export const DocumentResetRpc = Rpc.make('Document.Reset', {
  payload: {preset: Preset},
  error: EngineError,
})

export const CommandRunRpc = Rpc.make('Command.Run', {
  payload: {
    command: CommandName,
    input: Schema.Unknown.annotate({
      description: "The command's decoded input, as the daemon validated it",
    }),
    /** A step of a drag. Its clothes and hair may stay unfitted until anything but a live call follows. */
    live: Schema.optionalKey(Schema.Boolean),
  },
  success: Schema.Struct({output: Schema.Unknown}),
  error: EngineError,
})

export const RenderStillRpc = Rpc.make('Render.Still', {
  payload: RenderRequest,
  success: RenderedImage,
  error: EngineError,
})

export const RenderSheetRpc = Rpc.make('Render.Sheet', {
  payload: SheetRequest,
  success: EncodedImage,
  error: EngineError,
})

export const RenderCompareRpc = Rpc.make('Render.Compare', {
  payload: CompareRequest,
  success: ComparedImage,
  error: EngineError,
})

export const RenderDiffRpc = Rpc.make('Render.Diff', {
  payload: DiffRequest,
  success: DiffImage,
  error: EngineError,
})

export const ExportFileRpc = Rpc.make('Export.File', {
  payload: {
    format: EngineExportFormat,
    resolution: Schema.optionalKey(TextureResolution),
    clips: Schema.optionalKey(Schema.Array(Schema.String)),
  },
  success: ExportedFile,
  error: EngineError,
})

export const ExportGameRpc = Rpc.make('Export.Game', {
  payload: GameExportRequest,
  success: ExportedGameLevel,
  error: EngineError,
  stream: true,
})

export const ProjectSaveRpc = Rpc.make('Project.Save', {
  success: ProjectFile,
  error: EngineError,
})

export const ProjectOpenRpc = Rpc.make('Project.Open', {
  payload: {bytes: Schema.Uint8Array},
  error: EngineError,
})

export const EngineRpcs = RpcGroup.make(
  EngineHelloRpc,
  EngineIdleRpc,
  DocumentGetRpc,
  DocumentRestoreRpc,
  DocumentResetRpc,
  CommandRunRpc,
  RenderStillRpc,
  RenderSheetRpc,
  RenderCompareRpc,
  RenderDiffRpc,
  ExportFileRpc,
  ExportGameRpc,
  ProjectSaveRpc,
  ProjectOpenRpc,
)
