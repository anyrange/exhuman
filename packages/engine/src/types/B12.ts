// Batch B12 (motion): clips, routines, takes, retargeting, the seated stream and the dynamic
// preview (bake, cache, decode). Types only. `motion/section-worker.ts` and
// `motion/preview-worker.ts` reach this file, so it uses no DOM-only name and imports neither
// `context.ts` nor `stage.ts`.
import type {
  BufferAttribute,
  BufferGeometry,
  Group,
  Material,
  Mesh,
  Object3D,
  Quaternion,
  Skeleton,
  Vector3,
} from 'three'
import type {IndexArray, TypedArray} from './geometry.ts'
import type {EngineRoot, EpicArchive, EpicTables} from './engine.ts'
import type {DynamicsFrameState, EpicFrame, HeadFrame, MotionPreviewOverlay, RestShape} from './frame.ts'
import type {
  DynamicsProfile,
  EditorState,
  EngineId,
  FitRecord,
  GarmentDamage,
  GarmentItem,
  GarmentMaterial,
  GarmentRegion,
  Groom,
} from './state.ts'
import type {HeadArchive, HeadPreviewState} from './B06.ts'
import type {PoseBody} from './B04.ts'
import type {DamageMark} from './B20.ts'

// ---------------------------------------------------------------------------------------------
// Clips (`clip.ts`, `routines.ts`, `voice.ts`, `take.ts`, `external.ts`, `sitting.ts`)

/** One sample of a clip: face controls, and DNA-axis bone channels when the clip moves the body. */
export interface ClipPose {
  raw: Float32Array
  rotations?: Float32Array
  translations?: Float32Array
  scales?: Float32Array
  /** Routine travel (`routines.ts`). */
  stance?: number
  pupil?: number
  /** Seated foot targets (`sitting.ts` `seatedTrack`). */
  feet?: SeatedFeetKeys
  weight?: number
}

/** One captured foot of the seated track: 30 floats, plus the measured floor correction. */
export type SeatedFootKeys = Float32Array & {correction?: number}

/** The two captured feet of the seated track (`for…in` reads them by side name). */
export interface SeatedFeetKeys {
  right: SeatedFootKeys
  left: SeatedFootKeys
  [side: string]: SeatedFootKeys
}

/** A bone binder of an external clip: writes poser channels (9 per joint) at `time`. */
export type ClipBinder = (time: number, d: Float32Array | Float64Array) => void

/** A playable clip: the catalog's built-in tracks, routines, voices, takes and external files. */
export interface PlayableClip {
  id?: string
  /** Seconds. */
  length: number
  fps: number
  frames?: number
  body?: boolean
  /** The clip carries face curves (a voice keeps its frame timing here). */
  face?: boolean | {frames: number; fps: number; length: number}
  planted?: boolean
  rightToe?: boolean
  seated?: boolean
  external?: boolean
  baked?: boolean
  bytes?: Uint8Array
  label?: string
  bind?(body: ExternalBody, rest: Pick<RestShape, 'joints' | 'rotations'>): ClipBinder
  sampler(options?: {independent?: boolean}): (time: number) => ClipPose
}

/** The `.fmo` metadata of a track (`clip.ts` `read`). */
export interface ClipChannelMeta {
  fps: number
  frames: number
}

export interface ClipMeta {
  id: string
  face: ClipChannelMeta & {ids: number[]; values: number[]}
  body?: ClipChannelMeta & {r: number[]; t: number[]; s: number[]}
}

/** A catalog entry (`motion/catalog.json`). */
export interface ClipCatalogEntry {
  length: number
  fps: number
  bytes: number
  sha256: string
  [key: string]: unknown
}

/** A routine of the standing loop (`routines.ts` `routines`). */
export interface Routine {
  label: string
  travel: number
  cues: [time: number, accent: string, strength: number][]
}

/** The skeleton an external binder reads; a T-pose source is re-posed with `createPoser`. */
export type ExternalBody = PoseBody

