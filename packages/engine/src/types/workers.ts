// Message protocols of the engine's dedicated workers: what the owner posts (`…Request`) and what
// the worker posts back (`…Response`), read from both sides. Worker files are checked with the
// WebWorker library (`tsconfig.worker.json`); type their handlers as
//   self.onmessage = ({data}: MessageEvent<FitWorkerRequest>) => …
// and the owner's as `worker.onmessage = ({data}: MessageEvent<FitWorkerResponse>) => …`.
// Payloads built by another batch's module are bridges (see engine.ts).
import type {RawCoefficients} from './frame.ts'
import type {EpicTables} from './engine.ts'
import type {GeometryGroup, IndexArray, TypedArray} from './geometry.ts'

/** Every worker reports failure as a message; some add the stack. */
export interface WorkerError {
  error: string
  name?: string
  stack?: string
}

// --- conform/fit-worker.ts  ←→  conform/fit.ts ---------------------------------------------

/** `conform/fit-runtime.ts` `packModel`: the trusted arrays the template solver needs. */
export type PackedFitModel = ReturnType<typeof import('../conform/fit-runtime.ts').packModel>

/** Every request carries the owner's sequence `id`; exactly one of the other keys is set. */
export type FitWorkerRequest =
  | {id: number; init: {model: PackedFitModel; root: string}}
  | {id: number; request: unknown}
  | {id: number; joints: unknown[]}
  | {id: number; estimate: unknown[]}

/** `init` answers `{id}`; `joints` answers a typed array; `request` and `estimate` an object of typed arrays. */
export type FitWorkerResponse = {id: number; value?: unknown} | ({id: number} & WorkerError)

// --- conform/face-worker.ts  ←→  conform/face.ts -------------------------------------------

export interface FaceWorkerRequest {
  /** The page's base URL (`globalThis.conformRoot` in the worker). */
  base: string
  parts: unknown
}

/** `conform/face-solve.ts` `solveFace`. */
export type FaceSolveResult = Awaited<ReturnType<typeof import('../conform/face-solve.ts').solveFace>>

export type FaceWorkerResponse = {value: FaceSolveResult} | WorkerError

// --- epic/measurement-worker.ts  ←→  app/measurement-preview.ts -----------------------------

export type MeasurementWorkerRequest =
  | {root: string}
  | {
      id: number
      prior: RawCoefficients
      initial: RawCoefficients
      /** Contour id → target (cm); contour 27 is Fat. */
      targets: Record<number, number>
      stableFat: boolean | undefined
      anchor: RawCoefficients | undefined
    }

export type MeasurementWorkerResponse =
  | {ready: true}
  | {id: number; targets: Record<number, number>; raw: RawCoefficients; anchor: RawCoefficients | undefined}
  | WorkerError

// --- motion/preview-worker.ts  ←→  app/preview-bake.ts, motion/preview-jobs.ts ----------------

/**
 * The first message to the dynamic preview worker: one bake (`app/preview-bake.ts`
 * `previewInput` + `previewOutfit`). Only the fields the worker reads by name are listed.
 */
export interface PreviewBakeRequest {
  template: string
  take?: unknown
  body: unknown
  model: unknown
  state: unknown
  items: unknown[]
  groom?: unknown
  rebuild?: boolean
  garmentBackend?: string
  pulloverOptimizer?: string
  bakeVersion?: string
  bodyVersion?: string
  direction?: number
  fullTake?: boolean
  startTime?: number
}

/** Later messages: a frame request, or a face refit (`motion/preview-cache.ts`). */
export type PreviewFrameRequest =
  | {index: number; buffer?: ArrayBuffer; direction?: number; hidden?: unknown[]}
  | {face: {model: unknown; fit: unknown; state: unknown}}

export type PreviewWorkerRequest = PreviewBakeRequest | PreviewFrameRequest

/** `motion/preview-decode.ts` `previewDecoder` output: posted bare, with `buffer` transferred. */
export type DecodedPreviewFrame = ReturnType<ReturnType<typeof import('../motion/preview-decode.ts').previewDecoder>>

/** What the device label of a progress report says ran. */
export type PreviewDevice = 'garment' | 'hair' | 'sweater' | 'both' | (string & {})

export type PreviewWorkerResponse =
  | {progress: number; device?: PreviewDevice; saving?: true; coverage?: unknown}
  | {uncached: true}
  | {waiting: true}
  | {coverage: unknown}
  | {
      ready: true
      restored?: boolean
      bodyCached?: boolean
      stats: unknown
      count?: number
      fps?: number
      length?: number
      layouts: unknown
      hairKey: string | undefined
      contactSlots?: TypedArray
      gameClip?: unknown
      coverage?: unknown
    }
  | DecodedPreviewFrame
  | WorkerError

// --- motion/section-worker.ts  ←→  motion/preview-worker.ts, motion/sitting-stream.ts -------

/**
 * The first message installs the parent's verified tables. Without `stream` it is one whole
 * section bake (`motion/preview-section.ts` `bake`); with `stream` it opens a seated stream, and
 * later messages ask for `{start, end}` intervals.
 */
export type SectionWorkerRequest =
  | ({tables: EpicTables; stream?: false} & Record<string, unknown>)
  | {tables: EpicTables; stream: true; start: number; end: number; input: unknown}
  | {start: number; end: number}

/** Whole bakes report `{step: true}` per key; streams report `{progress}` in [0, 1]. */
export type SectionWorkerResponse =
  | {step: true}
  | {progress: number}
  | {samples: unknown[]; start?: number}
  | WorkerError

