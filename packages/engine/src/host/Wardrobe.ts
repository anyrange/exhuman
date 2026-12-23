import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Latch from 'effect/Latch'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as SubscriptionRef from 'effect/SubscriptionRef'
import type {Group, Mesh, Vector3} from 'three'
import type {ClothFitSnapshot, OutfitContext, OutfitFrame, OutfitRecord, SurfaceLayer} from '../types/hair.ts'
import type {DamageHooks, DamageHost, DamageTarget, ProgramStage} from '../types/garments.ts'
import type {BakeSnapshot, ContactLayer, FitRecord, LayerMesh, LibraryModel, PoseSnapshot} from '../types/wardrobe.ts'
import type {EditOptions} from '../types/context.ts'
import type {EngineRoot, EpicEngine} from '../types/engine.ts'
import type {BodyFrame, EpicFrame, MotionPreviewOverlay} from '../types/frame.ts'
import type {DrawnHead} from '../clothing/hair-clip.ts'
import type {LiftSurface} from '../types/app.ts'
import type {createTailored} from '../clothing/tailored.ts'
import type {PresentedLook, Stage as RawStage} from '../types/stage.ts'
import type {EditorState, GarmentItem, Wardrobe as WardrobeState} from '../types/state.ts'
import {drawnHead} from './drawn-head.ts'
import * as Document from './Document.ts'
import * as EngineClock from './EngineClock.ts'
import * as IdGenerator from './IdGenerator.ts'
import * as Stage from './Stage.ts'

const MAX_GARMENT_FILE_BYTES = 32e6
const COLD_HIDDEN_BUDGET_BYTES = 24 * 1024 * 1024

export type WardrobeErrorReason =
  | 'unknownGarment'
  | 'unknownLook'
  | 'unknownRegion'
  | 'unknownFabric'
  | 'invalidInput'
  | 'importFailed'
  | 'settlingUnavailable'
  | 'bakeFailed'
  | 'prepareFailed'

export class WardrobeError extends Schema.TaggedError<WardrobeError>()('WardrobeError', {
  reason: Schema.Literals([
    'unknownGarment',
    'unknownLook',
    'unknownRegion',
    'unknownFabric',
    'invalidInput',
    'importFailed',
    'settlingUnavailable',
    'bakeFailed',
    'prepareFailed',
  ]),
  garment: Schema.optional(Schema.String),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'unknownGarment':
        return this.garment ? `Unknown garment "${this.garment}".` : 'Unknown garment.'
      case 'unknownLook':
        return this.garment ? `Unknown look "${this.garment}".` : 'Unknown look.'
      case 'unknownRegion':
        return this.garment ? `Unknown region on garment "${this.garment}".` : 'Unknown garment region.'
      case 'unknownFabric':
        return 'Unknown garment fabric.'
      case 'invalidInput':
        return 'Invalid wardrobe operation input.'
      case 'importFailed':
        return 'Failed to import garment file.'
      case 'settlingUnavailable':
        return 'Automatic cloth settling is unavailable; using the authored fit.'
      case 'bakeFailed':
        return this.garment ? `Failed to bake cloth drape for "${this.garment}".` : 'Failed to bake cloth drape.'
      case 'prepareFailed':
        return 'Failed to prepare garment library.'
    }
  }
}

export type WardrobeFailure = WardrobeError | Document.EditRejected | Document.RigLocked

export type RestFitStatus = 'Pinned' | 'Settled' | 'Settling unavailable' | 'Waiting' | 'Settling…'

export interface WardrobeStatus {
  readonly attached: boolean
  readonly activeCount: number
  readonly bakingId: string | null
  readonly preparing: boolean
}

export interface WardrobePlaybackState {
  readonly active: boolean
  readonly dynamic: boolean
  readonly clothing: boolean
  readonly baking: boolean
  readonly time: number
}

const idlePlaybackState: WardrobePlaybackState = {
  active: false,
  dynamic: false,
  clothing: false,
  baking: false,
  time: 0,
}

export interface WardrobeSessionHooks {
  readonly applyEdit: (
    write: (state: EditorState) => void,
    options?: EditOptions,
  ) => Effect.Effect<void, Document.EditRejected | Document.RigLocked>
  readonly applyEditSync?: (
    write: (state: EditorState) => void,
    phase?: 'commit' | 'drag' | 'end',
    options?: EditOptions,
  ) => void
  readonly isDynamicsRecovering?: () => boolean
  readonly updateDynamics?: (frame: BodyFrame) => BodyFrame
  readonly notify?: (label: string, error?: boolean) => void
  readonly onError?: (error: unknown) => void
}

export interface GarmentLayerRest {
  readonly needed: boolean
  readonly preview?: FitRecord | null | undefined
  readonly failure?: unknown
  apply: (record: FitRecord) => void
  skip: (error?: unknown) => void
  snapshot: () => {key: string | undefined; pose: Float32Array | number[] | undefined; preview?: FitRecord | null}
}

export type GarmentCover = Parameters<ReturnType<typeof createTailored>['tuck']>[0][number]

export interface GarmentLayerInstance extends ContactLayer {
  readonly group: Group
  readonly cloth?: unknown
  readonly rest?: GarmentLayerRest | null | undefined
  readonly active?: boolean | undefined
  readonly pulling?: unknown
  readonly pinCount?: number | undefined
  readonly baked?: boolean | undefined
  readonly suspended?: boolean | undefined
  readonly inactiveMarks?: unknown[] | undefined
  readonly shell?: {geometry: unknown} | undefined
  readonly strain?: ArrayLike<number> | undefined
  readonly damage?: ArrayLike<number> | undefined
  update: (
    frame: BodyFrame,
    item: GarmentItem,
    dt: number,
    overlay: string,
    layers: unknown[],
    highlightRegion: string | null,
    bands: unknown,
  ) => void
  dispose: () => void
  reset?: () => void
  stopInteraction?: () => void
  pinIndices?: () => ArrayLike<number>
  bakeInput?: () => BakeSnapshot & {input: unknown; base?: unknown}
  /** Null forgets the preview, so that the next update fits exactly. */
  previewSurface?: (surface: LiftSurface | null) => void
  useTest?: (test: unknown) => void
  /** Rigid head pieces: seats them once the head and its hair are drawn. */
  place?: (head: DrawnHead) => void
  contactCurrent?: (item: GarmentItem) => boolean
  diagnostics?: () => Record<string, unknown>
  /** What this garment hides of the ones beneath it, and drawing its own hidden part in. */
  readonly cover?: GarmentCover | null | undefined
  tuck?: (over: GarmentCover[]) => void
}

export interface WardrobeRecord {
  item: GarmentItem
  instance: GarmentLayerInstance
  seen?: number | undefined
  loadShift?: Vector3 | null | undefined
}

export interface WardrobeListItem {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly preset: string | null
  readonly visible: boolean
  readonly color: string | null
  readonly fabric: string | null
  readonly regions: string[]
  readonly fit: RestFitStatus | null
  readonly detail?: Record<string, {readonly fabric: string; readonly fit: unknown; readonly material: unknown}>
}

export interface WardrobeListing {
  readonly shown: boolean
  readonly items: ReadonlyArray<WardrobeListItem>
}

export interface AddedGarment {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly color: string | null
  readonly hidden: ReadonlyArray<string>
}

export interface AppliedLook {
  readonly look: string
  readonly items: ReadonlyArray<string>
}

export interface RemovedGarments {
  readonly removed: ReadonlyArray<string>
  readonly remaining: number
}

export interface DyedGarment {
  readonly id: string
  readonly region: string
  readonly color: string
}

export type WardrobeFitGroup = 'fit' | 'material' | 'physical' | 'contact'

export interface WardrobeFitOptions {
  readonly region?: string | undefined
  readonly group?: WardrobeFitGroup | undefined
  readonly values?: Readonly<Record<string, number | string | boolean>> | undefined
  readonly fabric?: string | undefined
}

export interface FittedGarment {
  readonly id: string
  readonly region: string
  readonly fabric: string
  readonly values: Readonly<Record<string, unknown>>
}

export interface WardrobeVisibilityResult {
  readonly shown: boolean
  readonly items: ReadonlyArray<{readonly id: string; readonly name: string; readonly visible: boolean}>
}

export interface GarmentImportInput {
  readonly name: string
  readonly bytes: Uint8Array | ArrayBuffer
  readonly append?: boolean | undefined
}

export interface ImportedGarment {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly appended: boolean
  readonly omittedJoins: number
}

export interface WardrobePresetEntry {
  readonly id: string
  readonly type: string
  readonly name: string
  readonly accessory?: unknown
}

export interface WardrobeLookEntry {
  readonly name: string
  readonly ref?: string | number | undefined
  readonly ids: string[]
}

export interface WardrobeLibraryCache {
  readonly prepare: (
    body: unknown,
    model: LibraryModel,
    items: GarmentItem[],
    frame?: Pick<LibraryModel, 'positions'>,
  ) => Promise<void>
  readonly read: (body: object, model: LibraryModel, frame: PoseSnapshot, item: GarmentItem) => unknown
  readonly clear: () => void
}