/** A recorded voice track (`voice.ts` `readVoice`); `item` is its attachment record. */
export interface VoiceItem {
  id: string
  name: string
  duration: number
  mime: string
  peaks: number[]
}

/** A captured take (`take.ts` `captureTake`): sampled channels that cross to the workers. */
export interface CapturedTake {
  fps: number
  count: number
  stride: number
  length: number
  physics: boolean
  bytes?: Uint8Array
  width?: number
  motion?: Float32Array | null
  raw?: Float32Array | null
  voice?: boolean
  external?: boolean
  planted?: boolean
  rightToe?: boolean
}

// ---------------------------------------------------------------------------------------------
// Retargeting (`retarget.ts`, `retarget-pbik.ts`)

/** One bone of the retarget pass. `body` and the goals are set by the IK. */
export interface RetargetBone {
  i: number
  name: string
  parent: RetargetBone | undefined
  invRefQ: Quaternion
  invLocal: Quaternion
  offset: Vector3
  refT: Vector3
  refQ: Quaternion
  sourceBindT: Vector3
  sourceBindQ: Quaternion
  sourceQ: Quaternion
  sourceT: Vector3
  worldQ: Quaternion
  worldT: Vector3
  local: Quaternion
  body: RigidBody | null
  effector: boolean
  goalT?: Vector3
  goalQ?: Quaternion
}

/** A rigid body of the full-body IK. */
export interface RigidBody {
  bone: RetargetBone
  children: RetargetBone[]
  rotation: Quaternion
  invInput: Quaternion
  center: Vector3
  local: Vector3
  free: number
  weight: number
  torque: number
  sub: boolean
  locked: boolean
}

/** The retarget profile (`motion/retarget-data.js` table). */
export interface RetargetProfile {
  source: [
    name: string,
    parent: string,
    x: number,
    y: number,
    z: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
  ][]
  chains: Record<string, string[]>
  pins: string[][]
  order: string[]
  stiffness: Record<string, number>
  hinges: Record<string, number>
  maxAngle: number
  relaxation: number
  mass: number
  iterations: number
  subIterations: number
}

// ---------------------------------------------------------------------------------------------
// Dynamic preview: the worker input (`preview-input.ts`, `app/preview-bake.ts`)

/**
 * The body a preview worker receives (`previewInput`). Only archive slices cross (joint names,
 * parents, topology, anchor, triangles, engine, regions; the seated stream adds the joint
 * tables), but the workers hand it to modules typed against the archive.
 */
export type PreviewBody = EpicArchive & {
  engine: EngineId
  /** Set by the section worker. */
  dynamicPreview?: boolean
  head?: PreviewHeadRig
}

/** The head rig a worker poses from the fitted tables (`poseFromFit`), or the page's head runtime. */
export interface PreviewHeadRig {
  rawControls?: string[]
  previewPose(settings: unknown): (raw: Float32Array, out?: Float32Array) => Float32Array
}

/** The head of an encoded frame: the fitted parts and the face controls. */
export type PreviewHead = Pick<HeadFrame, 'anchor' | 'teeth' | 'eyeLeft' | 'eyeRight' | 'lashes'> & {
  raw: Float32Array
}

/** A soft-tissue cage whose vectors lost their prototype in `postMessage` (`RestShape.breastCages`). */
export interface PreviewCage {
  root: object
  normal: object
  rest: object[]
  upright: object[]
}

/**
 * The fitted frame a preview worker receives (`previewInput` `model`): a structured clone of the
 * fields the bake reads (positions, joints, rotations, values, skin, rest arrays and cages, head
 * parts, stature, the waist tape), typed as the frame it was copied from.
 */
export type PreviewModel = EpicFrame

/** The project fields a bake reads (`previewInput` `state`). */
export interface PreviewState {
  correctives: boolean
  detail: EditorState['detail']
  custom: boolean
  dynamics: DynamicsProfile | undefined
  head: EditorState['head']
  packVersion?: string
  digits?: EditorState['digits']
  controls?: object
  sittingBodyOnly?: boolean
}

