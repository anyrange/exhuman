// The engine session `ctx` (built in `host/`, extended by `app/runtime.ts` `bindRuntime`), split by
// owner. Engine modules that take `ctx` type it with the narrowest intersection of slices they
// read, for example
//   export function localRig(ctx: Pick<DocumentSlice, 's' | 'snapshot' | 'replace' | 'notify'> & RuntimeSlice)
import type {ClothFitSnapshot} from './hair.ts'
import type {GameClipInput} from './hair-locks.ts'
import type {EngineRoot, EngineRuntime, IdentityFile, PresetLibrary, RangeBounds, EpicSolveOptions} from './engine.ts'
import type {BodyFrame} from './frame.ts'
import type {CameraTools, CropId, Side, Stage} from './stage.ts'
import type {EditorState} from './state-link.ts'

// --- Document: project state, history, edit pipeline -----------------------------------------

/** Where the open project came from (`ctx.origin`). */
export interface DocumentOrigin {
  id?: string
  file?: unknown
  fresh?: boolean
  state?: EditorState
}

/** An undo/redo entry (`ctx.checkpoint()`, `ctx.pending`). */
export interface Checkpoint {
  s: EditorState
  origin: DocumentOrigin | null
}

/** `ctx.edit` phases: `'drag'` keeps the edit open; any other phase ends it. */
export type EditPhase = 'commit' | 'drag' | 'end'

/** Options of `ctx.edit(write, phase, options)` read by `app/editor.ts`. */
export interface EditOptions {
  panel?: boolean
  measure?: boolean
  measurementId?: number
  resetFit?: boolean
  /** A step of a drag: solve the body exactly, but leave clothes and hair for `EngineSession.finishLive`. */
  live?: boolean
  /** `false` skips the solve and redraw. */
  scene?: boolean
  range?: boolean
  fit?: boolean
  torso?: string
  definition?: boolean
  neck?: boolean
  blendPreview?: unknown
  updateReadings?: () => void
}

/** Options of `ctx.replace(state, options)`. */
export interface ReplaceOptions {
  newProject?: boolean
  resetFace?: boolean
  id?: string
  [option: string]: unknown
}

export interface DocumentSlice {
  s: EditorState
  origin: DocumentOrigin | null
  readonly saveId: string | undefined
  pending: Checkpoint | null
  undo: Checkpoint[]
  redo: Checkpoint[]
  /** Busy flag: edits are ignored while set. */
  loading: boolean
  /** Mirror pose edits to the paired joint (`app/editor.ts`). */
  poseMirror?: boolean
  snapshot(includeView?: boolean): EditorState
  checkpoint(): Checkpoint
  remember(snapshot: Checkpoint | null | undefined): void
  /** Undo (`dir < 0`) or redo through `task`; `undefined` when there is nothing to travel to. */
  travel(dir: number): Promise<void> | undefined
  /** Applies `write` to `ctx.s`, solves and redraws; returns nothing (errors go to `abortEdit`). */
  edit(write: (s: EditorState) => void, phase?: EditPhase, options?: EditOptions): void
  abortEdit(error: unknown): void
  /** Resolves `false` when the user declined to replace the wardrobe, `true` once replaced. */
  replace(state: EditorState, options?: ReplaceOptions): Promise<boolean | undefined>
  /** Runs `fn` with the busy flag set; errors are reported through `error` and resolve `undefined`. */
  task<T>(label: string, fn: () => Promise<T>): Promise<T | undefined>
  notify(label: string, error?: boolean): void
  error(error: unknown): void
  setPose(id: string): void
  /** Texture export size in pixels. */
  resolution: number
  /** The IndexedDB project list. */
  saved: unknown[]
  rebounds?: boolean
  cachedBounds?: RangeBounds[] | null
}

// --- EngineRuntime + BodySolver: identity, solve, ranges --------------------------------------

/** Options of `ctx.fitIdentity(follow, s, options)` (`app/runtime.ts`). */
export interface FitIdentityOptions {
  inspectTeeth?: boolean
  bodyStateOnly?: boolean
  measurementPreview?: EpicSolveOptions['measurementPreview']
  posePreview?: EpicSolveOptions['posePreview']
  blendPreview?: unknown
}

/** A planned regional blend (`app/runtime.ts` `planBlend`, `ctx.layers`). */
export interface BlendPlan {
  source: IdentityFile
  layers: IdentityFile[][]
  anchors: unknown[]
  prefix?: {key: string; file: IdentityFile}
  key?: string
  file?: IdentityFile
}

export interface RuntimeSlice {
  runtime: EngineRuntime
  library: PresetLibrary | null
  /** The root, with the open identity's `evaluate` when one is loaded (`adapt`). */
  body: EngineRoot
  /** The open identity file, if any. */
  file: IdentityFile | null | undefined
  /** The identity the last solve used. */
  activeFile: IdentityFile | null | undefined
  /** The identity is a fixed (non-parametric) mesh. */
  fixed: boolean
  layers: BlendPlan | null | undefined
  /** The last solved frame (`draw` sets it; `undefined` until the first solve of a session). */
  model: BodyFrame | undefined
  openIdentity(s: EditorState): Promise<void>
  fitIdentity(follow?: boolean, s?: EditorState, options?: FitIdentityOptions): BodyFrame
  planBlend(s?: EditorState): Promise<BlendPlan | null>
  prepareBlend(s?: EditorState): Promise<void>
  warmBlend(keys: string[]): Promise<void>
  /** The native solver's control limits at the current height (min and max only). */
  rangeTable(): RangeBounds[]
  presetChoices(): [key: string, label: string][]
  restoreAssets(): Promise<void>
}

// --- Stage: renderer, camera, capture ----------------------------------------------------------

export interface StageSlice {
  stage: Stage
  view: CameraTools
  crop: CropId
  side: Side
  eyeSelection?: Side
  readonly isolatedHands: boolean
  /** Moves the camera to a crop (`app/editor.ts` `focus`). */
  focus(id: CropId, animated?: boolean, eyeSide?: Side): void
  /** Solve → wardrobe → dynamics → stage (`app/editor.ts` `draw`). */
  draw(fit?: boolean, follow?: boolean, ranges?: boolean, bodyEditing?: boolean, blendPreview?: unknown): void
}

// --- Wardrobe and motion: what the engine modules call on `host/Wardrobe.ts` and `host/Motion.ts` ------

export interface ClothingWorkspace {
  /** The visible garments as the cloth fit reads them. */
  previewSnapshot(frame?: BodyFrame): ClothFitSnapshot[]
}

export interface MotionPlayback {
  readonly active: boolean
  stop(redraw?: boolean, cancel?: boolean): void
  /** Runs `fn` on the still pose and resumes playback after it. */
  still<T>(fn: () => T | Promise<T>): Promise<T>
  /** The finished dynamic take of the worn hairstyle, as a game hair clip. */
  gameHairClip?(): Promise<GameClipInput | null>
}

export interface DynamicsLab {
  /** Advances the soft tissue to `time`; `seek` restarts from rest. */
  update(source: BodyFrame, time?: number, seek?: boolean): BodyFrame
}

export interface EyePlayback {
  /** Runs `fn` with the eyes at rest. */
  still<T>(fn: () => T | Promise<T>): Promise<T>
}

export interface WardrobeSlice {
  clothing: ClothingWorkspace
}

export interface MotionSlice {
  motion: MotionPlayback
  dynamics: DynamicsLab
  eyes: EyePlayback
}

/** Everything the engine reads of `ctx`, minus the UI. */
export type EditorContext = DocumentSlice & RuntimeSlice & StageSlice & WardrobeSlice & MotionSlice
