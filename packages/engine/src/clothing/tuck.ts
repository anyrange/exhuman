import type {GarmentItem} from '../types/state.ts'
import type {NamedGroup} from '../types/patterns.ts'
import {layerTree} from './cloth-contact.ts'
import {smooth} from './sand-finish.ts'

// The panels that cover what is worn beneath. Lapels, belts and pockets lie on top of these.
const covers: Record<string, readonly string[]> = {
  motoJacket: ['body', 'sleeves'],
  knitCrew: ['body', 'welt'],
  hoodie: ['body', 'ribbing'],
  jeans: ['whole', 'waistband'],
  chinos: ['whole', 'waistband'],
  pleatedMidi: ['whole', 'waistband'],
  ribSweater: ['whole', 'bands'],
  plainHoodie: ['whole', 'ribbing'],
  crewTee: ['whole'],
  scoopTank: ['whole'],
  buttonShirt: ['whole', 'sleeves'],
  openShirt: ['whole', 'sleeves'],
  boots: ['upper'],
  combatBoots: ['upper'],
  ankleBoots: ['upper'],
}
const shirts = new Set([
  'knitCrew',
  'hoodie',
  'tourTee',
  'longTee',
  'meshTop',
  'sandTop',
  'laceTie',
  'halterTop',
  'ribSweater',
  'plainHoodie',
  'crewTee',
  'scoopTank',
  'buttonShirt',
])
const overTrousers = new Set(['knitCrew', 'hoodie'])
// Close tops lie on a waistband. The looser ones are cut to clear it.
const closeTops = new Set(['crewTee', 'scoopTank']),
  shellBottoms = new Set(['jeans', 'chinos', 'pleatedMidi'])

/** Whether `outer` hides what it covers of `inner`: a jacket its shirt, a top the waistband of trousers. */
export function hides(outer: string, inner: string): boolean {
  if (outer === 'motoJacket' || outer === 'openShirt') return shirts.has(inner)
  if (closeTops.has(outer)) return shellBottoms.has(inner)
  return overTrousers.has(outer) && (inner === 'trousers' || shellBottoms.has(inner))
}

/** Whether a shirt is tucked into what is worn below it. */
export const tucksInto = (outer: Pick<GarmentItem, 'type'>, inner: Pick<GarmentItem, 'type' | 'regions'>): boolean =>
  shellBottoms.has(outer.type) && inner.type === 'buttonShirt' && inner.regions.whole?.fit.tucked !== false

const legs = new Set(['jeans', 'chinos']),
  shafts = new Set(['boots', 'combatBoots', 'ankleBoots']),
  shoes = new Set([...shafts, 'canvasLow', 'highTops', 'lowSneakers', 'laceShoes', 'loafers'])
/** A leg narrow enough to go into a boot. */
const narrow = ({regions}: Pick<GarmentItem, 'regions'>): boolean =>
  Number(regions.whole?.fit.hem) <= 300 && Number(regions.whole?.fit.kneeEase) <= 40

/** Where trousers and shoes meet: narrow legs go into a boot, all others fall over the shoe. */
export function meetsShoe(
  outer: Pick<GarmentItem, 'type' | 'regions'>,
  inner: Pick<GarmentItem, 'type' | 'regions'>,
): boolean {
  if (shafts.has(outer.type)) return legs.has(inner.type) && narrow(inner)
  return legs.has(outer.type) && shoes.has(inner.type) && !(shafts.has(inner.type) && narrow(outer))
}

/** The groups of vertices at one place, for `tuckUnder`. */
export function coincident(p: ArrayLike<number>): number[][] {
  const groups = new Map<string, number[]>()
  for (let i = 0; i < p.length; i += 3) {
    const key = `${p[i]},${p[i + 1]},${p[i + 2]}`,
      group = groups.get(key)
    if (group) group.push(i / 3)
    else groups.set(key, [i / 3])
  }
  return [...groups.values()].filter(group => group.length > 1)
}

export interface CoverSurface {
  positions: Float32Array
  indices: Uint32Array
}
/** Panels that hang beside a skirt or trousers, and are not tucked into them. */
export const besideHips: ReadonlySet<string> = new Set(['sleeves', 'cuffs'])