/** A worn garment as a preview worker sees it. */
export type PreviewItem = GarmentItem & {authoredDrape?: FitRecord}

/** A groom's bake input (`studio.bakeInput`); the hair modules own its fields. */
export interface PreviewGroom {
  /** The lock rig of a lock groom; absent for strands. */
  rig: object | null | undefined
  settings: Groom | undefined
  src: unknown
  rest: unknown
  scale?: number
  lockKey?: string
  fibers?: {out: Float32Array; ids: ArrayLike<number>; times?: unknown}
}

/** The whole bake request (`app/preview-bake.ts`): `previewInput` plus the cache policy. */
export interface PreviewInput {
  body: PreviewBody
  model: PreviewModel
  state: PreviewState
  items: PreviewItem[]
  template: string
  fit: HeadPreviewState
  base: string
  cuff: number | null
  groom?: PreviewGroom
  db: HeadArchive
  take?: CapturedTake
  rebuild?: boolean
  garmentBackend?: string | null
  pulloverOptimizer?: string | null
  bakeVersion?: string
  bodyVersion?: string
  direction?: number
  fullTake?: boolean
  startTime?: number
}

/** A section bake (`section-worker.ts` → `preview-section.ts` `bake`). */
export interface SectionInput extends PreviewInput {
  tracks: Record<string, ArrayBuffer>
  start: number
  end: number
  fps: number
  warm: number
  overlap: number
  stride: number
}

// ---------------------------------------------------------------------------------------------
// Dynamic preview: layouts and keys (`preview-encode.ts`, `preview-layout.ts`)

export interface PreviewAttribute {
  array: TypedArray
  itemSize: number
}

export interface PreviewGroup {
  start: number
  count: number
  materialIndex?: number
}

/** One garment mesh of a key's layout (`preview-encode.ts` `describe`). */
export interface PreviewMeshLayout {
  id: string
  renderOrder: number
  castShadow: boolean
  /** Static attributes, except position, normal and the knit channels. */
  attributes: Record<string, PreviewAttribute>
  dyed: string[] | undefined
  index: IndexArray
  groups: PreviewGroup[]
  waleIndices: Uint32Array | undefined
  preSettled?: true
  tearIds?: number[]
  regions: string[]
  count: number
}

/** The shared layout of a run of keys: the contact patch and the garment meshes. */
export interface PreviewLayout {
  mask: Uint8Array | undefined
  weights: Float32Array | undefined
  meshes: PreviewMeshLayout[]
}

/** The interpolated channels of a key or a decoded frame. */
export interface PreviewChannels {
  /** Body, then head anchor, teeth, eyes, lashes, then one per garment mesh. */
  positions: Float32Array[]
  strain: (Float32Array | undefined)[]
  knit: Float32Array | undefined
  motion?: Float32Array | undefined
  contact?: Uint8Array | Uint32Array | undefined
  joints: Float32Array
  rotations: Float32Array
  raw: Float32Array
  loads?: number[]
  pupil?: number | undefined
  fan?: Uint8Array
}

/** A baked key (`encodePreview`): `layout` until `joinSections` replaces it by `id`. */
export interface PreviewKey extends PreviewChannels {
  layout?: PreviewLayout
  id?: number
  loads: number[]
  contact?: Uint32Array | undefined
  contactSize?: number
  joinContacts?: (Uint32Array | null | undefined)[]
  support?: Uint8Array
  /** Facial deltas between physics keys (`take.ts` `bakeFaceKeys`). */
  expressions?: Int16Array[]
  /** Raw pattern particles by mesh slot (`preview-cloth.ts`). */
  attachments?: Float32Array[]
}

/** The keys of one section or of the whole loop. */
export interface PreviewTrack {
  samples: PreviewKey[]
  layouts: PreviewLayout[]
}

/** A section bake's result. */
export interface PreviewSection {
  samples: PreviewKey[]
  start: number
}

