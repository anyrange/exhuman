// Small additive anatomical refinements in the fitted bind pose. All weights
// live in the original neutral coordinates and therefore survive reposing.
import {shinGain, shinDisplacement} from './shin.ts'
import {armSections} from './refine.ts'
import {applyDefinition} from './definition.ts'
import {smooth, clamp, normals} from '../math/mesh.ts'
import {tapeSamples, readMeasures} from './tapes.ts'
import {silhouette} from './silhouette.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {SculptAmounts, SculptedRest} from '../types/epic.ts'
export const localControls = [
  ['contour', 'Reference contour', 0, 100],
  ['shinDefinition', 'Shin definition', 0, 100],
  ['ankles', 'Ankle width'],
  ['feet', 'Foot width'],
  ['length', 'Foot length'],
  ['instep', 'Instep'],
  ['head', 'Head size'],
  ['taper', 'Waist taper'],
  ['deltoid', 'Shoulder cap'],
  ['armProfile', 'Upper arm profile'],
  ['forearmProfile', 'Forearm profile'],
  ['posture', 'Upper back'],
  ['abdomen', 'Abdomen'],
  ['hands', 'Hand size'],
]
const cubic = (values: NumericArray, x: number): number => {
  const i = Math.floor(x),
    u = x - i
  const a = values[i - 1] || 0,
    b = values[i] || 0,
    c = values[i + 1] || 0,
    d = values[i + 2] || 0
  return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (-a + 3 * b - 3 * c + d)))
}
export function legCoordinates(data: EpicArchive): Float32Array {
  // Find the medial axis of the neutral shin and thigh in 1 cm sections.
  const p = data.anchor,
    N = 82
  const rows = Array.from({length: N}, (_, i) => ({y: i, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity}))
  for (let i = 0; i < data.triangles.length; i += 3) {
    const a = 3 * data.triangles[i]
    if (p[a + 1] > 0.89 || p[a] < 0) continue
    for (let q = 0; q < 3; q++) {
      const j = 3 * data.triangles[i + q],
        k = 3 * data.triangles[i + ((q + 1) % 3)]
      const lo = p[j + 1] * 100,
        hi = p[k + 1] * 100
      for (let h = Math.max(0, Math.ceil(lo)); h < hi && h < N; h++) {
        const u = (h - lo) / (hi - lo),
          x = p[j] + (p[k] - p[j]) * u,
          z = p[j + 2] + (p[k + 2] - p[j + 2]) * u
        if (x < 0) continue
        const r = rows[h]
        r.x0 = Math.min(x, r.x0)
        r.x1 = Math.max(x, r.x1)
        r.z0 = Math.min(z, r.z0)
        r.z1 = Math.max(z, r.z1)
      }
    }
  }
  const axis = new Float32Array(data.vertexCount * 2)
  for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
    const h = clamp(100 * p[i + 1], 2, 79.9),
      a = rows[Math.floor(h)],
      b = rows[Math.ceil(h)]
    const u = h - Math.floor(h)
    const t = (k: 'x0' | 'x1' | 'z0' | 'z1'): number => a[k] * (1 - u) + b[k] * u
    axis[j] = clamp((2 * Math.abs(p[i]) - t('x0') - t('x1')) / (t('x1') - t('x0')), -1, 1)
    axis[j + 1] = clamp((2 * p[i + 2] - t('z0') - t('z1')) / (t('z1') - t('z0')), -1, 1)
  }
  return axis
}
const bell = (v: number, c: number, w: number): number => Math.exp(-(((v - c) / w) ** 2))
export function createSculptor(
  data: EpicArchive,
): (
  rest: SculptedRest,
  detail?: SculptAmounts,
  testProfile?: NumericArray | null,
  remeasure?: boolean,
) => SculptedRest {
  const axis = legCoordinates(data),
    anchor = data.anchor
  const ids = ['foot_l', 'foot_r', 'hand_l', 'hand_r', 'head'].map(name => data.jointNames.indexOf(name) * 3)
  const factors = new Float32Array(data.vertexCount)
  for (let i = 0; i < factors.length; i++) factors[i] = cubic(silhouette, anchor[3 * i + 1] * 50)
  return function refine(
    rest: SculptedRest,
    detail: SculptAmounts = {},
    testProfile: NumericArray | null = null,
    remeasure = true,
  ): SculptedRest {
    if (!testProfile && !Object.values(detail).some(v => v)) return rest
    const p = rest.positions.slice(),
      joints = rest.joints.slice()
    const shape = (detail.contour || 0) * 0.01,
      ankles = (detail.ankles || 0) * 0.01
    const width = (detail.feet || 0) * 0.002,
      length = (detail.length || 0) * 0.0018,
      instep = (detail.instep || 0) * 0.01
    const head = (detail.head || 0) * 0.0012,
      hands = (detail.hands || 0) * 0.0018,
      taper = (detail.taper || 0) * 0.01,
      deltoid = (detail.deltoid || 0) * 0.01
    const post = (detail.posture || 0) * 0.01,
      abd = (detail.abdomen || 0) * 0.01
    const shin = shinGain(detail)
    const origin = rest.joints
    function resize(a: Float32Array, i: number, side: number, k: number, w: number): void {
      let j = ids[k + side]
      for (let c = 0; c < 3; c++) a[i + c] += (a[i + c] - origin[j + c]) * w
    }
    const foot = (a: Float32Array, i: number, side: number, mask: number): void => {
      const j = ids[side]
      const z = a[i + 2] - origin[j + 2],
        x = a[i] - origin[j] - (side ? -1 : 1) * z * 0.15
      a[i] += x * width * mask
      a[i + 2] += z * length * mask
      a[i + 1] += instep * 0.009 * mask * bell(z, 0.074, 0.054) * smooth(0.005, 0.038, a[i + 1])
    }
    for (let i = 0, k = 0; i < p.length; i += 3, k++) {
      const y = anchor[i + 1],
        x = Math.abs(anchor[i]),
        z = anchor[i + 2],
        side = anchor[i] < 0 ? 1 : 0
      if (y < 0.8) {
        const profile = testProfile ? cubic(testProfile, y * 50) : factors[k] * shape
        const ankle = ankles * bell(y, 0.117, 0.074) * smooth(0.025, 0.085, y)
        const dx = (profile * 0.001 + ankle * 0.0065) * smooth(0.796, 0.74, y)
        p[i] += dx * axis[2 * k] * (side ? -1 : 1)
        p[i + 2] += (ankle * 0.005 + profile * 0.00022) * axis[2 * k + 1]
        if (shin && y > 0.11 && y < 0.43) {
          const u = axis[2 * k],
            v = axis[2 * k + 1]
          const shift = shinDisplacement(y, u, v, shin) / Math.max(0.8, Math.hypot(u, v))
          p[i] += shift * u * (side ? -1 : 1)
          p[i + 2] += shift * v
        }
        if (y < 0.14 && (width || length || instep)) foot(p, i, side, smooth(0.14, 0.04, y))
      } else if (y > 1.39 && head) resize(p, i, 0, 4, head * data.regions.head[k])
      else if (x > 0.375 && hands) resize(p, i, side, 2, hands * data.regions.hand[k])
      if (post && x < 0.21 && z < 0.02 && y > 1.03 && y < 1.52) {
        p[i + 2] += post * 0.033 * bell(y, 1.343, 0.105) * smooth(-0.016, -0.081, z) * smooth(0.194, 0.085, x)
      }
      if (abd && y > 0.805 && y < 1.18 && x < 0.16 && z > 0.04) {
        p[i + 2] += abd * 0.027 * bell(y, 0.961, 0.092) * smooth(0.148, 0.053, x) * smooth(0.047, 0.124, z)
      }
      if (taper && x < 0.25 && y > 0.83 && y < 1.27) {
        const w = bell(y, 1.072, 0.083) * taper
        p[i] *= 1 - w * 0.095
        p[i + 2] *= 1 - w * 0.07
      }
      if (deltoid && y > 1.1 && y < 1.48 && x > 0.098) {
        const w = bell(y, 1.352, 0.054) * bell(x, 0.203, 0.051) * deltoid
        p[i] += (side ? -1 : 1) * 0.015 * w
        p[i + 1] += 0.004 * w
      }
    }
    for (let j = 1; j < data.jointNames.length; j++) {
      const x = origin[3 * j],
        side = x < 0 ? 1 : 0
      if (Math.abs(x) > 0.34 && hands) resize(joints, 3 * j, side, 2, hands * smooth(0.36, 0.445, Math.abs(x)))
      if (origin[3 * j + 1] < 0.145 && (width || length || instep))
        foot(joints, 3 * j, side, smooth(0.14, 0.04, origin[3 * j + 1]))
    }
    armSections(data, rest, detail, p, joints)
    const definitionNormals = applyDefinition(data, p, detail)
    if (!remeasure) return {...rest, positions: p, joints}
    const n = normals(p, data.triangles)
    const cm = Float32Array.from(p, v => 100 * v)
    const samples = tapeSamples(data, cm, n),
      values = readMeasures(data, samples, cm, rest.raw)
    return {...rest, positions: p, joints, normals: n, samples, values, definitionNormals: definitionNormals ?? n}
  }
}
