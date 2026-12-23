import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

export const API_VERSION = 1

export const SESSION_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
export const CLIENT_LABEL_PATTERN = /^[\w.-]{1,32}$/u
export const COMMAND_NAME_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)*$/u

export const SessionName = Schema.String.check(
  Schema.isPattern(SESSION_NAME_PATTERN, {
    message: 'Letters, digits, ".", "_" or "-" (max 64)',
  }),
).pipe(Schema.brand('SessionName'))
export type SessionName = typeof SessionName.Type

export const SnapshotName = Schema.String.check(Schema.isBetweenLength(1, 64)).pipe(Schema.brand('SnapshotName'))
export type SnapshotName = typeof SnapshotName.Type

export const Revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(Schema.brand('Revision'))
export type Revision = typeof Revision.Type

export const StateHash = Schema.String.check(Schema.isPattern(/^[0-9a-f]{16}$/u)).pipe(Schema.brand('StateHash'))
export type StateHash = typeof StateHash.Type

export const ClientLabel = Schema.String.check(Schema.isPattern(CLIENT_LABEL_PATTERN)).pipe(Schema.brand('ClientLabel'))
export type ClientLabel = typeof ClientLabel.Type

const AGENT = 'agent.'
/** The label of a named agent (`exh --as NAME`). Its `undo` and `redo` touch only its own steps. */
export const agentLabel = (name: string) => `${AGENT}${name}`
export const isAgentLabel = (label: string) => label.startsWith(AGENT)

export const CoalesceKey = Schema.String.check(Schema.isBetweenLength(1, 64)).pipe(Schema.brand('CoalesceKey'))
export type CoalesceKey = typeof CoalesceKey.Type

export const ViewerId = Schema.String.check(Schema.isBetweenLength(1, 64)).pipe(Schema.brand('ViewerId'))
export type ViewerId = typeof ViewerId.Type

export const CommandName = Schema.String.check(Schema.isPattern(COMMAND_NAME_PATTERN))

export const IsoDateTime = Schema.String.annotate({format: 'date-time'})

export const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u, {message: 'Use a #RRGGBB color'}))

export const FilePath = Schema.String.check(Schema.isMinLength(1)).annotate({
  description: 'Absolute path, or relative to the CLI working directory',
})

export const Vec3 = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite])
export type Vec3 = typeof Vec3.Type

export const ImageFormat = Schema.Literals(['png', 'jpeg', 'webp'])
export type ImageFormat = typeof ImageFormat.Type

export const IMAGE_MIME: Record<ImageFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

export const EncodedImage = Schema.Struct({
  format: ImageFormat,
  width: Schema.Int,
  height: Schema.Int,
  bytes: Schema.Uint8Array,
})
export type EncodedImage = typeof EncodedImage.Type

export const VIEW_ANGLES = ['front', 'back', 'left', 'right', 'threeQuarter', 'top', 'bottom'] as const
export const ViewAngle = Schema.Literals(VIEW_ANGLES)
export type ViewAngle = typeof ViewAngle.Type

export const CROPS = [
  'full',
  'far',
  'head',
  'eyes',
  'mouth',
  'torso',
  'hips',
  'handPair',
  'hands',
  'legs',
  'feet',
] as const
export const Crop = Schema.Literals(CROPS)
export type Crop = typeof Crop.Type

export const NAMED_VIEWS = {
  front: {view: 'front', crop: 'full'},
  back: {view: 'back', crop: 'full'},
  left: {view: 'left', crop: 'full'},
  right: {view: 'right', crop: 'full'},
  'three-quarter': {view: 'threeQuarter', crop: 'full'},
  threeQuarter: {view: 'threeQuarter', crop: 'full'},
  face: {view: 'front', crop: 'head'},
  'face-three-quarter': {view: 'threeQuarter', crop: 'head'},
  'face-left': {view: 'left', crop: 'head'},
  'face-right': {view: 'right', crop: 'head'},
  'face-back': {view: 'back', crop: 'head'},
  eyes: {view: 'front', crop: 'eyes'},
  hands: {view: 'front', crop: 'handPair'},
  feet: {view: 'threeQuarter', crop: 'feet'},
  torso: {view: 'front', crop: 'torso'},
  hips: {view: 'front', crop: 'hips'},
  legs: {view: 'front', crop: 'legs'},
  top: {view: 'top', crop: 'full'},
} as const satisfies Record<string, {readonly view: ViewAngle; readonly crop: Crop}>
export type NamedView = keyof typeof NAMED_VIEWS
export const NAMED_VIEW_NAMES = Object.keys(NAMED_VIEWS) as ReadonlyArray<NamedView>
export const NamedView = Schema.Literals(NAMED_VIEW_NAMES)

export const Side = Schema.Literals(['both', 'left', 'right'])
export type Side = typeof Side.Type

export const Camera = Schema.Struct({
  position: Vec3.annotate({
    description: 'Camera position [x,y,z] in metres (Y up, character faces +Z)',
  }),
  target: Vec3.annotate({description: 'Look-at point [x,y,z]'}),
  up: Schema.optionalKey(Vec3),
})
export type Camera = typeof Camera.Type

export const Viewpoint = Schema.Struct({
  position: Vec3,
  target: Vec3,
  crop: Crop,
  side: Side,
  up: Schema.optionalKey(Vec3),
  depth: Schema.optionalKey(Schema.Finite),
  gate: Schema.optionalKey(Schema.Finite),
})
export type Viewpoint = typeof Viewpoint.Type

export const EditorState = Schema.Record(Schema.String, Schema.Unknown).annotate({
  description: 'The editor state: the project JSON a .exhuman file stores (opaque until the engine port types it)',
})
export type EditorState = typeof EditorState.Type

export const DiffEntry = Schema.Struct({
  path: Schema.String,
  from: Schema.Unknown,
  to: Schema.Unknown,
})
export type DiffEntry = typeof DiffEntry.Type

export const ChangeSummary = Schema.Struct({
  changed: Schema.Array(Schema.String).annotate({
    description: 'State paths that changed (top two levels)',
  }),
  revision: Revision.annotate({description: 'Journal revision after the command'}),
  diff: Schema.Array(DiffEntry),
  coalesced: Schema.optionalKey(Schema.Boolean),
})
export type ChangeSummary = typeof ChangeSummary.Type

export const withDefault =
  <S extends Schema.Top>(value: S['Type'] & S['Encoded']) =>
  (schema: S) =>
    Schema.withDecodingDefaultKey<S['Rebuild']>(Effect.succeed(value))(schema.annotate({default: value}))