/** The frame the encoder reads: a dynamics step, with its head and loads. */
export type EncodedFrame = Omit<EpicFrame, 'head' | 'dynamics'> & {
  head: HeadFrame & {raw: Float32Array}
  dynamics: {loads: number[]}
}

/** A garment mesh with the wardrobe item it draws. */
export interface PreviewMeshEntry {
  id: string
  mesh: PreviewSourceMesh
}

/** The live garment mesh fields the encoder reads. */
export interface PreviewSourceMesh {
  geometry: {
    attributes: Record<string, {array: Float32Array; itemSize: number; count: number}>
    index: {array: IndexArray; version: number}
    groups: PreviewGroup[]
    userData?: {waleIndices?: Uint32Array}
  }
  material: {name: string; vertexColors: boolean; color: {getHex(): number}}[]
  renderOrder: number
  castShadow: boolean
  userData?: {preSettled?: boolean}
  knitShell?: {tearRuns?: {id: number; pattern: unknown}[]}
}

/** A decoded frame (`previewDecoder`): views into one transferable buffer. */
export interface DecodedFrame extends PreviewChannels {
  index: number
  id: number
  buffer: ArrayBuffer
  motion: Float32Array | undefined
  contact: Uint8Array | undefined
  loads: number[]
  layerKey?: string
  layerShadow?: Uint8Array
  supportA?: Uint8Array
  supportB?: Uint8Array
  supportMix?: number
  bounds: number[][]
  shading: Float32Array[]
  /** Meshes whose normals the page computes on demand (hidden in the last view). */
  deferred?: number[]
  normal: Float32Array
  /** Set by the page (`openPreview`). */
  strandOrder?: unknown
}

/** A frame request to a decoder. `boundary` is the next interval's first key (streamed takes). */
export interface DecodeRequest {
  index: number
  buffer?: ArrayBuffer
  boundary?: PreviewKey | false | undefined
  hidden?: string[]
  direction?: number
}

/** A face (`preview-face.ts` `faceReference`): the rest points a refit compares against. */
export interface FaceReference {
  points: Float32Array
  anchor: Float32Array
  projection: ArrayLike<number>
}

/** A stored face reference with its identity key. */
export type KeyedFaceReference = FaceReference & {key: string | undefined}

/** The bake statistics a worker reports. Built by the clothing backends; read loosely here. */
export interface PreviewStats {
  cached?: boolean
  seconds?: number
  backend?: string | null
  device?: string
  optimizer?: string | null
  knit?: PreviewStats[]
  [key: string]: unknown
}

/** A whole loop (`preview-worker.ts`): keys, layouts, stats and the face it was baked with. */
export interface PreviewLoop extends PreviewTrack {
  stats: PreviewStats | undefined
  face: KeyedFaceReference
  generation?: string
  restored?: boolean
  patternKey?: string
}

/** The `ready` message of a preview worker, as the page keeps it (`openPreview` `info`). */
export interface PreviewInfo {
  layouts: PreviewLayout[]
  length: number
  fps: number
  count: number
  seated?: boolean
  streamed?: boolean
  hairKey: string | undefined
  contactSlots?: Uint32Array
  coverage?: unknown
}

/** The page side of a preview job (`preview-jobs.ts` `acquire`). */
export interface PreviewClient {
  interactive: boolean
  readonly ready: boolean
  readonly queued: boolean
  face: unknown
  /** Set by the player (`openPreview`). */
  onmessage?(event: {data: PreviewMessage}): void
  onerror?(error: unknown): void
  postMessage(data: unknown, transfer?: Transferable[]): void
  release(cancel?: boolean): void
}

/** Any message of a preview worker, read field by field: progress, ready, errors or a decoded frame. */
export interface PreviewMessage extends Partial<DecodedFrame> {
  error?: string
  name?: string
  stack?: string
  ready?: boolean
  progress?: number
  device?: string
  saving?: boolean
  coverage?: StreamCoverage
  waiting?: boolean
  uncached?: boolean
  restored?: boolean
  bodyCached?: boolean
  stats?: PreviewStats
  count?: number
  fps?: number
  length?: number
  layouts?: PreviewLayout[]
  hairKey?: string
  contactSlots?: Uint32Array
  gameClip?: GameClip | null
  streamed?: boolean
  seated?: boolean
}