/** The covering panels of a garment, sharing its live positions. `rest` is its cut, arms out. */
export function coverSurface(
  type: string,
  positions: Float32Array,
  indices: ArrayLike<number>,
  groups: readonly NamedGroup[],
  rest?: ArrayLike<number>,
): CoverSurface | null {
  const names = covers[type]
  if (!names) return null
  // A cuff hangs beside the hips and shares its name with the hem band. It would draw trousers out to the wrist.
  // The folded inside of the band faces the body, and would push them out through it.
  const misleads = (i: number): boolean => {
    if (!rest || !overTrousers.has(type)) return false
    const at = (k: number, axis: number) => rest[3 * indices[i + k]! + axis]!
    if (Math.abs(at(0, 0)) > 0.34) return true
    const [ux, uy, uz, vx, vy, vz] = [1, 2].flatMap(k => [0, 1, 2].map(axis => at(k, axis) - at(0, axis))) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ]
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx
    return nx * at(0, 0) + nz * at(0, 2) < -0.3 * Math.hypot(nx, ny, nz) * Math.hypot(at(0, 0), at(0, 2))
  }
  const list: number[] = []
  for (const {name, start, count} of groups)
    if (names.includes(name))
      for (let i = start; i < start + count; i += 3)
        if (!misleads(i)) list.push(indices[i]!, indices[i + 1]!, indices[i + 2]!)
  return {positions, indices: Uint32Array.from(list)}
}

const reach = 0.045,
  gap = 0.0015,
  fade = 0.04
// Averaging leaves some cloth proud again, so correct what is left, spreading it less each time.
const rounds = [24, 12, 6, 3, 1]
// A shirt goes in at the edge of a waistband at once. Drawn in above it, it would sink into the waist.
// Under the cover it lies deep enough to stay out of the folds of a pleated skirt.
const atWaistband = {gap: 0.008, fade: 0.012, rounds: [5, 3, 2, 1, 1]}

/**
 * Draw the covered part of a garment in, beneath the panels over it. Past a hem or an opening the
 * correction fades out, and it is spread over the neighbouring cloth, so that nothing tears.
 */
export function tuckUnder(
  cover: CoverSurface,
  p: Float32Array,
  indices: ArrayLike<number>,
  skip?: (vertex: number) => boolean,
  /** Vertices that lie in one place and must stay together, where two panels meet. */
  joined: readonly (readonly number[])[] = [],
  /** Whether the cover is a waistband that the cloth goes into. */
  waistband = false,
): boolean {
  const near = waistband ? atWaistband : {gap, fade, rounds}
  const tree = layerTree(cover)
  tree.refit()
  const move = new Float32Array(p.length)
  const measure = (): boolean => {
    let moved = false
    move.fill(0)
    for (let i = 0; i < p.length; i += 3) {
      if (skip?.(i / 3)) continue
      if (!tree.closest(p[i]!, p[i + 1]!, p[i + 2]!, reach, null)) continue
      const {dx, dy, dz, nx, ny, nz} = tree
      const out = dx * nx + dy * ny + dz * nz
      // Over a face the nearest point lies straight below. Off an edge it lies to the side.
      const aside = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - out * out))
      const share = 1 - smooth(aside / near.fade)
      const depth = (out + near.gap * share) * share
      if (depth <= 0) continue
      move[i] = -depth * nx
      move[i + 1] = -depth * ny
      move[i + 2] = -depth * nz
      moved = true
    }
    return moved
  }
  const sum = new Float32Array(p.length),
    count = new Uint16Array(p.length / 3)
  const spread = (passes: number): void => {
    for (let pass = 0; pass < passes; pass++) {
      sum.fill(0)
      count.fill(0)
      for (let i = 0; i < indices.length; i += 3)
        for (let j = 0; j < 3; j++) {
          const a = indices[i + j]!,
            b = indices[i + ((j + 1) % 3)]!
          for (let k = 0; k < 3; k++) {
            sum[3 * a + k] = sum[3 * a + k]! + move[3 * b + k]!
            sum[3 * b + k] = sum[3 * b + k]! + move[3 * a + k]!
          }
          count[a] = count[a]! + 1
          count[b] = count[b]! + 1
        }
      for (let v = 0; v < count.length; v++) {
        const n = count[v]!
        if (!n || skip?.(v)) continue
        const i = 3 * v,
          x = sum[i]! / n,
          y = sum[i + 1]! / n,
          z = sum[i + 2]! / n
        const own = Math.hypot(move[i]!, move[i + 1]!, move[i + 2]!),
          around = Math.hypot(x, y, z)
        // Cloth next to a covered part follows it in.
        const keep = own > around ? 0.5 : 0
        move[i] = keep * move[i]! + (1 - keep) * x
        move[i + 1] = keep * move[i + 1]! + (1 - keep) * y
        move[i + 2] = keep * move[i + 2]! + (1 - keep) * z
      }
    }
  }
  const join = (): void => {
    for (const group of joined)
      for (let k = 0; k < 3; k++) {
        let sum = 0
        for (const v of group) sum += move[3 * v + k]!
        for (const v of group) move[3 * v + k] = sum / group.length
      }
  }
  let changed = false
  for (const passes of near.rounds) {
    if (!measure()) break
    spread(passes)
    join()
    for (let i = 0; i < p.length; i++) p[i] = p[i]! + move[i]!
    changed = true
  }
  return changed
}
