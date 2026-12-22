// Message protocols of the engine's dedicated workers: what the owner posts (`…Request`) and what
// the worker posts back (`…Response`), read from both sides. Worker files are checked with the
// WebWorker library (`tsconfig.worker.json`); type their handlers as
//   self.onmessage = ({data}: MessageEvent<FitWorkerRequest>) => …
// and the owner's as `worker.onmessage = ({data}: MessageEvent<FitWorkerResponse>) => …`.
// Payloads another module builds are bridges (see engine.ts).
import type {RawCoefficients} from './frame.ts'
import type {GeometryGroup, IndexArray} from './geometry.ts'
import type {LockInput} from './hair-locks.ts'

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

// --- conform/face-worker.ts  ←→  conform/face.ts -------------------------------------------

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

// --- motion/section-worker.ts  ←→  motion/preview-worker.ts, motion/sitting-stream.ts -------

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

// --- clothing/stretch-worker.ts  ←→  clothing/tailored.ts ------------------------------------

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

// --- hair-studio/strand-worker.ts  ←→  hair-studio/index.ts ----------------------------------

// --- hair-studio/strand-order-worker.ts  ←→  hair-studio/strand-lookahead.ts -----------------

export interface StrandOrderRequest {
  axis: {x: number; y: number; z: number}
  motion: Float32Array
  /** First message only. */
  fibers?: {ids: unknown; inner: unknown; times: unknown}
  guideSamples?: unknown
  plan?: unknown
  slots?: unknown
  contact?: Uint8Array
  /** The previous result's words, handed back for reuse. */
  words?: Uint32Array
}

export interface StrandOrderResponse {
  size: number
  words: Uint32Array
  motion: Float32Array
  contact: Uint8Array | undefined
}

// --- hair-studio/strand-preview-worker.ts  ←→  hair-studio/strand-preview.ts -----------------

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
  generation: number | undefined
}

// --- hair-studio/locks/worker.ts  ←→  hair-studio/locks/prepare.ts ---------------------------

export interface LockWorkerRequest {
  key: string
  input: LockInput
  rebuild: boolean
}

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

// --- hair-studio/locks/runtime-worker.ts  ←→  hair-studio/locks/runtime.ts -------------------