/** The decoded garment preview a frame carries (`frame.preview`, `openPreview`). */
export interface PreviewOverlay extends MotionPreviewOverlay {
  strandOrder?: unknown
  motion?: Float32Array
  supportMix?: number
  layerKey?: string
  contact?: Uint8Array
  supportA?: Uint8Array
  supportB?: Uint8Array
  fan?: Uint8Array
  layerShadow?: Uint8Array
}

/** A garment mesh of a decoded preview (`preview-cache.ts` `garmentGroup`). */
export type GarmentPreviewMesh = Mesh<BufferGeometry<Record<string, BufferAttribute>>, Material[]>

/** The group of decoded garment meshes. */
export type GarmentPreviewGroup = Group & {children: GarmentPreviewMesh[]}

/** The frame a preview player shows (`openPreview` `model`). */
export type PreviewFrame = Omit<EpicFrame, 'preview' | 'dynamics'> & {
  preview?: PreviewOverlay
  dynamics: DynamicsFrameState
}

/** The recorded tears of a damaged garment (`item.damageBake`). */
export interface PreviewDamageBake {
  marks: DamageMark[]
}

// ---------------------------------------------------------------------------------------------
// Seated and streamed takes (`sitting-*.ts`)

/** A lock checkpoint between stream sections (`sitting-hair.ts`). */
export interface HairCheckpoint {
  index: number
  anchored: boolean
  support: Uint8Array | undefined
  state: unknown
}

/** One stream section as it is baked, stored and restored. */
export interface StreamPage extends PreviewTrack {
  checkpoint?: HairCheckpoint
  bodyCached?: boolean
  packedBody?: PackedTrack
  packedMotion?: Int16Array[]
}

/** A stream page's body as stored: positions quantized to 16 bits where they fit. */
export interface PackedTrack {
  samples: (Omit<PreviewKey, 'positions'> & {positions: (Float32Array | Int16Array)[]})[]
  layouts: PreviewLayout[]
}

/** The lock track of a stream page as stored. */
export interface StreamLocks {
  hair: string
  checkpoint: HairCheckpoint | undefined
  motion: Int16Array[] | undefined
  support: (Uint8Array | undefined)[]
  fan?: (Uint8Array | undefined)[]
}

/** A frame request to a preview worker, or a face refit. */
export interface FrameRequest extends DecodeRequest {
  face?: {model: EpicFrame; fit: HeadPreviewState; state: PreviewState}
}

/** A section worker lane of the seated stream. */
export interface StreamLane {
  busy: boolean
  worker?: Worker | null
}

/** A row of the seated store's `sizes`. */
export interface StreamRow {
  key: string
  id: number
  bodyBytes: number
  bytes: number
  saved: number
  tracks?: StreamTrackRow[]
  hair?: unknown
}

export interface StreamTrackRow {
  key: string
  bytes: number
  saved: number
  anchored: boolean
}

// ---------------------------------------------------------------------------------------------
// Face playback (`face-player.ts`, `preview-face.ts`)

/** The fitted head parts a face player displaces. */
export type HeadPart = 'anchor' | 'teeth' | 'eyeLeft' | 'eyeRight' | 'lashes'

/** What `facePlayer` reads of the body: the head rig and the neutral surface. */
export interface FacePlayerBody {
  head?: PreviewHeadRig | null
  anchor: ArrayLike<number>
}

/** One posed face: the moved body surface and a head frame (two alternating buffers). */
export interface FaceSurface {
  positions: Float32Array
  head: HeadFrame
}

/** `facePlayer`: poses the face for raw controls. */
export type FacePlay = (raw: Float32Array) => FaceSurface

// ---------------------------------------------------------------------------------------------
// Animated identity (`frame.ts`)

