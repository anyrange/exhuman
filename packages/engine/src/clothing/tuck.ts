import type {NamedGroup} from '../types/patterns.ts'
import {layerTree} from './cloth-contact.ts'
import {smooth} from './sand-finish.ts'

// The panels that cover what is worn beneath. Lapels, belts and pockets lie on top of these.
const covers: Record<string, readonly string[]> = {
  motoJacket: ['body', 'sleeves'],
  knitCrew: ['body', 'welt'],
  hoodie: ['body', 'ribbing'],
}
const shirts = new Set(['knitCrew', 'hoodie', 'tourTee', 'longTee', 'meshTop', 'sandTop', 'laceTie', 'halterTop'])
const overTrousers = new Set(['knitCrew', 'hoodie'])

/** Whether `outer` hides what it covers of `inner`: a jacket its shirt, a top the waistband of trousers. */
export function hides(outer: string, inner: string): boolean {
  if (outer === 'motoJacket') return shirts.has(inner)
  return overTrousers.has(outer) && inner === 'trousers'
}

export interface CoverSurface {
  positions: Float32Array
  indices: Uint32Array
}

/** The covering panels of a garment, sharing its live positions. */
export function coverSurface(
  type: string,
  positions: Float32Array,
  indices: ArrayLike<number>,
  groups: readonly NamedGroup[],
): CoverSurface | null {
  const names = covers[type]
  if (!names) return null
  const list: number[] = []
  for (const {name, start, count} of groups)
    if (names.includes(name)) for (let i = start; i < start + count; i++) list.push(indices[i]!)
  return {positions, indices: Uint32Array.from(list)}
}

const reach = 0.045,
  gap = 0.0015,
  fade = 0.04
// Averaging leaves some cloth proud again, so correct what is left, spreading it less each time.
const rounds = [24, 12, 6, 3, 1]

/**
 * Draw the covered part of a garment in, beneath the panels over it. Past a hem or an opening the
 * correction fades out, and it is spread over the neighbouring cloth, so that nothing tears.
 */
export function tuckUnder(cover: CoverSurface, p: Float32Array, indices: ArrayLike<number>): boolean {
  const tree = layerTree(cover)
  tree.refit()
  const move = new Float32Array(p.length)
  const measure = (): boolean => {
    let moved = false
    move.fill(0)
    for (let i = 0; i < p.length; i += 3) {
      if (!tree.closest(p[i]!, p[i + 1]!, p[i + 2]!, reach, null)) continue
      const {dx, dy, dz, nx, ny, nz} = tree
      const out = dx * nx + dy * ny + dz * nz
      // Over a face the nearest point lies straight below. Off an edge it lies to the side.
      const aside = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - out * out))
      const share = 1 - smooth(aside / fade)
      const depth = (out + gap * share) * share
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
        if (!n) continue
        const i = 3 * v,
          x = sum[i]! / n,
          y = sum[i + 1]! / n,
          z = sum[i + 2]! / n
        const own = Math.hypot(move[i]!, move[i + 1]!, move[i + 2]!),
          near = Math.hypot(x, y, z)
        // Cloth next to a covered part follows it in.
        const keep = own > near ? 0.5 : 0
        move[i] = keep * move[i]! + (1 - keep) * x
        move[i + 1] = keep * move[i + 1]! + (1 - keep) * y
        move[i + 2] = keep * move[i + 2]! + (1 - keep) * z
      }
    }
  }
  let changed = false
  for (const passes of rounds) {
    if (!measure()) break
    spread(passes)
    for (let i = 0; i < p.length; i++) p[i] = p[i]! + move[i]!
    changed = true
  }
  return changed
}