export interface WardrobePrograms {
  readonly warm: (items: GarmentItem[]) => Promise<boolean>
  readonly warmStockings: (items: GarmentItem[]) => Promise<boolean>
  readonly dispose: () => void
}

export interface WardrobeDamageTests {
  readonly session: (item: GarmentItem) => unknown
  readonly hasDraft: (target?: DamageTarget) => boolean
  readonly confirmReplace: (target?: DamageTarget) => boolean
  readonly clearTests: (target?: DamageTarget) => () => void
  readonly damageStatus: (id?: string) => unknown
  readonly bakeDamage: () => void
  readonly restoreIntact: () => void
}

export interface WardrobeHairFit {
  readonly remember: (frame: OutfitFrame) => void
  readonly read: (frame: OutfitFrame) => SurfaceLayer[]
  readonly snapshots: (frame?: OutfitFrame) => ClothFitSnapshot[]
  readonly clear: () => void
}

export interface WardrobeBackend {
  readonly clothVersions: Readonly<Record<string, string>> | undefined
  readonly templates: Readonly<Record<string, {readonly stretchFit?: boolean | undefined} | undefined>>
  readonly garmentPresets: ReadonlyArray<WardrobePresetEntry>
  readonly nightLooks: ReadonlyArray<WardrobeLookEntry>
  readonly fabrics: Readonly<Record<string, unknown>>
  readonly damageRegions: (item: GarmentItem | undefined) => readonly string[]
  readonly surfaceFamily: (item: GarmentItem | undefined) => string | undefined
  readonly isPullover: (type: string) => boolean
  readonly hides?: (outer: string, inner: string) => boolean
  /** A shirt that goes into the trousers or skirt, which are listed below it. */
  readonly tucksInto?: (outer: GarmentItem, inner: GarmentItem) => boolean
  readonly hasClothing: (state: EditorState) => boolean
  readonly fittedBandKeys: (wardrobe: WardrobeState | undefined) => unknown
  readonly underLayer: (look: PresentedLook, items: GarmentItem[]) => PresentedLook
  readonly createLayer: (
    body: EngineRoot,
    item: GarmentItem,
    frame: BodyFrame,
    layer: number,
    identity: () => BodyFrame | undefined,
    refresh: (geometryChanged?: boolean) => void,
    prepared: WardrobeLibraryCache['read'],
  ) => GarmentLayerInstance
  readonly createLayerLight: () => (
    parts: {type: string; mesh?: LayerMesh | null; shift?: Vector3}[],
    preview?: {layerShadow?: Uint8Array | null; layerKey?: string} | null,
  ) => void
  readonly garmentPreview: (
    body: EngineRoot,
    model: BodyFrame,
    base: Float32Array,
    loose: Group[],
    shells: Map<unknown, unknown> | null,
  ) => (surface?: LiftSurface, pose?: BodyFrame) => void
  readonly addGarment: (wardrobe: WardrobeState, type: string, options?: Record<string, unknown>) => GarmentItem
  readonly createWardrobe: () => WardrobeState
  readonly editRegion: (item: GarmentItem, region: string, group: string, key: string, value: unknown) => void
  readonly removeGarment: (wardrobe: WardrobeState, id: string) => void
  readonly setFabric: (item: GarmentItem, region: string, fabric: string) => void
  readonly selectedGarment: (wardrobe: WardrobeState | undefined) => GarmentItem | undefined
  readonly normalizeWardrobe: (raw: unknown) => WardrobeState | null | undefined
  readonly packWardrobe: (wardrobe: WardrobeState) => WardrobeState
  readonly addAccessory: (state: EditorState, preset: WardrobePresetEntry) => GarmentItem
  readonly addGarmentPreset: (state: EditorState, kind: string) => GarmentItem
  readonly makeLook: (look: WardrobeLookEntry, body?: EngineRoot) => WardrobeState
  readonly wearOutfit: (state: EditorState, packed: unknown) => void
  readonly createHairFit: (ctx: OutfitContext, records: Map<string, OutfitRecord>) => WardrobeHairFit
  readonly createDamageTests: (ctx: DamageHost, hooks: DamageHooks) => WardrobeDamageTests
  readonly createLibraryCache: () => WardrobeLibraryCache
  readonly createGarmentPrograms: (stage: ProgramStage) => WardrobePrograms
  readonly committedBody: (root: EngineRoot, state: EditorState, model: BodyFrame) => BodyFrame
  readonly contactFrameForPrepare: (
    root: EngineRoot,
    state: EditorState,
    model: BodyFrame,
    items: GarmentItem[],
  ) => BodyFrame
  readonly solveDrape: (
    input: unknown,
    signal: AbortSignal,
    progress?: (value: number) => void,
    rebuild?: boolean,
  ) => Promise<{positions: ArrayLike<number>; stats: Record<string, unknown>}>
  readonly settlePattern: (
    input: unknown,
    signal: AbortSignal,
    base: unknown,
    progress?: (value: number) => void,
    rebuild?: boolean,
  ) => Promise<{positions: ArrayLike<number>; stats: Record<string, unknown>}>
  readonly packDrape: (snapshot: unknown, positions: ArrayLike<number>) => FitRecord
  readonly readZmod?: (bytes: ArrayBuffer, onStats?: (stats: {omittedJoins: number}) => void) => GarmentItem
  readonly appendZmodBlock?: (target: GarmentItem, imported: GarmentItem) => void
}

export class Wardrobe extends Context.Service<
  Wardrobe,
  {
    readonly attach: (root: EngineRoot) => Effect.Effect<void, WardrobeError>
    readonly clear: Effect.Effect<void>
    readonly sync: (state: EditorState, frame: BodyFrame) => Effect.Effect<void, WardrobeError>
    readonly idle: Effect.Effect<void>
    readonly isIdleSync: () => boolean
    readonly status: Effect.Effect<WardrobeStatus>
    readonly statusChanges: Stream.Stream<WardrobeStatus>
    readonly list: (options?: {readonly regions?: boolean | undefined}) => Effect.Effect<WardrobeListing>
    readonly addGarment: (
      garment: string,
      options?: {readonly color?: string | undefined},
    ) => Effect.Effect<AddedGarment, WardrobeFailure>
    readonly applyLook: (look: string) => Effect.Effect<AppliedLook, WardrobeFailure>
    readonly removeGarment: (garment: string) => Effect.Effect<RemovedGarments, WardrobeFailure>
    readonly dye: (garment: string, color: string, region?: string) => Effect.Effect<DyedGarment, WardrobeFailure>
    readonly fit: (garment: string, options?: WardrobeFitOptions) => Effect.Effect<FittedGarment, WardrobeFailure>
    readonly setVisible: (garment: string, visible: boolean) => Effect.Effect<WardrobeVisibilityResult, WardrobeFailure>
    readonly importGarment: (input: GarmentImportInput) => Effect.Effect<ImportedGarment, WardrobeFailure>
    readonly prepareLibrary: (
      items: ReadonlyArray<GarmentItem>,
      options?: {readonly frame?: BodyFrame | undefined},
    ) => Effect.Effect<void, WardrobeError>
    readonly fitStatus: (id: string) => Effect.Effect<Option.Option<RestFitStatus>>
    readonly bakeDrape: (id?: string) => Effect.Effect<void, WardrobeFailure>
    readonly cancelBake: Effect.Effect<void>
    // Damage tests & publication helpers
    readonly hasDraft: (target?: DamageTarget) => boolean
    readonly confirmReplace: (target?: DamageTarget) => boolean
    readonly clearTests: (target?: DamageTarget) => () => void
    readonly damageStatusSync: (id?: string) => unknown
    readonly bakeDamageSync: () => void
    readonly restoreIntactSync: () => void
    // Synchronous hot-path and runtime bridge methods (zero Effect allocation per frame)
    readonly bindBodySync: (root: EngineRoot | undefined) => void
    readonly setModelSync: (frame: BodyFrame | undefined) => void
    readonly bindSession: (hooks: WardrobeSessionHooks) => void
    readonly setPlaybackReader: (reader: () => WardrobePlaybackState) => void
    readonly attachSync: (root?: EngineRoot) => void
    readonly clearSync: () => void
    readonly syncUi: () => void
    readonly restStatusSync: (id: string) => RestFitStatus | undefined
    readonly restErrorSync: (id: string) => string | undefined
    readonly clearRestSync: (id: string) => void
    readonly isBakingSync: () => string | undefined
    readonly bakedSync: (id: string) => boolean | undefined
    readonly contactLayerSync: (id: string) => ContactLayer | undefined
    readonly previewSnapshotSync: (frame?: BodyFrame) => ClothFitSnapshot[]
    readonly previewSurface: (surface: LiftSurface, pose?: BodyFrame) => void
    /** Whether the clothes can be carried along with the body for now: no test, bake, pin or preview is using them. */
    readonly canPreviewSync: () => boolean
    /** Forget the carried surfaces. The next `Stage.present` fits every garment exactly. */
    readonly endPreviewSync: () => void
    readonly animateGrip: () => void
    readonly committed: <T>(fn: () => T, forceStill?: boolean) => T
    readonly instancesSync: () => WardrobeRecord[]
    readonly diagnosticsSync: (id: string) => Record<string, unknown> | null
    readonly elasticEdgesSync: (id: string) => unknown
    readonly tearFieldsSync: (id: string) => unknown[]
    readonly contactAtHoleSync: (id: string, tear: unknown, anchor: unknown) => number
    readonly contactSync: (id: string, side: string, point: unknown) => number
  }