/** The body an actor poses: the archive with a head rig (the page's head runtime or a worker's fitted tables). */
export type AnimatedBody = EpicArchive & {head?: PreviewHeadRig}

/** The project fields an actor reads (`s`, or a worker's `PreviewState`). */
export type AnimatedState = Pick<EditorState, 'head' | 'correctives' | 'custom' | 'detail'> & {
  digits?: EditorState['digits']
}

/** `createRetargeter`: converts DNA-axis local rotations and translations to poser channels. */
export type Retarget = (
  localRotations: ArrayLike<number>,
  localTranslations: ArrayLike<number>,
  d: Float64Array,
) => Float64Array

export interface AnimateOptions {
  bodyTrack?: boolean
  faceTrack?: boolean
  captureLocal?: boolean
  ground?: boolean
  retargeter?: (body: AnimatedBody, rest: RestShape) => Retarget
}

/** A node of an imported animation file (`external.ts` `readMotion`), as `traverse` visits it. */
export type ImportedNode = Object3D & {
  isBone?: boolean
  isSkinnedMesh?: boolean
  isMesh?: boolean
  skeleton?: Skeleton
  geometry?: BufferGeometry
  material?: Material | Material[]
}

/** A garment as `motionOutfit` reads it for the body key: any field may be dropped or loosened. */
export type MotionItemCut = Omit<PreviewItem, 'name' | 'region' | 'regions' | 'drape' | 'authoredDrape'> & {
  name?: unknown
  region?: unknown
  regions: Record<string, MotionRegion>
  drape?: unknown
  authoredDrape?: unknown
  [key: string]: unknown
}

/** A region as the body key keeps it (`motionOutfit`). */
export type MotionRegion = Omit<GarmentRegion, 'name' | 'material' | 'damage'> & {
  name?: unknown
  material?: GarmentMaterial
  damage?: Partial<GarmentDamage>
  opacity?: number
}

/** An automatic pullover fit (`clothing.previewSnapshot()`): the settled drape and the pose it was settled in. */
export interface PreviewFit {
  id: string
  key?: unknown
  pose?: readonly number[] | Float32Array
  preview?: FitRecord | null
}

/** The frame `previewInput` copies for a worker (the producer side of `PreviewModel`). */
export interface PreviewModelInput extends Pick<
  EpicFrame,
  | 'positions'
  | 'joints'
  | 'rotations'
  | 'values'
  | 'skin'
  | 'restPositions'
  | 'restJoints'
  | 'restRotations'
  | 'stature'
> {
  rest: Pick<
    RestShape,
    | 'positions'
    | 'joints'
    | 'rotations'
    | 'globals'
    | 'headProjection'
    | 'attachmentTransform'
    | 'breastCages'
    | 'gluteCages'
  > & {
    head: PreviewHeadInput
  }
  head: PreviewHeadInput
  samples: Record<number, unknown>
  skinMatrices?: Float64Array | null
  normals?: Float32Array
  digits?: unknown
  seated?: boolean
}

/** The head parts `previewInput` copies. */
export type PreviewHeadInput = Pick<
  HeadFrame,
  'anchor' | 'raw' | 'teeth' | 'eyeLeft' | 'eyeRight' | 'lashes' | 'brows' | 'lashStyle' | 'scale'
>

/** The archive slices `previewInput` copies (the producer side of `PreviewBody`). */
export type PreviewBodyInput = Pick<
  EpicArchive,
  'jointNames' | 'parents' | 'topology' | 'anchor' | 'triangles' | 'regions'
> &
  Partial<Pick<EpicArchive, 'jointBase' | 'jointRotation' | 'offsets' | 'jointIds' | 'weights'>> & {engine: EngineId}

/** One cached preview worker (`preview-jobs.ts`). */
export interface PreviewJob {
  key: string
  face: unknown
  /** The bake request until the worker starts. */
  input: unknown
  worker?: Worker | null
  controller?: AbortController
  ready?: PreviewMessage
  progress?: PreviewMessage
  client?: PreviewClient | null
}

