// The night design modules (`clothing/night.ts` `nightDesigns`) as the wardrobe, the cuts, the
// shader, the tailored runtime and the previews read them. Nothing here names a DOM-only type or
// imports `context.ts` or `stage.ts`, because worker programs reach this file.
import type {BufferGeometry, Material, Mesh, MeshStandardMaterial} from 'three'
import type {NightBody, NightBuilder, NightCut, NightFrame, NightItem} from './night-outerwear.ts'
import type {GarmentMaterialOptions} from './damage.ts'
import type {BindFrame, BindReference, TailoredCut, TailoredModel} from './patterns.ts'
import type {StretchFrame} from './wardrobe.ts'
import type {FabricPhysics, GarmentFit} from './state.ts'

/** A default region of a night design (`regions` in each design module). */
export interface NightRegion {
  name: string
  fabric: string
  color?: string
  fit?: GarmentFit
  physical?: Partial<FabricPhysics>
  /** Material settings merged into the region's garment material (roughness, metalness, weave...). */
  material?: {metalness?: number; [setting: string]: unknown}
}

/** The cuts `pose` receives: a builder's `NightCut`, or the tailored runtime's cut (its index array may be 16-bit). */
export type NightPoseCut = NightCut | TailoredCut

/** The frames `pose` receives: the tailored runtime's frames, or the garment library's bind views. */
export type NightPoseFrame = NightFrame | TailoredModel | (StretchFrame & BindReference) | (StretchFrame & BindFrame)

/**
 * One night design module. The hooks are declared as methods: each module types its parameters
 * with its own (narrower or wider) views of the builder, frame and body.
 */
/** Changes to a design's regions, by region. */
export type NightVariant = Record<
  string,
  {fit?: Record<string, number | boolean>; fabric?: string; material?: Record<string, unknown>}
>

export interface NightDesign {
  /** Adds the design's panels to the builder. */
  cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void
  /** The default regions of the design. */
  regions: Record<string, NightRegion>
  /** Extra clearance from the body, metres. */
  clearance?: number
  /** The cut's vertices depend on the wearer's shape, so a new shape rebuilds the garment. */
  recut?: boolean
  /** Regions that dyeing the whole garment leaves alone, such as rivets and contrast stitching. */
  keeps?: readonly string[]
  /** The presets that are another version of the design, by preset id. */
  variants?: Record<string, NightVariant>
  /** Lowest, highest and starting value of the fit settings the design measures in units of its own. */
  ranges?: Readonly<Record<string, readonly number[]>>
  /** Moves the cut from the rest frame into the posed frame. */
  pose?(
    cut: NightPoseCut,
    ref: NightPoseFrame,
    frame: NightPoseFrame,
    body: NightBody,
    out: Float32Array,
    item?: NightItem,
  ): void
  /** Adjusts a region's garment material after `createGarmentMaterial` builds it. */
  finish?(material: MeshStandardMaterial, region?: string, options?: GarmentMaterialOptions): void
  /** A region material the design builds itself instead of the garment shader. */
  materialFor?(region?: string): MeshStandardMaterial | undefined
  /** Prepares a preview mesh before its first draw. */
  preparePreview?(mesh: Mesh<BufferGeometry, Material | Material[]>): void
}

/** `nightDesigns`: the designs by garment type, plus the plaid mini's ink pass (`atelier.ts`). */
export type NightDesigns = Record<string, NightDesign> & {
  plaidMini: NightDesign & {inkPlaid(item: NightItem): void}
}
