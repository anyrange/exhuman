// The types of the engine page: the context object that the modules under `src/app` read, and the
// `EngineApi` that commands and RPC handlers call. `boot.ts` builds both.
import type {ClothFitSnapshot, InstalledEpicGroom} from '../types/hair.ts'
import type {DamageTarget} from '../types/garments.ts'
import type {ContactLayer} from '../types/wardrobe.ts'
import type {DynamicsHistory} from '../types/posing.ts'
import type {DocumentOrigin, EditOptions, ReplaceOptions} from '../types/context.ts'
import type {EngineRuntime, RangeBounds} from '../types/engine.ts'
import type {BodyFrame, EpicFrame} from '../types/frame.ts'
import type {LegSide, LiftSurface, RuntimeHost} from '../types/app.ts'
import type {CameraTools, CropId, FocusAngle, Side} from '../types/stage.ts'
import type {DynamicsProfile, EditorState} from '../types/state.ts'
import type * as Capture from './Capture.ts'
import type * as Exporter from './Exporter.ts'
import type * as Motion from './Motion.ts'
import type * as Wardrobe from './Wardrobe.ts'

export interface SetupOptions {
  fit?: boolean | undefined
  restore?: boolean | undefined
  id?: string | undefined
  origin?: DocumentOrigin | null | undefined
  keep?: boolean | undefined
  newProject?: boolean | undefined
  fresh?: boolean | undefined
}

export interface HeadlessDom {
  readonly host: HTMLElement
  readonly references: {readonly active: boolean}
  readonly busy: {textContent: string}
}

export interface HeadlessFiles {
  readonly activate: (next: {
    state: EditorState
    origin?: DocumentOrigin | null | undefined
    id?: string | undefined
    fresh?: boolean | undefined
  }) => Promise<boolean>
}

export interface HeadlessEyeFacade {
  readonly set: (value: string | null | undefined) => void
  readonly still: <T>(fn: () => T | Promise<T>) => Promise<T>
  readonly seed: (fn: () => number) => void
  readonly mode: Motion.EyeMode
}

export interface HeadlessClothingFacade {
  readonly attach: () => void
  readonly clear: () => void
  readonly sync: () => void
  readonly instances: () => Wardrobe.WardrobeRecord[]
  readonly previewSurface: (surface: LiftSurface, pose?: BodyFrame) => void
  readonly committed: <T>(fn: () => T, forceStill?: boolean) => T
  readonly animateGrip: () => void
  readonly hasDraft: (target?: DamageTarget) => boolean
  readonly confirmReplace: (target?: DamageTarget) => boolean
  readonly clearTests: (target?: DamageTarget) => () => void
  readonly damageStatus: (id?: string) => unknown
  readonly bakeDamage: () => void
  readonly restoreIntact: () => void
  readonly contactLayer: (id: string) => ContactLayer | undefined
  readonly previewSnapshot: (frame?: BodyFrame) => ClothFitSnapshot[]
  readonly baking: string | undefined
  readonly restStatus: (id: string) => Wardrobe.RestFitStatus | undefined
  readonly restError: (id: string) => string | undefined
  readonly clearRest: (id: string) => void
  readonly baked: (id: string) => boolean | undefined
  readonly diagnostics: (id: string) => Record<string, unknown> | null
  readonly elasticEdges: (id: string) => unknown
  readonly tearFields: (id: string) => unknown[]
  readonly contactAtHole: (id: string, tear: unknown, anchor: unknown) => number
  readonly contact: (id: string, side: string, point: unknown) => number
}

export interface HeadlessDynamicsFacade {
  readonly update: (source: BodyFrame, time?: number, seek?: boolean, checkpoint?: DynamicsHistory | null) => BodyFrame
  readonly enter: () => void
  readonly hide: () => void
  readonly clear: () => void
  readonly active: () => boolean
  readonly settings: () => DynamicsProfile
  readonly tools: () => Record<string, unknown>
  readonly committedTools: () => Record<string, unknown>
  readonly hasGarments: () => boolean
  readonly recovering: () => boolean
  readonly enabled: boolean
  readonly frame: BodyFrame | undefined
}

