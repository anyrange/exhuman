// How each garment settles: its fabric in physical units, and what its cut needs.
import type {SettleFabric, SettleInput, SettleSurface, SettleTie} from './settle.ts'

/** The part of a region's `physical` settings that settling reads. */
export interface SettlePhysical {
  weight: number
  warp: number
  weft: number
  shear: number
  bend: number
  friction: number
}

/** Everything a worker needs to settle one garment. Plain data. */
export interface SettleRequest {
  type: string
  positions: ArrayLike<number>
  cut: ArrayLike<number>
  indices: ArrayLike<number>
  groups: readonly {name: string; start: number; count: number}[]
  body: SettleSurface
  layers: readonly SettleSurface[]
  physical: Readonly<Record<string, SettlePhysical>>
  clearance?: number | undefined
  pins?: ArrayLike<number> | undefined
  sewn?: ArrayLike<number> | undefined
  ties?: readonly SettleTie[] | undefined
  /** Share of its sewn curves that the cloth keeps, where the type does not say. */
  shape?: number | undefined
  spacing?: number | undefined
  amount?: number | undefined
}

/** A garment ready to settle, and what its drape is measured from. */
export interface SettleSource {
  key: string
  /** The authored fit in this pose. The drape is a displacement of it. */
  base: Float32Array
  rotations: Float32Array
  request: SettleRequest
}

/**
 * The sliders of a fabric as physical values. Measured cloth spans three decades of bending stiffness,
 * from silk (3e-6 N·m) to leather (4e-4 N·m), so the slider is a power.
 */
export function settleFabric(p: SettlePhysical): SettleFabric {
  return {
    density: p.weight / 1000,
    stretch: 40 * 2 ** ((p.warp + p.weft + p.shear) / 3 / 14),
    bend: 1.2e-6 * 2 ** (p.bend / 9),
    friction: 0.15 + 0.006 * p.friction,
  }
}

interface Cut {
  /** Regions that fasten the garment to the body. The rest hangs from them or lies on the body. */
  fastened?: readonly string[]
  /** An upper edge worn off the shoulder, which holds as well: its regions, and how far down it reaches. */
  edge?: {regions: readonly string[]; below: number}
  /** Share of its sewn curves that the cloth keeps, 0 .. 1: gathers, pressed pleats, a lapel. */
  shape?: number
  /** Regions that hang from the rest, and slide over the body where they touch it. */
  hanging?: readonly string[]
  /** Worn open: its fronts hang where they were put instead of swinging aside. */
  open?: boolean
  /** Regions that are stiffer than their fabric, by interlining or by pressing. */
  firm?: Readonly<Record<string, number>>
}

// Cargo jeans are left out: their straps and gathered pockets crumple.
const cuts: Readonly<Record<string, Cut>> = {
  trousers: {fastened: ['waistband']},
  cutoff: {fastened: ['waistband']},
  plaidMini: {fastened: ['waistband'], shape: 1, firm: {pleats: 12}},
  slipDress: {fastened: ['straps', 'bodice', 'lace'], shape: 0.6},
  plaidDress: {fastened: ['waist', 'midriff', 'bodice', 'trim'], shape: 0.6},
  checkShirt: {
    open: true,
    edge: {regions: ['body', 'facing', 'seams'], below: 0.06},
    shape: 0.6,
    hanging: ['body', 'facing', 'seams', 'pocket'],
  },
  sweater: {fastened: ['neckline']},
  hoodie: {},
  knitCrew: {},
  jacket: {},
  motoJacket: {open: true, shape: 0.6, firm: {lapels: 6, belt: 4}},
}

/** Tailored garments cut to stretch over the body that nonetheless hang loose somewhere. */
export const settles = (type: string): boolean => Object.hasOwn(cuts, type)

interface Item {
  type: string
  pattern?: unknown
  regions?: Readonly<Record<string, {fit?: Readonly<Record<string, unknown>> | undefined} | undefined>> | undefined
}
/** Leather cut close to the body has no slack to fall: settling would only crumple it. */
const close = ({type, regions}: Item): boolean => type === 'motoJacket' && Number(regions?.whole?.fit?.ease ?? 0) <= -8

/** Whether a garment has loose cloth: a sewn pattern, or a tailored one that settles. */
export const canSettle = (item: Item): boolean => !!item.pattern || (settles(item.type) && !close(item))

export function settleRequest(r: SettleRequest): SettleInput {
  const region = new Array<string>(r.positions.length / 3).fill('whole')
  for (const {name, start, count} of r.groups) for (let i = start; i < start + count; i++) region[r.indices[i]!] = name
  const fabrics = new Map<string, SettleFabric>()
  const cut = cuts[r.type] ?? {}
  for (const [name, physical] of Object.entries(r.physical)) {
    const fabric = settleFabric(physical)
    fabrics.set(name, {...fabric, bend: fabric.bend * (cut.firm?.[name] ?? 1), shape: cut.shape ?? r.shape ?? 0.4})
  }
  const whole = fabrics.get('whole')!
  const {edge} = cut
  let top = -Infinity
  if (edge)
    for (let i = 0; i < region.length; i++)
      if (edge.regions.includes(region[i]!)) top = Math.max(top, r.cut[3 * i + 1]!)
  const held = (i: number) =>
    cut.fastened?.includes(region[i]!) || (edge?.regions.includes(region[i]!) && r.cut[3 * i + 1]! > top - edge.below)
      ? 1
      : 0
  // The fronts are the cloth ahead of the middle of the garment, in the pose it was cut in.
  let middle = 0
  for (let i = 0; i < region.length; i++) middle += r.cut[3 * i + 2]! / region.length
  return {
    positions: r.positions,
    cut: r.cut,
    indices: r.indices,
    body: r.body,
    layers: r.layers,
    pins: r.pins,
    sewn: r.sewn,
    ties: r.ties,
    spacing: r.spacing,
    amount: r.amount,
    clearance: r.clearance,
    held,
    hold: i => (cut.hanging?.includes(region[i]!) ? 0 : 0.5),
    steady: cut.open ? i => Math.min(1, Math.max(0, (r.cut[3 * i + 2]! - middle) / 0.05)) : undefined,
    fabric: vertex => fabrics.get(region[vertex]!) ?? whole,
  }
}
