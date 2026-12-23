import {weldVertices} from './settle-sheet.ts'

/** How far cloth may be drawn out or pressed together against both its cut and its fit. */
const longest = 1.3,
  shortest = 0.6
/** How many rings of cloth around a torn place are evened with it. */
const rings = 5

/**
 * Mends a drape that no longer fits the cut beneath it. Folds settled on another body or in another pose
 * may tear where the limbs carry them apart, between the legs and under the arms. Real folds keep the
 * lengths of the cut, so cloth that is far longer or shorter is torn: there the displacement is filled in
 * from the cloth around it. Everything else stays as it is.
 */
export function easeDrape(cut: ArrayLike<number>, indices: ArrayLike<number>) {
  const {map, first} = weldVertices(cut),
    count = first.length,
    near: Set<number>[] = Array.from({length: count}, () => new Set())
  for (let i = 0; i < indices.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = map[indices[i + k]!]!,
        b = map[indices[i + ((k + 1) % 3)]!]!
      if (a !== b) {
        near[a]!.add(b)
        near[b]!.add(a)
      }
    }
  const around = near.map(set => Int32Array.from(set))
  const length = (p: ArrayLike<number>, a: number, b: number) => {
    const i = 3 * first[a]!,
      j = 3 * first[b]!
    return Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!, p[i + 2]! - p[j + 2]!)
  }
  /** Changes `positions`, and says whether anything was torn. */
  return (base: ArrayLike<number>, positions: Float32Array): boolean => {
    const depth = new Uint8Array(count)
    let ring: number[] = []
    for (let a = 0; a < count; a++)
      for (const b of around[a]!) {
        const one = length(cut, a, b),
          two = length(base, a, b),
          now = length(positions, a, b)
        if (now > longest * Math.max(one, two) || now < shortest * Math.min(one, two)) {
          depth[a] = 1
          ring.push(a)
          break
        }
      }
    if (!ring.length) return false
    const torn = ring.slice()
    for (let r = 0; r < rings; r++) {
      const outer: number[] = []
      for (const a of ring)
        for (const b of around[a]!)
          if (!depth[b]) {
            depth[b] = 1
            outer.push(b)
            torn.push(b)
          }
      ring = outer
    }
    const moved = new Float64Array(3 * count)
    for (let v = 0; v < count; v++)
      for (let k = 0; k < 3; k++) moved[3 * v + k] = positions[3 * first[v]! + k]! - base[3 * first[v]! + k]!
    for (let pass = 0; pass < 60; pass++)
      for (const v of torn) {
        const share = 1 / around[v]!.length
        for (let k = 0; k < 3; k++) {
          let sum = 0
          for (const n of around[v]!) sum += moved[3 * n + k]!
          moved[3 * v + k] = sum * share
        }
      }
    for (let i = 0; i < map.length; i++)
      if (depth[map[i]!]) for (let k = 0; k < 3; k++) positions[3 * i + k] = base[3 * i + k]! + moved[3 * map[i]! + k]!
    return true
  }
}
