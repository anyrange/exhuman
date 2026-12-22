// A shape fit can squeeze the two sides of an existing narrow fold into
// each other. Filter the fitted displacement in anchor space so both sides
// follow the local fit together, preserving the original crease topology.
import {normals, smooth} from '../math/mesh.ts'
import type {RestShape} from '../types/frame.ts'
import type {CleanupOptions, PoseBody} from '../types/posing.ts'

export function createBindCleanup(
  data: Pick<PoseBody, 'anchor' | 'triangles'>,
): (rest: RestShape, options?: CleanupOptions) => RestShape {
  const a = data.anchor
  const patches: [i: number, w: number][] = [],
    inner: [i: number, s: number, w: number][] = []
  for (let i = 0; i < a.length; i += 3) {
    const x = Math.abs(a[i]),
      y = a[i + 1],
      z = a[i + 2],
      s = Math.sign(a[i])
    if (y > 0.61 && y < 0.818 && x < 0.058 && s)
      inner.push([i, s, smooth(0.818, 0.78, y) * smooth(0.61, 0.675, y) * smooth(0.0001, 0.002, x)])
    let w = 0
    if (y < 0.048 && z > 0.13 && x > 0.15) {
      w =
        smooth(0.132, 0.154, z) *
        smooth(0.2, 0.175, z) *
        smooth(0.034, 0.016, y) *
        smooth(0.021, 0.005, Math.abs(x - 0.187 - 0.32 * (z - 0.162)))
    } else if (y > 1.2 && y < 1.342 && x > 0.116 && x < 0.252) {
      w =
        smooth(0.046, 0.014, Math.abs(x - 0.18)) *
        smooth(0.069, 0.044, Math.abs(z + 0.03)) *
        smooth(0.058, 0.023, Math.abs(y - 1.264))
    }
    if (w > 0) patches.push([i, w])
  }
  const kernels = patches.map(([i, w]) => {
    const ids: number[] = [],
      weights: number[] = [],
      r = a[i + 1] > 0.1 ? 0.024 : 0.01
    let sum = 0
    for (const [j] of patches) {
      const d = ((a[i] - a[j]) ** 2 + (a[i + 1] - a[j + 1]) ** 2 + (a[i + 2] - a[j + 2]) ** 2) / (r * r)
      if (d >= 1) continue
      ids.push(j)
      weights.push((1 - d) ** 3)
      sum += weights.at(-1)!
    }
    return {i, w, ids: Uint32Array.from(ids), weights: Float32Array.from(weights, v => v / sum)}
  })
  // Compare two opposing points at each of the template folds. Leave a
  // well-resolved gap alone, including the neutral and slender upper arm.
  const landmark = (s: number, x: number, y: number, z: number) => {
    let nearest = Infinity,
      idx = 0
    for (let i = 0; i < a.length; i += 3) {
      const d = (a[i] - s * x) ** 2 + (a[i + 1] - y) ** 2 + (a[i + 2] - z) ** 2
      if (d < nearest) {
        idx = i
        nearest = d
      }
    }
    return idx
  }
  const stamps = [1, -1].map(s => [
    landmark(s, 0.1821, 1.257, -0.037),
    landmark(s, 0.1788, 1.255, -0.034),
    landmark(s, 0.187, 0.007, 0.1625),
    landmark(s, 0.186, 0.008, 0.1624),
  ])
  return function clean(rest: RestShape, {sectionFolds = false}: CleanupOptions = {}): RestShape {
    const src = rest.positions,
      p = src.slice()
    const pressure = stamps.map(([a, b, c, d], side) => {
      const s = side ? -1 : 1
      return [smooth(0.003, 0.001, s * (src[a] - src[b])), smooth(0.0011, 0.0004, s * (src[c] - src[d]))]
    })
    for (const [i, s, w] of inner) {
      const x = s * p[i]
      if (x < 0.004) p[i] += w * s * 0.0004 * Math.log1p(Math.exp(Math.min(80, (0.0006 - x) * 2500)))
    }
    for (const {i, w, ids, weights} of kernels) {
      // A custom section fit can reverse a fold vertically without reducing
      // the lateral gap. Share the 3D local displacement through its crest.
      const crease =
        sectionFolds && a[i + 1] > 1.2
          ? smooth(0.033, 0.012, Math.abs(Math.abs(a[i]) - 0.18)) * smooth(0.043, 0.017, Math.abs(a[i + 1] - 1.265))
          : 0
      const pressureWeight = w * Math.max(crease, pressure[+(a[i] < 0)][+(a[i + 1] < 0.1)])
      if (!pressureWeight) continue
      let x = 0,
        y = 0,
        z = 0
      for (let a0 = 0; a0 < ids.length; a0++) {
        const k = ids[a0],
          b = weights[a0]
        x += (src[k] - a[k]) * b
        y += (src[k + 1] - a[k + 1]) * b
        z += (src[k + 2] - a[k + 2]) * b
      }
      p[i] += (a[i] - src[i] + x) * pressureWeight
      if (crease) p[i + 1] += (a[i + 1] - src[i + 1] + y) * w * crease
      p[i + 2] += (a[i + 2] - src[i + 2] + z) * pressureWeight
    }
    return {...rest, positions: p, normals: normals(p, data.triangles)}
  }
}