// --- clothing/preview-patches-worker.ts  ←→  clothing/preview-geometry.ts --------------------

export interface PreviewPatchesRequest {
  positions: Float32Array
  normals: Float32Array
  indices: IndexArray
  groups: GeometryGroup[]
  uv: Float32Array | undefined
}

/** `clothing/preview-patches.ts` `buildPatches`. */
export type PreviewPatches = Awaited<ReturnType<typeof import('../clothing/preview-patches.ts').buildPatches>>

export type PreviewPatchesResponse = {patches: PreviewPatches} | {error: string}

// --- clothing/stretch-worker.ts  ←→  clothing/tailored.ts ------------------------------------

export interface StretchWorkerRequest {
  body: {triangles: Uint32Array; jointNames: string[]}
  ref: {positions: Float32Array; joints: Float32Array; stature: number; samples: {4: unknown}}
  item: {type: string; regions: unknown}
}

/** `clothing/stretch-fit.ts` `refitStretch`; every value is a typed array, all transferred. */
export interface StretchWorkerResponse {
  positions: Float32Array
  uv: Float32Array
  occlusion: Float32Array
  base: Float32Array
  contacts: Float32Array
}

// --- clothing/yarn-worker.ts  ←→  clothing/garment-programs.ts -------------------------------

/** The yarn worker takes no message: it posts its two textures once on start. */
export interface YarnWorkerResponse {
  wool: ReturnType<typeof import('../clothing/shader-wool.ts').woolPixels>
  rib: ReturnType<typeof import('../clothing/night/knitCrew-yarn.ts').ribPixels>
}

// --- clothing/library-fit-worker.ts  ←→  clothing/library-cache.ts ---------------------------

export interface LibraryFitRequest {
  /** The fitting session, sent with the first job of each worker only (`null` after). */
  session: unknown
  item: unknown
  /** Replaces the session frame's positions. */
  positions: Float32Array | undefined
  stretch: boolean
}

/** `clothing/library-fit.ts` `fitLibraryPiece`. */
export type LibraryFitResponse = ReturnType<typeof import('../clothing/library-fit.ts').fitLibraryPiece>

// --- hair-studio/strand-worker.ts  ←→  hair-studio/index.ts ----------------------------------

export type StrandShakeRequest =
  | {styled: {out: unknown; holds: unknown}; kick: unknown; contact: Float32Array; scalp: unknown}
  | {contact: Float32Array}
  | {until: number; settings: {stiffness: number; damping: number; wind: number}; pose: Float32Array | undefined}

/** The strand deltas at `until`, posted bare and transferred. */
export type StrandShakeResponse = Float32Array

// --- hair-studio/strand-order-worker.ts  ←→  hair-studio/strand-lookahead.ts -----------------

export interface StrandOrderRequest {
  axis: {x: number; y: number; z: number}
  motion: Float32Array
  /** First message only. */
  fibers?: {ids: unknown; inner: unknown; times: unknown}
  guideSamples?: unknown
  plan?: unknown
  slots?: unknown
  contact?: Float32Array
  /** The previous result's words, handed back for reuse. */
  words?: Uint32Array
}

export interface StrandOrderResponse {
  size: number
  words: Uint32Array
  motion: Float32Array
  contact: Float32Array | undefined
}

// --- hair-studio/strand-preview-worker.ts  ←→  hair-studio/strand-preview.ts -----------------

export type StrandPreviewRequest =
  | {source: unknown; scale: number}
  | {turnBudget: number; scale: number}
  | {zoom: true; scale: number}
  | {direction: ArrayLike<number>; scale: number}
  | {pass: 0 | 1 | 2 | 3}

/** A visibility plan: transferred arrays (`hair-studio/strand-preview-worker.ts` `send`). */
export interface StrandPreviewPlan {
  words: Uint32Array
  centers: Float32Array
  ranges: Uint32Array
}

export interface StrandPreviewResponse {
  kind: 'orbit' | 'turn' | 'zoom' | 'portrait' | 'moving' | 'continue'
  plan: StrandPreviewPlan | null
  scale: number | undefined
}

// --- hair-studio/locks/worker.ts  ←→  hair-studio/locks/prepare.ts ---------------------------

export interface LockWorkerRequest {
  key: string
  input: {ids: ArrayLike<number>} & Record<string, unknown>
  rebuild: boolean
}

export type LockWorkerResponse =
  | {progress: number}
  | {bake: {key: string; cached: boolean; bytes: number; storageError: string | undefined} & Record<string, unknown>}
  | {error: string}

// --- hair-studio/locks/package-worker.ts  ←→  hair-studio/locks/package.ts -------------------

export interface LockPackageRequest {
  bake: unknown
  fibers: unknown
  look: unknown
  name: string
  clip: unknown
  fields: unknown
  target: string
}

export type LockPackageResponse =
  | {message: string}
  | {bytes: Uint8Array; clipName: string | undefined}
  | {error: string}

// --- hair-studio/locks/runtime-worker.ts  ←→  hair-studio/locks/runtime.ts -------------------

export interface LockRuntimeRequest {
  files: unknown
  bake: Record<string, unknown>
  scalp: {data: ArrayLike<number>; w: number; h: number} | null | undefined
  fibers: Record<string, unknown>
}

export type LockRuntimeResponse = {bytes: Uint8Array} | {error: string}
