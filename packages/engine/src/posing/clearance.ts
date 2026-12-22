// Fast, pose-dependent soft tissue contact for the fixed DNA topology.
// All patch coordinates use the canonical material domain. Joint motion,
// local compression and the collision plane come from the current fit.
import {smooth, topology} from '../math/mesh.ts'
import type {Topology} from '../types/geometry.ts'
import type {Clearance, ClearanceFlex, ClearanceFold, ClearanceGap, ClearanceSample, PoseBody} from '../types/posing.ts'

const band = (x: number, a: number, b: number, c: number, d: number): number => smooth(a, b, x) * smooth(d, c, x)
export function createClearance(data: Pick<PoseBody, 'anchor' | 'triangles' | 'jointNames' | 'topology'>): Clearance {
  const a = data.anchor
  const {offsets, neighbors}: Topology = data.topology ?? topology(a.length / 3, data.triangles)
  const joint = Object.fromEntries(data.jointNames.map((k, i) => [k, i]))
  const arms: number[][] = [[], []],
    sides: number[][] = [[], []],
    fold: ClearanceFold[][] = [[], []],
    flex: ClearanceFlex[] = [],
    bend: ClearanceSample[] = [],
    inner: ClearanceGap[] = []
  const seg = ['_l', '_r'].map(tag => ({
    arm: joint['upperarm' + tag],
    thigh: joint['thigh' + tag],
    calf: joint['calf' + tag],
  }))
  for (let i = 0; i < a.length; i += 3) {
    const x = Math.abs(a[i]),
      y = a[i + 1],
      z = a[i + 2],
      h = +(a[i] < 0)
    if (x > 0.245 && y < 1.162) arms[h].push(i)
    if (x > 0.095 && x < 0.21 && y > 0.625 && y < 1.162) sides[h].push(i)
    if (y > 0.97 && y < 1.38 && x > 0.05 && x < 0.42) {
      const t = x - 0.18 - 0.16 * Math.max(0, 1.244 - y)
      const w =
        band(y, 1.01, 1.095, 1.312, 1.365) *
        band(z, -0.152, -0.101, 0.075, 0.117) *
        band(t, -0.118, -0.091, 0.147, 0.195)
      if (w > 0) {
        const patch = band(y, 1.061, 1.19, 1.307, 1.358) * band(t, -0.09, -0.027, 0.043, 0.126)
        const crest = band(y, 1.205, 1.243, 1.292, 1.335) * band(t, -0.047, -0.01, 0.012, 0.044)
        fold[h].push({
          i,
          crest,
          side: Math.sign(t),
          gap: 0.16 * t,
          height: Math.max(-0.2, Math.min(1.75, (1.257 - y) / 0.061)),
          pressure: w * band(z, -0.138, -0.093, 0.018, 0.067),
          weight: w * patch * (0.86 + 0.124 * crest),
        })
      }
    }
    if (y > 0.32 && y < 0.66) {
      const w = band(y, 0.367, 0.426, 0.532, 0.59) * smooth(0.002, -0.027, z)
      if (w > 0) bend.push({i, w, h})
    }
    if (y > 0.6 && y < 0.84 && x < 0.092 && x > 0.0001) {
      // Fitting every wall of the medial crease to a single plane crushes
      // the long, narrow faces at its apex. Preserve row spacing there by
      // sampling the radius from the anchor mesh's curved midline.
      const apex = 0.7797 + 2.45 * (z - 0.037) ** 2
      const radius = Math.hypot(x, 2 * (y - apex))
      const local = band(y, 0.751, 0.767, 0.79, 0.806) * band(z, -0.023, 0.008, 0.044, 0.09) * smooth(0.022, 0.011, x)
      const gap = 0.0008 + local * Math.max(0, Math.min(0.0042, 0.55 * radius - 0.00125))
      inner.push({i, h, gap, w: band(y, 0.6, 0.668, 0.78, 0.834) * smooth(0.0001, 0.002, x)})
    }
    if (y > 0.68 && y < 1 && x < 0.17) {
      const w = band(y, 0.696, 0.769, 0.889, 0.987) * smooth(0.155, 0.064, x) * smooth(-0.065, 0.006, z)
      if (w > 0)
        flex.push({
          i,
          w,
          h,
          crease: smooth(0.062, 0.022, x) * band(y, 0.69, 0.75, 0.805, 0.9) * smooth(0.149, 0.086, z),
        })
    }
  }
  const landmarks = [1, -1].map(s => {
    function closest(x: number, y: number, z: number): number {
      let d = Infinity,
        k = 0
      for (let i = 0; i < a.length; i += 3) {
        const ds = (a[i] - s * x) ** 2 + (a[i + 1] - y) ** 2 + (a[i + 2] - z) ** 2
        if (ds < d) {
          d = ds
          k = i
        }
      }
      return k
    }
    return [
      closest(0.179, 1.255, -0.034),
      closest(0.182, 1.257, -0.037),
      closest(0.162, 1.197, -0.03),
      closest(0.221, 1.195, -0.037),
    ]
  })
  const grid = new Float32Array(64 * 64)
  function placeArms(p: Float32Array, joints: Float32Array, angles: Float64Array): boolean {
    // Project the side wall into a sagittal height field. Small extra
    // abduction clears the hand and elbow on broader builds.
    let dirty = false
    for (let h = 0; h < 2; h++) {
      const {arm} = seg[h],
        s = h ? -1 : 1
      const a = 9 * arm + 4
      if (angles[a] < 0.07) continue
      const y0 = joints[3 * arm + 1],
        z0 = joints[3 * arm + 2]
      const key = (i: number) => Math.floor((p[i + 1] - y0) * 60 + 56) * 64 + Math.floor((p[i + 2] - z0) * 60 + 32)
      grid.fill(-1)
      for (const i of sides[h]) {
        const k = key(i)
        grid[k] = Math.max(grid[k], p[i] * s)
      }
      let correction = 0
      for (const i of arms[h]) {
        const dy = y0 - p[i + 1]
        if (dy < 0.245 || dy > 0.9 || Math.abs(p[i + 2] - z0) > 0.45) continue
        const k = key(i)
        const x = Math.max(
          grid[k],
          grid[k + 1] - 0.003,
          grid[k - 1] - 0.003,
          grid[k - 64] - 0.003,
          grid[k + 64] - 0.003,
        )
        correction = Math.max(correction, (x - s * p[i] + 0.006) / dy)
      }
      if (correction > 0.0001) {
        angles[a] -= Math.min(0.2, 1.08 * correction)
        dirty = true
      }
    }
    return dirty
  }
  const ids = new Int32Array(a.length / 3),
    weights = new Float32Array(ids.length),
    source = new Float32Array(a.length)
  let count = 0
  function add(i: number, w: number): void {
    if (w <= 0) return
    ids[count] = i
    weights[count] = w
    count++
  }
  // Screened Laplacian on the narrow fold only. Alternating sweep order
  // avoids a directional bias from the mesh's vertex numbering.
  function relax(p: Float32Array, passes: number): void {
    for (let k = 0; k < count; k++) {
      const i = ids[k]
      source[i] = p[i]
      source[i + 1] = p[i + 1]
      source[i + 2] = p[i + 2]
    }
    for (let it = 0; it < passes; it++) {
      for (let cursor = 0; cursor < count; cursor++) {
        const k = it & 1 ? count - cursor - 1 : cursor
        const i = ids[k],
          j = i / 3,
          w = weights[k],
          end = offsets[j + 1]
        let x = 0,
          y = 0,
          z = 0
        for (let q = offsets[j]; q < end; q++) {
          const b = 3 * neighbors[q]
          x += p[b]
          y += p[b + 1]
          z += p[b + 2]
        }
        const r = w / (end - offsets[j]),
          t = 1 - w
        p[i] = source[i] * t + x * r
        p[i + 1] = source[i + 1] * t + y * r
        p[i + 2] = source[i + 2] * t + z * r
      }
    }
  }
  function relief(p: Float32Array, palette: Float64Array, angles: Float64Array): void {
    count = 0
    const b = 12 * joint.spine_04
    for (let h = 0; h < 2; h++) {
      const s = h ? -1 : 1
      const u = palette[b] * s,
        v = palette[b + 4] * s,
        w = palette[b + 8] * s
      const project = (i: number) => p[i] * u + p[i + 1] * v + p[i + 2] * w
      // The fold follows the local frame of the upper spine. Two opposing
      // landmark pairs define its center line at the apex and lower border.
      const [c, d, e, f] = landmarks[h]
      const apex = (project(c) + project(d)) * 0.5
      const low = (project(e) + project(f)) * 0.5
      const adduction = angles[9 * seg[h].arm + 4]
      const active = smooth(0.001, 0.084, adduction)
      const gapAtFold = project(d) - project(c)
      const crossing = smooth(0.008, -0.001, gapAtFold) * active
      const rootPressure = smooth(0.012, 0.005, gapAtFold) * active
      const forward = smooth(-0.47, -0.91, angles[9 * seg[h].arm + 5])
      if (Math.max(rootPressure, forward) === 0) continue
      for (const {i, side, height, gap, pressure, weight, crest} of fold[h]) {
        const center = apex + height * (low - apex)
        const depth = (center + gap - project(i)) * side
        const delta = side * pressure * crossing * 0.002 * Math.log1p(Math.exp(Math.min(40, depth / 0.002)))
        p[i] += u * delta
        p[i + 1] += v * delta
        p[i + 2] += w * delta
        add(i, weight * Math.max(crossing, forward, crest * rootPressure))
      }
    }
    const knee = seg.map(({calf}) => smooth(0.81, 1.24, Math.abs(angles[9 * calf + 5])))
    for (const {i, w, h} of bend) add(i, 0.991 * w * knee[h])
    const flexion = seg.map(({thigh}) => Math.abs(angles[9 * thigh + 5]) + Math.abs(angles[9 * thigh + 4]))
    const factor = smooth(0.008, 0.048, Math.max(...flexion))
    const wide = smooth(0.056, 0.246, Math.max(...flexion))
    for (const {i, w, crease} of flex) add(i, 0.989 * w * (wide + crease * (factor - wide)))
    relax(p, 19)
    if (factor) {
      const b = 12 * joint.pelvis
      const u = palette[b],
        v = palette[b + 4],
        w = palette[b + 8]
      for (const {i, w: m, h, gap} of inner) {
        const x = (p[i] - palette[b + 3]) * u + (p[i + 1] - palette[b + 7]) * v + (p[i + 2] - palette[b + 11]) * w
        const s = h ? -1 : 1
        if (s * x < gap + 0.0052) {
          const d =
            m *
            factor *
            s *
            smooth(0.659, 0.733, a[i + 1]) *
            0.001 *
            Math.log1p(Math.exp(Math.min(40, (gap - s * x) * 1e3)))
          p[i] += d * u
          p[i + 1] += d * v
          p[i + 2] += d * w
        }
      }
    }
  }
  return {placeArms, relief}
}