export interface PreviewJobsOptions {
  parallel?: number
  warm?: number
  queued?: number
  canReuse?: (ready: PreviewMessage) => boolean
}

/** Starts a preview worker (`app/preview-bake.ts`). */
export type PreviewSpawn = (options: {signal: AbortSignal; interactive: () => boolean}) => Worker

/**
 * The worker scope as a module shared by the page and the workers posts to it (the DOM library
 * types `self` as the window, whose `postMessage` takes a target origin).
 */
export interface PostingScope {
  postMessage(message: unknown, transfer?: Transferable[]): void
}

/** A message to a section worker: a whole section bake, or the first or a later interval of a stream. */
export type SectionMessage = Partial<SectionInput> & {
  start: number
  end: number
  tables?: EpicTables
  stream?: boolean
  input?: SectionInput
}

/** An opened stream section (`sitting-section.ts` `sittingSection`). */
export type StreamSection = Awaited<ReturnType<typeof import('../motion/sitting-section.ts').sittingSection>>

/** The cloth server request of a moving sweater (`preview-sweater.ts` `previewSweater`). */
export interface SweaterRequest {
  type: string
  motion: unknown
  indices: number[]
  groups: {start: number; count: number; name: string}[]
  physical: Record<string, unknown>
  body: unknown
  bodyIndices: number[]
  supports?: {indices: unknown; motion: unknown}[]
  preSettled?: boolean
}

/** The page document as `previewInput` reads it (the module is also reached from worker programs). */
export interface BaseDocument {
  readonly baseURI: string
}

// ---------------------------------------------------------------------------------------------
// Preview store (`preview-store.ts`)

/** A header row of the loop cache (`forma.dynamic` `bakes`). */
export interface PreviewRow {
  key: string
  count: number
  revision: number
  bodyBytes: number
  bytes?: number
  saved?: number
  face: KeyedFaceReference
  stats: PreviewStats | undefined
  patternKey: string | undefined
  generation: string
  hair: {key: string; bytes: number}[]
}

/** A stored lock hair key: packed Int16 motion with its garment support and optional fan bytes. */
export interface StoredLockKey {
  motion: Int16Array
  support: Uint8Array
  fan?: Uint8Array
}

/** A stored hair key: packed lock motion with its garment support, or strand motion with contacts. */
export interface StoredHairKey {
  motion: Float32Array | Int16Array
  support?: Uint8Array
  fan?: Uint8Array
  contact?: Uint32Array
  contactSize?: number
  joinContacts?: (Uint32Array | null | undefined)[]
}

/** The published lock clip a game export reads (`gameClip` of the worker's ready message). */
export interface LockClipReceipt {
  key: string
  trackKey: string
  keys: number
  generation: string
}

/** A published hair lock clip (`preview-worker.ts` `gameClip`): its receipt and loop timing. */
export interface GameClip extends LockClipReceipt {
  hairKey: string | undefined
  fps: number
  stride: number
  bakeVersion: string
  bodyVersion: string
}

/** How much of a streamed take is baked (`sitting-stream.ts` `coverage`). */
export interface StreamCoverage {
  fullTake?: boolean
  done: number
  total: number
}

/**
 * The editor context members `captureTake` reads (`motion/take.ts`). Worker-reached through
 * `motion/preview-decode.ts`, so it stays clear of `types/context.ts`.
 */
export interface TakeContext {
  dynamics: {enabled: boolean}
  runtime: {root: EngineRoot}
  model: unknown
}

/** The fingerprints and loop timing `bake` hands to `prepare` (`motion/preview-worker.ts`). */
export interface PreviewPrepareKeys {
  rawKey: string | undefined
  identity: string | undefined
  patternKey: string | undefined
  fps: number
  count: number
  stride: number
  keys: number
}

/** A section worker's reply to the preview worker: progress, an error, or its finished section. */
export type SectionReply = PreviewSection & {error?: string; step?: boolean}
