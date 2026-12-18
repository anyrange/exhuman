// @ts-nocheck -- phase-1 untyped; remove when typed (batch F-B)
// Typed (F-B), but the header stays: apps/server, apps/web and bench reach this file through
// packages/setup/character-maps/index.mjs and check it under noUncheckedIndexedAccess, which the
// engine tsconfig rules out for math/ hot loops (a `!` on every index). Remove it once those
// projects stop checking it.
// All runtime geometry uses right-handed, Y-up coordinates and faces +Z.
export function normals(
  positions: ArrayLike<number>,
  triangles: ArrayLike<number>,
  out: Float32Array = new Float32Array(positions.length),
): Float32Array {
  out.fill(0)
  for (let k = 0; k < triangles.length; k += 3) {
    const i = 3 * triangles[k],
      j = 3 * triangles[k + 1],
      l = 3 * triangles[k + 2]
    const ax = positions[j] - positions[i],
      ay = positions[j + 1] - positions[i + 1],
      az = positions[j + 2] - positions[i + 2]
    const bx = positions[l] - positions[i],
      by = positions[l + 1] - positions[i + 1],
      bz = positions[l + 2] - positions[i + 2]
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx
    out[i] += x
    out[i + 1] += y
    out[i + 2] += z
    out[j] += x
    out[j + 1] += y
    out[j + 2] += z
    out[l] += x
    out[l + 1] += y
    out[l + 2] += z
  }
  for (let i = 0; i < out.length; i += 3) {
    const x = out[i],
      y = out[i + 1],
      z = out[i + 2]
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
    out[i] *= inv
    out[i + 1] *= inv
    out[i + 2] *= inv
  }
  return out
}
export function expand(
  src: ArrayLike<number>,
  map: ArrayLike<number>,
  out: Float32Array = new Float32Array(map.length * 3),
): Float32Array {
  for (let i = 0, j = 0; i < map.length; i++, j += 3) {
    const k = 3 * map[i]
    out[j] = src[k]
    out[j + 1] = src[k + 1]
    out[j + 2] = src[k + 2]
  }
  return out
}
export function extent(pos: ArrayLike<number>, axis = 1): [number, number] {
  let lo = Infinity,
    hi = -Infinity
  for (let i = axis; i < pos.length; i += 3) {
    if (pos[i] < lo) lo = pos[i]
    if (pos[i] > hi) hi = pos[i]
  }
  return [lo, hi]
}
export function topology(n: number, triangles: ArrayLike<number>): {offsets: Uint32Array; neighbors: Uint32Array} {
  // Two neighbors per incident face, kept in winding order.
  const offsets = new Uint32Array(n + 1)
  for (let k = 0; k < triangles.length; k++) offsets[triangles[k] + 1] += 2
  for (let i = 1; i <= n; i++) offsets[i] += offsets[i - 1]
  const neighbors = new Uint32Array(offsets[n]),
    cursor = offsets.slice()
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i],
      b = triangles[i + 1],
      c = triangles[i + 2]
    neighbors[cursor[a]++] = b
    neighbors[cursor[a]++] = c
    neighbors[cursor[b]++] = c
    neighbors[cursor[b]++] = a
    neighbors[cursor[c]++] = a
    neighbors[cursor[c]++] = b
  }
  return {offsets, neighbors}
}
export function applySkin4(data: {
  jointIds: ArrayLike<number>
  weights: ArrayLike<number>
  offsets: ArrayLike<number>
  baseIndex: ArrayLike<number>
}): {skinIndices: Uint16Array; skinWeights: Float32Array} {
  const {jointIds, weights, offsets, baseIndex} = data
  const skinIndices = new Uint16Array(4 * baseIndex.length),
    skinWeights = new Float32Array(skinIndices.length)
  for (let i = 0; i < baseIndex.length; i++) {
    const v = baseIndex[i],
      start = offsets[v],
      end = Math.min(start + 4, offsets[v + 1])
    let sum = 0
    for (let q = start; q < end; q++) sum += weights[q]
    for (let q = start; q < end; q++) {
      const k = i * 4 + (q - start)
      skinIndices[k] = jointIds[q]
      skinWeights[k] = weights[q] / sum
    }
  }
  return {skinIndices, skinWeights}
}
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
export function smooth(a: number, b: number, x: number): number {
  const u = clamp((x - a) / (b - a), 0, 1)
  return u * u * (3 - 2 * u)
}