>()('exh/engine/Wardrobe') {}

function loose(text: string): string {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function peak(values: ArrayLike<number> | undefined): number {
  let max = 0
  if (values) {
    for (let i = 0; i < values.length; i++) {
      const value = values[i]
      if (value !== undefined && value > max) max = value
    }
  }
  return max
}

export function isAutoSettlingAvailable(
  item: Pick<GarmentItem, 'pattern'>,
  clothVersions: Readonly<Record<string, string>> | undefined,
): boolean {
  const route = item.pattern ? '/api/clothing/nedo/garment' : '/api/clothing/bake'
  const version = clothVersions?.[route]
  return version !== undefined && version !== 'unavailable'
}

function findWornItem(items: ReadonlyArray<GarmentItem>, ref: string): GarmentItem | undefined {
  const normalized = loose(ref)
  return (
    items.find(item => item.id === ref) ??
    items.find(
      item =>
        loose(item.preset ?? '') === normalized ||
        loose(item.name ?? '') === normalized ||
        loose(item.type) === normalized,
    )
  )
}

function toArrayBuffer(bytes: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) return bytes
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return copy
}

async function loadClothVersions(): Promise<Readonly<Record<string, string>>> {
  try {
    const versions = await import('virtual:dynamic-version')
    return (
      versions.clothVersions ?? {
        '/api/clothing/bake': 'unavailable',
        '/api/clothing/nedo/garment': 'unavailable',
      }
    )
  } catch {
    return {
      '/api/clothing/bake': 'unavailable',
      '/api/clothing/nedo/garment': 'unavailable',
    }
  }
}

async function loadDefaultBackend(): Promise<WardrobeBackend> {
  const [
    clothVersions,
    definitionsMod,
    visibilityMod,
    contactMod,
    layerLightMod,
    layersMod,
    tailoredMod,
    wardrobeMod,
    atelierMod,
    outfitsMod,
    nightMod,
    outfitHairMod,
    garmentTestsMod,
    libraryCacheMod,
    programsMod,
    dynamicsMod,
    drapeMod,
    nedoMod,
    tuckMod,
  ] = await Promise.all([
    loadClothVersions(),
    import('../clothing/definitions.ts'),
    import('../clothing/visibility.ts'),
    import('../clothing/contact.ts'),
    import('../clothing/layer-light.ts'),
    import('../clothing/layers.ts'),
    import('../clothing/tailored.ts'),
    import('../clothing/wardrobe.ts'),
    import('../clothing/atelier.ts'),
    import('../clothing/outfits.ts'),
    import('../content/night.ts'),
    import('../hair-studio/outfit.ts'),
    import('../clothing/garment-tests.ts'),
    import('../clothing/library-cache.ts'),
    import('../clothing/garment-programs.ts'),
    import('../dynamics/engine.ts'),
    import('../clothing/drape.ts'),
    import('../clothing/nedo.ts'),
    import('../clothing/tuck.ts'),
  ])

  return {
    clothVersions,
    templates: definitionsMod.templates as Readonly<Record<string, {readonly stretchFit?: boolean | undefined}>>,
    garmentPresets: atelierMod.garmentPresets as ReadonlyArray<WardrobePresetEntry>,
    nightLooks: nightMod.nightLooks as ReadonlyArray<WardrobeLookEntry>,
    fabrics: wardrobeMod.fabrics,
    damageRegions: item => (item ? definitionsMod.damageRegions(item) : []),
    surfaceFamily: item => (item ? definitionsMod.surfaceFamily(item) : undefined),
    isPullover: type => definitionsMod.isPullover(type),
    hides: tuckMod.hides,
    tucksInto: tuckMod.tucksInto,
    hasClothing: state => visibilityMod.hasClothing(state),
    fittedBandKeys: wardrobe => contactMod.fittedBandKeys(wardrobe),
    underLayer: (look, items) => layersMod.underLayer(look, items) as PresentedLook,
    createLayer: (body, item, frame, layer, identity, refresh, prepared) =>
      layersMod.createLayer(
        body as Parameters<typeof layersMod.createLayer>[0],
        item,
        frame as Parameters<typeof layersMod.createLayer>[2],
        layer,
        identity as Parameters<typeof layersMod.createLayer>[4],
        refresh as Parameters<typeof layersMod.createLayer>[5],
        prepared as unknown as Parameters<typeof layersMod.createLayer>[6],
      ) as unknown as GarmentLayerInstance,
    createLayerLight: () => layerLightMod.createLayerLight(),
    garmentPreview: (body, model, base, looseGroups, shells) =>
      tailoredMod.garmentPreview(
        body as Parameters<typeof tailoredMod.garmentPreview>[0],
        model as Parameters<typeof tailoredMod.garmentPreview>[1],
        base,
        looseGroups,
        shells as Parameters<typeof tailoredMod.garmentPreview>[4],
      ) as (surface?: LiftSurface, pose?: BodyFrame) => void,
    addGarment: (wardrobe, type, options) => wardrobeMod.addGarment(wardrobe, type, options),
    createWardrobe: () => wardrobeMod.createWardrobe(),
    editRegion: (item, region, group, key, value) => {
      wardrobeMod.editRegion(
        item,
        region,
        group as Parameters<typeof wardrobeMod.editRegion>[2],
        key,
        value as Parameters<typeof wardrobeMod.editRegion>[4],
      )
    },
    removeGarment: (wardrobe, id) => {
      wardrobeMod.removeGarment(wardrobe, id)
    },
    setFabric: (item, region, fabric) => {
      wardrobeMod.setFabric(item, region, fabric)
    },
    selectedGarment: wardrobe => wardrobeMod.selectedGarment(wardrobe) ?? undefined,
    normalizeWardrobe: raw => wardrobeMod.normalizeWardrobe(raw),
    packWardrobe: wardrobe => wardrobeMod.packWardrobe(wardrobe) as WardrobeState,
    addAccessory: (state, preset) => atelierMod.addAccessory(state, preset),
    addGarmentPreset: (state, kind) => atelierMod.addGarmentPreset(state, kind),
    makeLook: (look, body) => atelierMod.makeLook(look, body),
    wearOutfit: (state, packed) => {
      outfitsMod.wearOutfit(state, packed)
    },
    createHairFit: (ctx, records) => outfitHairMod.fittedOutfit(ctx, records),
    createDamageTests: (ctx, hooks) => garmentTestsMod.garmentTests(ctx, hooks),
    createLibraryCache: () => {
      const capacity = Math.max(
        1,
        Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) - 1),
      )
      const cache = libraryCacheMod.libraryCache(undefined, capacity)
      return {
        prepare: (body, model, items, frame) =>
          cache.prepare(body as Parameters<typeof cache.prepare>[0], model, items, frame),
        read: (body, model, frame, item) => cache.read(body, model, frame, item),
        clear: () => {
          cache.clear()
        },
      }
    },
    createGarmentPrograms: stage => programsMod.createGarmentPrograms(stage),
    committedBody: (root, state, model) => {
      const epic = model as EpicFrame & {baked?: boolean}
      if (state.engine !== 'epic' || state.look.clothing === false || epic.baked || !state.wardrobe?.items?.length) {
        return model
      }
      const contacts = contactMod.prepareContacts(state.wardrobe, undefined, epic)
      if (!contacts.garments.length && !contacts.patches.length) return model
      return dynamicsMod.createDynamics(root as EpicEngine, epic).garments(epic, state.dynamics, contacts) as BodyFrame
    },
    contactFrameForPrepare: (root, state, model, items) => {
      const epic = model as EpicFrame
      if (!contactMod.hasContacts({items})) return model
      return dynamicsMod
        .createDynamics(root as EpicEngine, epic)
        .garments(epic, state.dynamics, contactMod.prepareContacts({items}, undefined, epic)) as BodyFrame
    },
    solveDrape: (input, signal, progress, rebuild) =>
      drapeMod.solveDrape(
        input as Parameters<typeof drapeMod.solveDrape>[0],
        signal,
        progress,
        rebuild,
      ) as unknown as Promise<{positions: ArrayLike<number>; stats: Record<string, unknown>}>,
    settlePattern: (input, signal, base, progress, rebuild) =>
      nedoMod.settlePattern(
        input as Parameters<typeof nedoMod.settlePattern>[0],
        signal,
        base as Parameters<typeof nedoMod.settlePattern>[2],
        progress,
        rebuild,
      ) as unknown as Promise<{positions: ArrayLike<number>; stats: Record<string, unknown>}>,
    packDrape: (snapshot, positions) =>
      drapeMod.packDrape(
        snapshot as Parameters<typeof drapeMod.packDrape>[0],
        positions as Parameters<typeof drapeMod.packDrape>[1],
      ) as FitRecord,
  }
}