export interface HeadlessMotionFacade {
  readonly projectClip: (id: string | null | undefined) => void
  readonly redraw: () => void
  readonly play: () => void
  readonly step: (delta: number) => void
  readonly stop: (redraw?: boolean, cancel?: boolean) => void
  readonly cancelPreview: () => void
  readonly pause: () => void
  readonly still: <T>(fn: () => T | Promise<T>) => Promise<T>
  readonly start: (id?: string, dir?: number, seconds?: number | null) => Promise<void>
  readonly refresh: (fit?: boolean) => void
  readonly startRoutine: (at?: number) => void
  readonly hasClip: (id: string) => boolean
  readonly suspended: boolean
  readonly provisional: boolean
  readonly clothing: boolean
  readonly dynamic: boolean
  readonly baking: boolean
  readonly template: string
  readonly model: BodyFrame | undefined
  readonly active: boolean
  readonly playing: boolean
  readonly time: number
  readonly id: string
  readonly loading: boolean
}

export interface HeadlessFootLiftFacade {
  readonly active: boolean
  readonly side: LegSide | null
  readonly toggle: (side: LegSide) => void
  readonly cancel: (redraw?: boolean) => void
  readonly update: (frame: EpicFrame, drag?: boolean) => void
  readonly closeUp: (angle: FocusAngle, side: LegSide) => void
  readonly refresh: () => void
}

export interface HeadlessContext extends Omit<RuntimeHost, 'eyes'> {
  dom: HeadlessDom
  inspector: {select: () => void; refresh: () => void}
  files: HeadlessFiles
  tab: string
  sub: string
  tabs: Record<string, string>
  crop: CropId
  side: Side
  eyeSelection: Side
  readonly isolatedHands: boolean
  comparing: boolean
  compareKey: string | null
  poseMirror: boolean
  readonly bounds: RangeBounds[]
  view: CameraTools
  eyes: HeadlessEyeFacade
  clothing: HeadlessClothingFacade
  dynamics: HeadlessDynamicsFacade
  motion: HeadlessMotionFacade
  footLift: HeadlessFootLiftFacade
  suspendDental?: boolean
  drawnDentalPose?: string
  watch: () => void
  refresh: () => void
  repaint: () => void
  updateView: () => void
  panel: () => void
  drawer: () => void
  focus: (id: CropId, animated?: boolean, eyeSide?: Side) => void
  draw: (fit?: boolean, follow?: boolean, ranges?: boolean) => void
  setup: (state: EditorState, options?: SetupOptions) => Promise<void>
}

/** What the commands (`src/commands`) and the RPC handlers (`transport.ts`) call. */
export interface EngineApi {
  readonly version: 1
  readonly ctx: HeadlessContext
  /** What the last edit, task or project load told the user. */
  readonly lastNotices: readonly string[]
  loadEngine(key: string): Promise<EngineRuntime>
  installedGrooms(): Promise<ReadonlyArray<InstalledEpicGroom>>
  /** Resolves when the next edit may run. */
  idle(timeout?: number): Promise<void>
  /** Resolves when the picture is final. */
  /** Fit the clothes and hair that live edits (`EditOptions.live`) left out. */
  finishLive(): Promise<void>
  settled(timeout?: number): Promise<void>
  /** Runs one operation and fails with the first error the engine reports. */
  guard<T>(fn: () => T | Promise<T>): Promise<T>
  edit(write: (state: EditorState) => void, options?: EditOptions): Promise<void>
  replace(state: EditorState, options?: ReplaceOptions): Promise<boolean | undefined>
  restore(state: EditorState): Promise<void>
  reset(preset: string): Promise<void>
  snapshot(): EditorState
  render(options?: Capture.StillOptions): Promise<Capture.CapturedStill>
  sheet(tiles: ReadonlyArray<Capture.SheetTile>, options: Capture.SheetOptions): Promise<Capture.CapturedSheet>
  compare(
    reference: Uint8Array,
    render: Uint8Array,
    options: Capture.CompareOptions,
  ): Promise<Capture.CapturedComparison>
  difference(
    before: Uint8Array,
    after: Uint8Array,
    options: Capture.DifferenceOptions,
  ): Promise<Capture.CapturedDifference>
  exportFile(format: string, options?: Exporter.ExportOptions): Promise<Exporter.ExportedFile>
  exportGame(options: Exporter.GameOptions): Promise<Exporter.ExportedGame>
  saveProject(): Promise<Exporter.ProjectFile>
  openProject(bytes: Uint8Array): Promise<void>
}