const make = (providedBackend?: WardrobeBackend) =>
  Effect.gen(function* () {
    const doc = yield* Document.Document
    const stage = yield* Stage.Stage
    const clock = yield* EngineClock.EngineClock
    const ids = yield* IdGenerator.IdGenerator

    let backend: WardrobeBackend | undefined = providedBackend
    let currentRoot: EngineRoot | undefined
    let currentModel: BodyFrame | undefined
    let attachedStage: RawStage | undefined
    let sessionHooks: WardrobeSessionHooks | undefined
    let readPlayback: () => WardrobePlaybackState = () => idlePlaybackState

    const records = new Map<string, WardrobeRecord>()
    const animatedMeshes = new Map<string, Mesh>()
    let publication: Map<string, WardrobeRecord> | null = null
    let previewGroup: Group | null = null
    let garmentDrag: ((surface?: LiftSurface, pose?: BodyFrame) => void) | null = null
    let motionTime: number | null = null
    let gripTime = 0
    let activeBake: {readonly id: string; readonly controller: AbortController} | null = null
    let preparingDepth = 0

    let layerLight: ReturnType<WardrobeBackend['createLayerLight']> | undefined
    let hairFit: WardrobeHairFit | undefined
    let damageTests: WardrobeDamageTests | undefined
    let libraryFits: WardrobeLibraryCache | undefined
    let garmentPrograms: WardrobePrograms | undefined
    let programStage: RawStage | undefined

    const idleLatch = yield* Latch.make(true)
    const statusRef = yield* SubscriptionRef.make<WardrobeStatus>({
      attached: false,
      activeCount: 0,
      bakingId: null,
      preparing: false,
    })

    const updateIdleLatch = (): void => {
      if (activeBake !== null || preparingDepth > 0) idleLatch.closeUnsafe()
      else idleLatch.openUnsafe()
    }

    const currentStatus = (): WardrobeStatus => ({
      attached: attachedStage !== undefined,
      activeCount: records.size,
      bakingId: activeBake?.id ?? null,
      preparing: preparingDepth > 0,
    })

    const publishStatusSync = (): void => {
      Effect.runSync(SubscriptionRef.set(statusRef, currentStatus()))
    }

    const syncStatus = Effect.suspend(() => SubscriptionRef.set(statusRef, currentStatus()))

    const ensureBackend = Effect.fn('Wardrobe.ensureBackend')(function* () {
      if (backend) return backend
      const loaded = yield* Effect.tryPromise({
        try: loadDefaultBackend,
        catch: cause => new WardrobeError({reason: 'prepareFailed', cause}),
      })
      backend = loaded
      return loaded
    })

    const getState = (): EditorState | undefined => doc.stateSync()

    const isShown = (): boolean => {
      const state = getState()
      return Boolean(state && state.look.clothing !== false && state.engine === 'epic')
    }

    const instancesSync = (): WardrobeRecord[] =>
      Array.from(records.values()).filter(record => record.instance.group.visible && record.item.visible !== false)

    const movingTest = (): boolean => Boolean(readPlayback().clothing && previewGroup && !publication)

    const motionActive = (): boolean => {
      const pb = readPlayback()
      return Boolean(pb.active || pb.dynamic || pb.baking)
    }

    const ensureSupportObjects = (resolved: WardrobeBackend): void => {
      layerLight ??= resolved.createLayerLight()
      libraryFits ??= resolved.createLibraryCache()
      if (!hairFit) {
        const outfitCtx: OutfitContext = {
          get s() {
            return doc.stateSync()!
          },
          saved: [],
          get saveId() {
            return doc.originSync()?.id
          },
          runtime: {
            get root() {
              return currentRoot!
            },
          },
          motion: {
            get active() {
              return readPlayback().active
            },
            get dynamic() {
              return readPlayback().dynamic
            },
          },
        }
        hairFit = resolved.createHairFit(outfitCtx, records as unknown as Map<string, OutfitRecord>)
      }
      if (!damageTests) {
        const damageHost: DamageHost = {
          get s() {
            return doc.stateSync()!
          },
          get pending() {
            return doc.pendingSync()
          },
          motion: {
            get clothing() {
              return readPlayback().clothing
            },
          },
          notify: (label, error) => {
            sessionHooks?.notify?.(label, error)
          },
          error: error => {
            sessionHooks?.onError?.(error)
          },
          edit: (write, phase, options) => {
            if (sessionHooks?.applyEditSync) {
              sessionHooks.applyEditSync(write, phase, options)
              return
            }
            void Effect.runSyncExit(doc.edit(write, {phase: phase ?? 'commit', ...options}))
          },
        }
        damageTests = resolved.createDamageTests(damageHost, {
          records: records as unknown as DamageHooks['records'],
          selected: () => {
            const state = doc.stateSync()
            return state ? resolved.selectedGarment(state.wardrobe) : undefined
          },
          canInteract: () => false,
          dragging: () => false,
          redraw: () => {
            const state = doc.stateSync()
            if (!attachedStage || !currentModel || !state) return
            const shown = sessionHooks?.updateDynamics ? sessionHooks.updateDynamics(currentModel) : currentModel
            attachedStage.update(shown, state.look)
          },
        })
      }
    }

    const shadeOutfit = (preview?: MotionPreviewOverlay | null): void => {
      if (!layerLight) return
      const parts: {type: string; mesh?: LayerMesh | null; shift?: Vector3}[] = instancesSync().map(
        ({instance: {group}, item}) => ({
          type: item.type,
          mesh: (group.children[0] as LayerMesh | undefined) ?? null,
          shift: group.position,
        }),
      )
      if (preview) {
        const previewGarments = preview.items as GarmentItem[]
        for (const child of preview.group.children) {
          if (!child.visible) continue
          const mesh = child as unknown as LayerMesh & {userData: {previewGarmentId?: string}}
          const item = previewGarments.find(candidate => candidate.id === mesh.userData.previewGarmentId)
          if (item) parts.push({type: item.type, mesh, shift: mesh.position})
        }
      }
      layerLight(parts, preview as {layerShadow?: Uint8Array | null; layerKey?: string} | null | undefined)
    }

    const detachPreview = (): void => {
      for (const mesh of animatedMeshes.values()) mesh.visible = true
      animatedMeshes.clear()
      gripTime = 0
      previewGroup?.removeFromParent()
      previewGroup = null
    }

    /** Keep what an outer garment covers beneath it: no shirt through a jacket, no waistband through a jumper. */
    const tuckWorn = (resolved: WardrobeBackend, items: ReadonlyArray<GarmentItem>): void => {
      const worn = items.filter(item => item.visible !== false)
      for (const [i, inner] of worn.entries()) {
        const tuck = records.get(inner.id)?.instance.tuck
        if (!tuck) continue
        const over = worn.filter((outer, j) =>
          j < i
            ? resolved.hides?.(outer.type, inner.type) && !resolved.tucksInto?.(inner, outer)
            : resolved.tucksInto?.(outer, inner),
        )
        tuck(
          over.flatMap(outer => {
            const cover = records.get(outer.id)?.instance.cover
            return cover ? {...cover, around: !!resolved.tucksInto?.(outer, inner)} : []
          }),
        )
      }
    }

    const trimHidden = (resolved: WardrobeBackend, items: ReadonlyArray<GarmentItem>): void => {
      const state = getState()
      const selectedId = state ? resolved.selectedGarment(state.wardrobe)?.id : undefined
      let remaining = COLD_HIDDEN_BUDGET_BYTES
      const cold: WardrobeRecord[] = []
      for (const item of items) {
        const record = records.get(item.id)
        if (!record) continue
        if (item.visible !== false) {
          record.seen = clock.now()
          continue
        }
        const layer = record.instance
        if (
          !resolved.templates[item.type]?.stretchFit ||
          layer.rest ||
          item.drape ||
          layer.active ||
          (layer.pinIndices?.().length ?? 0) > 0 ||
          item.id === selectedId ||
          !layer.cloth
        ) {
          continue
        }
        cold.push(record)
      }
      cold.sort((a, b) => (b.seen ?? 0) - (a.seen ?? 0))
      for (const {instance, item} of cold) {
        const firstChild = instance.group.children[0] as Mesh | undefined
        const geometry = firstChild?.geometry
        if (!geometry) continue
        let bytes = geometry.index?.array.byteLength ?? 0
        for (const attr of Object.values(geometry.attributes)) {
          bytes += attr.array.byteLength
        }
        if (bytes <= remaining) {
          remaining -= bytes
          continue
        }
        instance.group.removeFromParent()
        instance.dispose()
        records.delete(item.id)
      }
    }

    // Plain synchronous per-frame update (zero Effect allocation).
    const updateSync = (frame: BodyFrame, look: PresentedLook, dt: number): PresentedLook | undefined => {
      const resolved = backend
      const state = getState()
      if (!resolved || !state || !attachedStage || !currentRoot) return undefined
      const items = state.engine === 'epic' ? state.wardrobe?.items : undefined
      if (!items?.length && !records.size) return undefined

      for (const [id, record] of records) {
        if (!items?.some(candidate => candidate.id === id && candidate.type === record.item.type)) {
          record.instance.group.removeFromParent()
          record.instance.dispose()
          if (!publication) damageTests?.clearTests(id)
          records.delete(id)
        }
      }
      if (!items?.length) return undefined

      if (look.clothing === false) {
        for (const {instance} of records.values()) {
          if (instance.group.visible) instance.stopInteraction?.()
          instance.group.visible = false
        }
        return look
      }

      const layers: unknown[] = []
      const epicFrame = frame as EpicFrame & {
        preview?: MotionPreviewOverlay
        weightOnly?: boolean
        loadPreview?: boolean
        dynamics?: {shift?: Vector3}
      }
      const animated = Boolean(epicFrame.preview)
      const weightOnly = Boolean(epicFrame.weightOnly && !items.some(item => item.visible !== false && item.pattern))
      const bands = resolved.fittedBandKeys(state.wardrobe)

      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i]
        if (!item) continue
        let record = records.get(item.id)
        if (animated && !animatedMeshes.has(item.id) && resolved.surfaceFamily(item) !== 'jewelry') {
          if (record) record.instance.group.visible = false
          continue
        }
        if (item.visible === false) {
          if (record?.instance.group.visible) {
            record.instance.stopInteraction?.()
            record.instance.group.visible = false
          }
          continue
        }
        if (!record) {
          const capturedStage = attachedStage
          const capturedId = item.id
          let createdRecord: WardrobeRecord | undefined
          const refresh = (geometryChanged?: boolean) => {
            if (records.get(capturedId) !== createdRecord || attachedStage !== capturedStage) return
            if (geometryChanged) {
              tuckWorn(resolved, getState()?.wardrobe?.items ?? [])
              capturedStage.renderer.shadowMap.needsUpdate = true
              shadeOutfit((capturedStage.model as EpicFrame | undefined)?.preview)
            }
            capturedStage.render()
          }
          const instance = resolved.createLayer(
            currentRoot,
            item,
            frame,
            layers.length,
            () => currentModel,
            refresh,
            (body, model, pose, target) => libraryFits?.read(body, model, pose, target),
          )
          const previous = publication?.get(item.id)?.instance.rest?.snapshot().preview
          if (previous) instance.rest?.apply(previous)
          createdRecord = {item, instance}
          record = createdRecord
          capturedStage.figure.group.add(instance.group)
          records.set(item.id, record)
        }
        record.item = item
        const {instance} = record
        if (instance.useTest && resolved.damageRegions(item).length > 0 && damageTests) {
          const playback = readPlayback()
          const playing = Boolean(playback.active || playback.dynamic || playback.baking || previewGroup)
          instance.useTest(!publication && (!playing || animated) ? damageTests.session(item) : null)
        }
        if (resolved.isPullover(item.type) || item.type === 'jacket') {
          if (
            weightOnly &&
            record.loadShift &&
            epicFrame.dynamics?.shift &&
            instance.group.visible &&
            !instance.active &&
            (instance.pinIndices?.().length ?? 0) === 0
          ) {
            instance.group.position.subVectors(epicFrame.dynamics.shift, record.loadShift)
            if (instance.cloth) layers.push(instance.cloth)
            continue
          }
          instance.group.position.set(0, 0, 0)
          record.loadShift = epicFrame.loadPreview ? (epicFrame.dynamics?.shift ?? null) : null
        }
        instance.group.visible = true
        instance.group.userData.exhumanGarment = {id: item.id, type: item.type, name: item.name}
        instance.update(
          frame,
          item,
          dt,
          '',
          layers,
          null,
          item.type === 'skirt' || item.type === 'dress' ? bands : null,
        )
        const animatedMesh = animatedMeshes.get(item.id)
        if (animatedMesh && instance.group.children[0]) {
          instance.group.children[0].renderOrder = animatedMesh.renderOrder
        }
        if (instance.cloth) layers.push(instance.cloth)
      }

      if (animated) return resolved.underLayer(look, items)
      tuckWorn(resolved, items)
      if (!publication && !readPlayback().active && !activeBake && !dt) {
        trimHidden(resolved, items)
      }
      shadeOutfit()
      if (!publication && look.hair === 'studio' && !look.bodyEditing && !dt) {
        hairFit?.remember(frame as OutfitFrame)
      }
      return resolved.underLayer(look, items)
    }

    const updateGripSync = (frame: BodyFrame, look: PresentedLook): void => {
      const now = clock.now()
      const dt = gripTime ? Math.min(0.05, Math.max(0, (now - gripTime) * 0.001)) : 0
      gripTime = now
      updateSync(frame, look, dt)
    }

    const animateGrip = (): void => {
      const state = getState()
      if (!movingTest() || !isShown() || !attachedStage || !state) return
      const stageModel = attachedStage.model as (EpicFrame & {preview?: MotionPreviewOverlay}) | undefined
      if (!stageModel?.preview) return
      if (!instancesSync().some(record => record.instance.active)) return
      updateGripSync(stageModel, state.look)
      attachedStage.renderer.shadowMap.needsUpdate = true
      attachedStage.render()
    }

    // Plain synchronous stage.onUpdate hook (zero Effect allocation).
    const onFrame = (frame: BodyFrame, incomingLook: PresentedLook): PresentedLook => {
      const resolved = backend
      const state = getState()
      if (!resolved || !state || !attachedStage) return incomingLook
      let look = incomingLook
      if (look.clothing !== false && !resolved.hasClothing(state)) {
        look = {...look, clothing: false}
      }
      if (look.bodyEditing) {
        return resolved.underLayer(look, state.wardrobe?.items ?? [])
      }
      if (!publication) {
        garmentDrag?.()
        garmentDrag = null
      }
      const preview = (frame as EpicFrame & {preview?: MotionPreviewOverlay}).preview
      if (previewGroup !== (preview?.group ?? null)) {
        detachPreview()
        previewGroup = preview?.group ?? null
        if (previewGroup) {
          for (const {instance} of records.values()) instance.group.visible = false
          if (movingTest() && preview) {
            const previewGarments = preview.items as GarmentItem[]
            for (const child of previewGroup.children) {
              const mesh = child as unknown as Mesh & {userData: {previewGarmentId?: string}}
              const id = mesh.userData.previewGarmentId
              const matched = id ? previewGarments.find(candidate => candidate.id === id) : undefined
              if (!id || !resolved.damageRegions(matched).length) continue
              animatedMeshes.set(id, mesh)
              mesh.visible = false
            }
          }
          attachedStage.figure.group.add(previewGroup)
        }
      }
      if (preview && previewGroup) {
        previewGroup.visible = look.clothing !== false
        if (movingTest()) {
          updateGripSync(frame, look)
        } else if (
          state.wardrobe?.items.some(item => resolved.surfaceFamily(item) === 'jewelry') ||
          Array.from(records.values()).some(record => resolved.surfaceFamily(record.item) === 'jewelry')
        ) {
          updateSync(frame, look, 0)
        }
        if (previewGroup.visible) shadeOutfit(preview)
        return resolved.underLayer(look, preview.items as GarmentItem[])
      }
      const playback = readPlayback()
      const time = playback.active ? playback.time : null
      const delta = time == null || motionTime == null ? 0 : Math.abs(time - motionTime)
      motionTime = time
      const result = updateSync(frame, look, time == null ? 0 : Math.min(1 / 30, delta))
      // Automatic cloth settling is intentionally NOT scheduled when the native solver
      // is unavailable — never fire HTTP POST requests that can only return 503.
      return result ?? look
    }

    const onPosed = (frame: BodyFrame): void => {
      if (!backend || !attachedStage) return
      let head: DrawnHead | undefined
      for (const {instance} of instancesSync()) {
        if (!instance.place) continue
        head ??= drawnHead(attachedStage.figure, frame)
        if (head) instance.place(head)
      }
    }

    const cancelBakeSync = (): void => {
      if (!activeBake) return
      activeBake.controller.abort()
      activeBake = null
      updateIdleLatch()
    }

    const clearSync = (): void => {
      libraryFits?.clear()
      garmentPrograms?.dispose()
      garmentPrograms = undefined
      programStage = undefined
      garmentDrag?.()
      garmentDrag = null
      hairFit?.clear()
      cancelBakeSync()
      motionTime = null
      detachPreview()
      for (const {instance} of records.values()) {
        instance.group.removeFromParent()
        instance.dispose()
      }
      records.clear()
      publication = null
      publishStatusSync()
    }

    const detachStageSync = (): void => {
      if (!attachedStage) return
      attachedStage.onUpdate.delete(onFrame)
      attachedStage.onPosed.delete(onPosed)
      if (attachedStage.figure?.studio && hairFit && attachedStage.figure.studio.wornLayers === hairFit.read) {
        delete attachedStage.figure.studio.wornLayers
      }
      attachedStage = undefined
    }

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        clearSync()
        detachStageSync()
        preparingDepth = 0
        idleLatch.openUnsafe()
      }).pipe(Effect.andThen(PubSub.shutdown(statusRef.pubsub))),
    )

    const attachSync = (root?: EngineRoot): void => {
      if (root) currentRoot = root
      const rawStage = stage.rawSync()
      if (!rawStage) return
      if (backend) ensureSupportObjects(backend)
      if (attachedStage === rawStage) return
      detachStageSync()
      attachedStage = rawStage
      if (attachedStage.figure?.studio && hairFit) {
        attachedStage.figure.studio.wornLayers = hairFit.read
      }
      attachedStage.onUpdate.add(onFrame)
      attachedStage.onPosed.add(onPosed)
      publishStatusSync()
    }

    const attach = Effect.fn('Wardrobe.attach')(function* (root: EngineRoot) {
      yield* ensureBackend()
      attachSync(root)
      yield* syncStatus
    })

    const clear: Effect.Effect<void> = Effect.sync(() => {
      clearSync()
    }).pipe(Effect.andThen(syncStatus), Effect.withSpan('Wardrobe.clear'))

    const sync = Effect.fn('Wardrobe.sync')(function* (state: EditorState, frame: BodyFrame) {
      yield* ensureBackend()
      currentModel = frame
      if (attachedStage) {
        onFrame(frame, state.look)
        attachedStage.renderer.shadowMap.needsUpdate = true
        attachedStage.render()
      }
      yield* syncStatus
    })

    const applyEdit = (
      write: (state: EditorState) => void,
      options?: EditOptions,
    ): Effect.Effect<void, Document.EditRejected | Document.RigLocked> => {
      if (sessionHooks) return sessionHooks.applyEdit(write, options)
      return doc.edit(write, {phase: 'commit', ...options}).pipe(Effect.asVoid)
    }

    const restStatusSync = (id: string): RestFitStatus | undefined => {
      const record = records.get(id)
      const instance = record?.instance
      const rest = instance?.rest
      if (!record || !instance || !rest) return undefined
      if ((instance.pinIndices?.().length ?? 0) > 0) return 'Pinned'
      if (rest.preview && !rest.needed) return 'Settled'
      if (!isShown() || record.item.visible === false) return undefined
      const resolved = backend
      const available = resolved ? isAutoSettlingAvailable(record.item, resolved.clothVersions) : false
      if (rest.needed && !available) return 'Settling unavailable'
      if (rest.failure) return 'Settling unavailable'
      const playback = readPlayback()
      if (rest.needed && !playback.active && !playback.dynamic) {
        return activeBake?.id === id ? 'Settling…' : 'Waiting'
      }
      return undefined
    }

    const restErrorSync = (id: string): string | undefined => {
      const failure = records.get(id)?.instance.rest?.failure
      if (failure instanceof Error) return failure.message
      return typeof failure === 'string' ? failure : undefined
    }

    const clearRestSync = (id: string): void => {
      records.get(id)?.instance.rest?.skip()
    }

    const list = (options?: {readonly regions?: boolean | undefined}): Effect.Effect<WardrobeListing> =>
      Effect.sync(() => {
        const state = getState()
        const shown = Boolean(state && state.look.clothing !== false)
        const items: WardrobeListItem[] = (state?.wardrobe?.items ?? []).map(item => {
          const visible = item.visible !== false
          const rawFit = restStatusSync(item.id)
          const fit: RestFitStatus | null = shown && visible && rawFit ? rawFit : null
          const row: WardrobeListItem = {
            id: item.id,
            name: item.name ?? item.type,
            type: item.type,
            preset: item.preset ?? null,
            visible,
            color: item.regions?.whole?.material?.color ?? null,
            fabric: item.regions?.whole?.fabric ?? null,
            regions: Object.keys(item.regions ?? {}),
            fit,
            ...(options?.regions
              ? {
                  detail: Object.fromEntries(
                    Object.entries(item.regions ?? {}).map(([key, region]) => [
                      key,
                      {fabric: region.fabric, fit: region.fit, material: region.material},
                    ]),
                  ),
                }
              : {}),
          }
          return row
        })
        return {shown, items} satisfies WardrobeListing
      }).pipe(Effect.withSpan('Wardrobe.list'))

    const addGarmentOp = Effect.fn('Wardrobe.addGarment')(function* (
      garment: string,
      options?: {readonly color?: string | undefined},
    ) {
      const resolved = yield* ensureBackend()
      const normalized = loose(garment)
      const preset =
        resolved.garmentPresets.find(entry => entry.id === garment) ??
        resolved.garmentPresets.find(entry => loose(entry.id) === normalized || loose(entry.name) === normalized)
      if (!preset) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownGarment', garment, cause: undefined}))
      }
      const beforeState = yield* doc.current
      const visibleBefore = new Set(
        (beforeState.wardrobe?.items ?? []).filter(item => item.visible !== false).map(item => item.id),
      )
      let added: GarmentItem | undefined
      yield* applyEdit(
        state => {
          added = preset.accessory ? resolved.addAccessory(state, preset) : resolved.addGarmentPreset(state, preset.id)
          if (options?.color) {
            resolved.editRegion(added, 'whole', 'material', 'color', options.color)
          }
        },
        {panel: true},
      )
      const afterState = yield* doc.current
      const addedId = added?.id
      const item = afterState.wardrobe?.items.find(candidate => candidate.id === addedId)
      if (!item) {
        return yield* Effect.fail(new WardrobeError({reason: 'invalidInput', garment, cause: undefined}))
      }
      const hidden = (afterState.wardrobe?.items ?? [])
        .filter(candidate => visibleBefore.has(candidate.id) && candidate.visible === false)
        .map(candidate => candidate.name ?? candidate.type)
      return {
        id: item.id,
        name: item.name ?? item.type,
        type: item.type,
        color: item.regions?.whole?.material?.color ?? null,
        hidden,
      } satisfies AddedGarment
    })

    const applyLook = Effect.fn('Wardrobe.applyLook')(function* (lookName: string) {
      const resolved = yield* ensureBackend()
      const lower = lookName.toLowerCase()
      const look = resolved.nightLooks.find(
        entry => entry.name.toLowerCase() === lower || String(entry.ref ?? '') === lookName,
      )
      if (!look) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownLook', garment: lookName, cause: undefined}))
      }
      const data = resolved.makeLook(look, currentRoot)
      yield* applyEdit(
        state => {
          resolved.wearOutfit(state, data)
          damageTests?.clearTests()
        },
        {panel: true},
      )
      const afterState = yield* doc.current
      return {
        look: look.name,
        items: (afterState.wardrobe?.items ?? []).map(item => item.name ?? item.type),
      } satisfies AppliedLook
    })

    const removeGarmentOp = Effect.fn('Wardrobe.removeGarment')(function* (garment: string) {
      const resolved = yield* ensureBackend()
      const currentState = yield* doc.current
      const items = currentState.wardrobe?.items ?? []
      const normalized = loose(garment)
      const targets =
        garment === 'all'
          ? items
          : items.filter(
              item =>
                item.id === garment ||
                loose(item.preset ?? '') === normalized ||
                loose(item.name ?? '') === normalized ||
                loose(item.type) === normalized,
            )
      if (targets.length === 0) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownGarment', garment, cause: undefined}))
      }
      const targetIds = targets.map(item => item.id)
      const names = targets.map(item => item.name ?? item.type)
      yield* applyEdit(
        state => {
          if (!state.wardrobe) return
          for (const id of targetIds) resolved.removeGarment(state.wardrobe, id)
        },
        {panel: true},
      )
      const afterState = yield* doc.current
      return {
        removed: names,
        remaining: afterState.wardrobe?.items.length ?? 0,
      } satisfies RemovedGarments
    })

    const dye = Effect.fn('Wardrobe.dye')(function* (garment: string, color: string, region = 'whole') {
      const resolved = yield* ensureBackend()
      const currentState = yield* doc.current
      const item = findWornItem(currentState.wardrobe?.items ?? [], garment)
      if (!item) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownGarment', garment, cause: undefined}))
      }
      if (!item.regions?.[region]) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownRegion', garment: item.id, cause: undefined}))
      }
      const targetId = item.id
      yield* applyEdit(
        state => {
          const target = state.wardrobe?.items.find(candidate => candidate.id === targetId)
          if (target) resolved.editRegion(target, region, 'material', 'color', color)
        },
        {panel: true},
      )
      const afterState = yield* doc.current
      const afterItem = afterState.wardrobe?.items.find(candidate => candidate.id === targetId)
      const appliedColor = afterItem?.regions?.[region]?.material?.color
      if (!appliedColor || appliedColor.toLowerCase() !== color.toLowerCase()) {
        return yield* Effect.fail(new WardrobeError({reason: 'invalidInput', garment: targetId, cause: undefined}))
      }
      return {id: targetId, region, color: appliedColor} satisfies DyedGarment
    })

    const fit = Effect.fn('Wardrobe.fit')(function* (garment: string, options: WardrobeFitOptions = {}) {
      const resolved = yield* ensureBackend()
      const regionKey = options.region ?? 'whole'
      const groupKey = options.group ?? 'fit'
      const values = options.values ?? {}
      const fabric = options.fabric
      const currentState = yield* doc.current
      const item = findWornItem(currentState.wardrobe?.items ?? [], garment)
      if (!item) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownGarment', garment, cause: undefined}))
      }
      const region = item.regions?.[regionKey]
      if (!region) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownRegion', garment: item.id, cause: undefined}))
      }
      const group = (region[groupKey] ?? {}) as Record<string, unknown>
      for (const key of Object.keys(values)) {
        if (!(key in group)) {
          return yield* Effect.fail(new WardrobeError({reason: 'invalidInput', garment: item.id, cause: undefined}))
        }
      }
      if (fabric !== undefined && !Object.hasOwn(resolved.fabrics, fabric)) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownFabric', garment: item.id, cause: undefined}))
      }
      const targetId = item.id
      yield* applyEdit(
        state => {
          const target = state.wardrobe?.items.find(candidate => candidate.id === targetId)
          if (!target) return
          if (fabric !== undefined) resolved.setFabric(target, regionKey, fabric)
          for (const [key, value] of Object.entries(values)) {
            resolved.editRegion(target, regionKey, groupKey, key, value)
          }
        },
        {panel: true},
      )
      const afterState = yield* doc.current
      const afterRegion = afterState.wardrobe?.items.find(candidate => candidate.id === targetId)?.regions?.[regionKey]
      const afterGroup = (afterRegion?.[groupKey] ?? {}) as Record<string, unknown>
      return {
        id: targetId,
        region: regionKey,
        fabric: afterRegion?.fabric ?? region.fabric,
        values: Object.fromEntries(Object.keys(values).map(key => [key, afterGroup[key]])),
      } satisfies FittedGarment
    })

    const setVisible = Effect.fn('Wardrobe.setVisible')(function* (garment: string, visible: boolean) {
      if (garment === 'all') {
        yield* applyEdit(
          state => {
            state.look.clothing = visible
            if (visible) state.look.shade = 'studio'
          },
          {panel: true},
        )
      } else {
        const currentState = yield* doc.current
        const item = findWornItem(currentState.wardrobe?.items ?? [], garment)
        if (!item) {
          return yield* Effect.fail(new WardrobeError({reason: 'unknownGarment', garment, cause: undefined}))
        }
        const targetId = item.id
        yield* applyEdit(
          state => {
            const target = state.wardrobe?.items.find(candidate => candidate.id === targetId)
            if (!target) return
            target.visible = visible
            if (target.visible) {
              state.look.clothing = true
              state.look.shade = 'studio'
            }
          },
          {panel: true},
        )
      }
      const afterState = yield* doc.current
      return {
        shown: afterState.look.clothing !== false,
        items: (afterState.wardrobe?.items ?? []).map(item => ({
          id: item.id,
          name: item.name ?? item.type,
          visible: item.visible !== false,
        })),
      } satisfies WardrobeVisibilityResult
    })

    const importGarment = Effect.fn('Wardrobe.importGarment')(function* (input: GarmentImportInput) {
      const resolved = yield* ensureBackend()
      const byteLength = input.bytes.byteLength
      if (byteLength > MAX_GARMENT_FILE_BYTES) {
        return yield* Effect.fail(new WardrobeError({reason: 'importFailed', cause: undefined}))
      }
      const isZmod = /\.zmod$/i.test(input.name)
      const append = Boolean(input.append)
      if (append && !isZmod) {
        return yield* Effect.fail(new WardrobeError({reason: 'importFailed', cause: undefined}))
      }

      const currentState = yield* doc.current
      const selectedTarget = append ? resolved.selectedGarment(currentState.wardrobe) : undefined
      if (append && !selectedTarget) {
        return yield* Effect.fail(new WardrobeError({reason: 'unknownGarment', cause: undefined}))
      }

      let importedItem: GarmentItem
      let omittedJoins = 0
      let appendFn = resolved.appendZmodBlock
      if (isZmod) {
        const parsed = yield* Effect.tryPromise({
          try: async () => {
            let readZmod = resolved.readZmod
            if (!readZmod || !appendFn) {
              const zmodMod = await import('../clothing/wardrobe-zmod.ts')
              readZmod ??= zmodMod.readZmod as unknown as NonNullable<WardrobeBackend['readZmod']>
              appendFn ??= zmodMod.appendBlock as unknown as NonNullable<WardrobeBackend['appendZmodBlock']>
            }
            const item = readZmod(toArrayBuffer(input.bytes), stats => {
              omittedJoins = stats.omittedJoins
            })
            return item
          },
          catch: cause => new WardrobeError({reason: 'importFailed', cause}),
        })
        importedItem = parsed
      } else {
        const parsed = yield* Effect.try({
          try: () => {
            const text = new TextDecoder().decode(
              input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(input.bytes),
            )
            const normalized = resolved.normalizeWardrobe(JSON.parse(text))
            if (!normalized || normalized.items.length !== 1 || !normalized.items[0]) {
              throw Error('Choose one saved garment.')
            }
            return normalized.items[0]
          },
          catch: cause => new WardrobeError({reason: 'importFailed', cause}),
        })
        importedItem = parsed
      }

      const freshId = append ? selectedTarget!.id : ids.next()
      let applied: GarmentItem | undefined
      yield* applyEdit(
        state => {
          const wardrobe = (state.wardrobe ??= resolved.createWardrobe())
          if (append) {
            const target = wardrobe.items.find(candidate => candidate.id === selectedTarget!.id)
            if (!target || !appendFn) throw Error('Target garment unavailable for block append.')
            appendFn(target, importedItem)
            target.visible = true
            applied = target
          } else {
            applied = resolved.addGarment(wardrobe, importedItem.type, {
              ...importedItem,
              id: freshId,
              visible: true,
            })
          }
          resolved.packWardrobe(wardrobe)
          state.look.clothing = true
          state.look.shade = 'studio'
          if (importedItem.type === 'stocking') state.look.stockings = 0
          if (importedItem.type === 'skirt' || importedItem.type === 'dress') state.look.skirt = false
        },
        {panel: true},
      )

      const item = applied ?? importedItem
      return {
        id: item.id,
        name: item.name ?? item.type,
        type: item.type,
        appended: append,
        omittedJoins,
      } satisfies ImportedGarment
    })

    const prepareLibrary = Effect.fn('Wardrobe.prepareLibrary')(function* (
      items: ReadonlyArray<GarmentItem>,
      options?: {readonly frame?: BodyFrame | undefined},
    ) {
      const resolved = yield* ensureBackend()
      ensureSupportObjects(resolved)
      const visible = items.filter(item => item.visible !== false)
      if (visible.length === 0) return

      const rawStage = stage.rawSync()
      const state = getState()
      const model = options?.frame ?? currentModel

      yield* Effect.acquireUseRelease(
        Effect.sync(() => {
          preparingDepth++
          updateIdleLatch()
        }).pipe(Effect.andThen(syncStatus)),
        () =>
          Effect.tryPromise({
            try: async () => {
              let shaderWork: Promise<boolean> | undefined
              if (rawStage) {
                if (programStage !== rawStage) {
                  garmentPrograms?.dispose()
                  programStage = rawStage
                  garmentPrograms = resolved.createGarmentPrograms(rawStage as unknown as ProgramStage)
                }
                shaderWork = garmentPrograms?.warm(visible)
              }
              let fitWork: Promise<void> | undefined
              const playback = readPlayback()
              if (currentRoot && model && state && libraryFits && !playback.active && !playback.dynamic) {
                const contactFrame = resolved.contactFrameForPrepare(currentRoot, state, model, visible)
                fitWork = libraryFits.prepare(
                  currentRoot,
                  model as unknown as LibraryModel,
                  visible,
                  contactFrame as unknown as Pick<LibraryModel, 'positions'>,
                )
              }
              await Promise.all([fitWork, shaderWork])
            },
            catch: cause => new WardrobeError({reason: 'prepareFailed', cause}),
          }),
        () =>
          Effect.sync(() => {
            preparingDepth = Math.max(0, preparingDepth - 1)
            updateIdleLatch()
          }).pipe(Effect.andThen(syncStatus)),
      )
    })

    const fitStatus = (id: string): Effect.Effect<Option.Option<RestFitStatus>> =>
      Effect.sync(() => {
        const value = restStatusSync(id)
        return value ? Option.some(value) : Option.none()
      }).pipe(Effect.withSpan('Wardrobe.fitStatus'))

    const bakeDrape = Effect.fn('Wardrobe.bakeDrape')(function* (id?: string) {
      const resolved = yield* ensureBackend()
      const state = yield* doc.current
      const item = id
        ? state.wardrobe?.items.find(candidate => candidate.id === id)
        : resolved.selectedGarment(state.wardrobe)
      if (!item || item.visible === false || !isShown()) {
        return yield* Effect.fail(
          new WardrobeError({reason: 'unknownGarment', ...(id ? {garment: id} : {}), cause: undefined}),
        )
      }
      if (!isAutoSettlingAvailable(item, resolved.clothVersions)) {
        return yield* Effect.fail(
          new WardrobeError({reason: 'settlingUnavailable', garment: item.id, cause: undefined}),
        )
      }
      const instance = records.get(item.id)?.instance
      if (!instance?.bakeInput) {
        return yield* Effect.fail(new WardrobeError({reason: 'invalidInput', garment: item.id, cause: undefined}))
      }
      const playback = readPlayback()
      if (playback.active || playback.dynamic) {
        return yield* Effect.fail(new WardrobeError({reason: 'bakeFailed', garment: item.id, cause: undefined}))
      }

      const controller = new AbortController()
      const job = {id: item.id, controller}
      cancelBakeSync()
      activeBake = job
      updateIdleLatch()
      yield* syncStatus

      const cleanup = Effect.sync(() => {
        if (activeBake === job) {
          activeBake = null
          updateIdleLatch()
        }
        controller.abort()
      }).pipe(Effect.andThen(syncStatus))

      yield* Effect.gen(function* () {
        const snapshot = instance.bakeInput!()
        const solved = yield* Effect.tryPromise({
          try: () =>
            item.pattern
              ? resolved.settlePattern(snapshot.input, controller.signal, snapshot.base, undefined, true)
              : resolved.solveDrape(snapshot.input, controller.signal, undefined, true),
          catch: cause => new WardrobeError({reason: 'bakeFailed', garment: item.id, cause}),
        })
        if (activeBake !== job || !snapshot.valid()) {
          return yield* Effect.fail(new WardrobeError({reason: 'bakeFailed', garment: item.id, cause: undefined}))
        }
        const drape = resolved.packDrape(snapshot, solved.positions)
        instance.reset?.()
        yield* applyEdit(
          draft => {
            const target = draft.wardrobe?.items.find(candidate => candidate.id === item.id)
            if (target) target.drape = drape
          },
          {panel: true},
        )
      }).pipe(Effect.ensuring(cleanup))
    })

    const cancelBake: Effect.Effect<void> = Effect.sync(() => {
      const rest = activeBake ? records.get(activeBake.id)?.instance.rest : undefined
      if (rest?.needed) rest.skip()
      cancelBakeSync()
    }).pipe(Effect.andThen(syncStatus), Effect.withSpan('Wardrobe.cancelBake'))

    const previewSurface = (surface: LiftSurface, pose: BodyFrame | undefined = currentModel): void => {
      const resolved = backend
      if (!resolved || !currentRoot || !currentModel) return
      const looseGroups: Group[] = []
      const shells = surface.pose && !garmentDrag ? new Map<unknown, unknown>() : null
      for (const {instance} of instancesSync()) {
        if (instance.previewSurface) {
          instance.previewSurface(surface)
        } else {
          looseGroups.push(instance.group)
          if (shells && instance.shell) shells.set(instance.shell.geometry, instance.shell)
        }
      }
      if (looseGroups.length > 0) {
        garmentDrag ??= resolved.garmentPreview(currentRoot, currentModel, surface.base, looseGroups, shells)
        garmentDrag(surface, pose)
      }
    }

    const canPreviewSync = (): boolean =>
      !publication &&
      !activeBake &&
      !previewGroup &&
      !damageTests?.hasDraft() &&
      !sessionHooks?.isDynamicsRecovering?.() &&
      instancesSync().every(
        ({item, instance}) =>
          // A sewn pattern is cut on skin that its last cut pressed in, so its fit follows from every step.
          // `active` does not matter: some garments stay so after a fit, until playback advances their time.
          !(item.pattern && item.visible !== false) && !instance.pulling && !instance.pinIndices?.().length,
      )

    const endPreviewSync = (): void => {
      for (const {instance} of instancesSync()) instance.previewSurface?.(null)
    }

    const committed = <T>(fn: () => T, forceStill = false): T => {
      if (publication) return fn()
      const testing =
        Boolean(damageTests?.hasDraft()) ||
        instancesSync().some(
          ({instance}) =>
            Boolean(instance.pinCount) ||
            Boolean(instance.pulling) ||
            Boolean(instance.active) ||
            (instance.pinIndices?.().length ?? 0) > 0,
        )
      if (!attachedStage || (!forceStill && !testing && !sessionHooks?.isDynamicsRecovering?.())) {
        return fn()
      }
      const capturedStage = attachedStage
      const oldModel = capturedStage.model
      const oldLook = capturedStage.look
      const saved = new Map(records)
      publication = saved
      for (const {instance} of saved.values()) instance.group.removeFromParent()
      records.clear()
      hairFit?.clear()

      const restore = (): void => {
        if (publication !== saved) return
        publication = null
        for (const {instance} of records.values()) {
          instance.group.removeFromParent()
          instance.dispose()
        }
        records.clear()
        for (const [id, record] of saved) {
          records.set(id, record)
          capturedStage.figure.group.add(record.instance.group)
        }
        hairFit?.clear()
        if (oldModel && oldLook) capturedStage.update(oldModel, oldLook)
      }

      let result: T
      try {
        const state = getState()
        if (backend && currentRoot && state && currentModel) {
          capturedStage.update(backend.committedBody(currentRoot, state, currentModel), state.look)
        }
        result = fn()
      } catch (error) {
        restore()
        throw error
      }
      if (result !== null && typeof result === 'object' && 'then' in result && typeof result.then === 'function') {
        return Promise.resolve(result).finally(restore) as unknown as T
      }
      restore()
      return result
    }

    const contactLayerSync = (id: string): ContactLayer | undefined => {
      const layer = records.get(id)?.instance
      if (!layer || publication || movingTest()) return undefined
      if (!layer.contactCurrent) return layer
      const state = getState()
      const item = state?.wardrobe?.items.find(candidate => candidate.id === id)
      if (!item || !layer.contactCurrent(item)) return undefined
      if (backend && backend.damageRegions(item).length > 0 && damageTests) {
        layer.useTest?.(motionActive() ? null : damageTests.session(item))
      }
      return layer
    }

    const previewSnapshotSync = (frame?: BodyFrame): ClothFitSnapshot[] =>
      hairFit ? hairFit.snapshots((frame ?? currentModel) as OutfitFrame | undefined) : []

    const diagnosticsSync = (id: string): Record<string, unknown> | null => {
      const layer = records.get(id)?.instance
      if (!layer?.group.visible) return null
      return layer.diagnostics?.() ?? {strain: peak(layer.strain), damage: peak(layer.damage)}
    }

    const elasticEdgesSync = (id: string): unknown => records.get(id)?.instance.elasticEdges?.() ?? null

    const tearFieldsSync = (id: string): unknown[] => records.get(id)?.instance.tearFields?.() ?? []

    const contactAtHoleSync = (id: string, tear: unknown, anchor: unknown): number =>
      records
        .get(id)
        ?.instance.contactAtHole?.(
          tear as Parameters<NonNullable<ContactLayer['contactAtHole']>>[0],
          anchor as Parameters<NonNullable<ContactLayer['contactAtHole']>>[1],
        ) ?? 0

    const contactSync = (id: string, side: string, point: unknown): number =>
      records.get(id)?.instance.contact?.(side, point as Parameters<NonNullable<ContactLayer['contact']>>[1]) ?? 1

    const hasDraft = (target?: DamageTarget): boolean => damageTests?.hasDraft(target) ?? false

    const confirmReplace = (target?: DamageTarget): boolean => damageTests?.confirmReplace(target) ?? true

    const clearTests = (target?: DamageTarget): (() => void) => damageTests?.clearTests(target) ?? (() => {})

    return Wardrobe.of({
      attach,
      clear,
      sync,
      idle: idleLatch.await.pipe(Effect.withSpan('Wardrobe.idle')),
      isIdleSync: () => idleLatch.isOpen(),
      status: SubscriptionRef.get(statusRef),
      statusChanges: SubscriptionRef.changes(statusRef),
      list,
      addGarment: addGarmentOp,
      applyLook,
      removeGarment: removeGarmentOp,
      dye,
      fit,
      setVisible,
      importGarment,
      prepareLibrary,
      fitStatus,
      bakeDrape,
      cancelBake,
      hasDraft,
      confirmReplace,
      clearTests,
      damageStatusSync: id => damageTests?.damageStatus(id),
      bakeDamageSync: () => {
        damageTests?.bakeDamage()
      },
      restoreIntactSync: () => {
        damageTests?.restoreIntact()
      },
      bindBodySync: root => {
        currentRoot = root
      },
      setModelSync: frame => {
        currentModel = frame
      },
      bindSession: hooks => {
        sessionHooks = hooks
      },
      setPlaybackReader: reader => {
        readPlayback = reader
      },
      attachSync,
      clearSync,
      syncUi: () => {},
      restStatusSync,
      restErrorSync,
      clearRestSync,
      isBakingSync: () => activeBake?.id,
      bakedSync: id => records.get(id)?.instance.baked,
      contactLayerSync,
      previewSnapshotSync,
      previewSurface,
      canPreviewSync,
      endPreviewSync,
      animateGrip,
      committed,
      instancesSync,
      diagnosticsSync,
      elasticEdgesSync,
      tearFieldsSync,
      contactAtHoleSync,
      contactSync,
    })
  })

export const layer = Layer.effect(Wardrobe, make())

export const layerWith = (backend: WardrobeBackend) => Layer.effect(Wardrobe, make(backend))
