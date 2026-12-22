import {Vector3} from 'three'
import {clamp, smooth} from '../math/mesh.ts'
import {regionSettings} from './breasts.ts'
import {makeCage, settleCages} from './soft-body.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {TissuePhysics, TissueSettings} from '../types/state.ts'
import type {Cage, CageBindingCache, GlutePatch, SculptedRest, TissueControlRow} from '../types/epic.ts'

export const gluteControls = (
  [
    ['size', 'Size', -30, 40, '%', 'Add depth and breadth around the existing centers.'],
    ['projection', 'Projection', -16, 25, 'mm', 'Change rear depth without widening the hips.'],
    ['roundness', 'Roundness', -100, 100, '%', 'Curve the middle of the side profile without widening the hips.'],
    ['spread', 'Fullness position', -100, 100, '%', 'Transfer fullness from the center toward the outer hip.'],
    ['turn', 'Lower arc', -100, 100, '%', 'Move the lower fullness outward independently of the upper half.'],
    ['width', 'Hip width', -14, 14, 'mm', 'Change the outer silhouette on each side.'],
    ['high', 'High hip', -12, 12, 'mm', 'Fill or taper the upper curve below the waist.'],
    ['dip', 'Hip dip', -12, 12, 'mm', 'Blend the transition from the pelvis to the outer thigh.'],
    ['upper', 'Upper fullness', -100, 100, '%', 'Shape the slope below the lower back.'],
    ['lower', 'Lower fullness', -100, 100, '%', 'Shape the surface above the thigh.'],
    ['lift', 'Lift', -15, 18, 'mm', 'Raise or lower the rear volume around its attachment.'],
    ['transition', 'Inner thigh', 0, 12, 'mm', 'Taper the inside of each upper thigh under the fold.'],
    ['adductor', 'Thigh fullness', 0, 16, 'mm', 'Fill the inner thigh below the hem while preserving the leg joints.'],
    ['fold', 'Fold definition', -100, 100, '%', 'Sharpen or soften the inner crease into the thigh.'],
    ['gravity', 'Gravity', -100, 100, '%', 'Change downward loading. Negative values give more support.'],
  ] as TissueControlRow[]
).map(([id, label, min, max, unit, tip]) => ({id, label, min, max, unit, tip, step: unit === 'mm' ? 0.5 : 1}))
export const gluteSettings = (input: TissueSettings | null | undefined): TissueSettings | null =>
  regionSettings(input, gluteControls)
const bell = (v: number, width: number): number => Math.exp(-((v / width) ** 2))
const cache = new WeakMap<EpicArchive, GlutePatch[]>()

// Material coordinates on the unposed mesh. The lower attachment runs
// down and out, then fades before reaching the side of the thigh.
function patches(body: EpicArchive): GlutePatch[] {
  if (cache.has(body)) return cache.get(body)!
  const a = body.anchor
  const result = [1, -1].map<GlutePatch>(sign => {
    const points = [],
      mobile = []
    let center!: number,
      best = Infinity
    for (let i = 0; i < a.length; i += 3) {
      const x = sign * a[i] * 1000,
        y = a[i + 1] * 1000,
        z = a[i + 2] * 1000
      if (x <= 0 || x >= 215 || y <= 455 || y >= 1070 || z >= 102) continue
      const rear = smooth(12, -69, z) * smooth(0, 41, x) * smooth(184, 131, x)
      const side = smooth(94, 181, x) * smooth(102, 46, z)
      const crease = 790 - 22 * smooth(16, 95, x)
      const base = rear * smooth(crease - 30, crease + 60, y) * smooth(1060, 911, y)
      const edge = base * smooth(0, 58, x) * smooth(crease, crease + 57, y)
      const u = (x - 93) / 89,
        h = (y - 865) / 110
      if (edge > 0) mobile.push({i, edge, u, h})
      const d = u * u + h * h + ((z + 105) / 90) ** 2
      if (d < best) {
        best = d
        center = i
      }
      const outer = side * smooth(640, 785, y) * smooth(990, 840, y)
      const high = side * bell(y - 985, 41) * smooth(1070, 1020, y)
      const dip = side * bell(y - 917, 48) * smooth(1070, 1000, y)
      const fold = rear * bell(y - crease, 22) * smooth(127, 39, x)

      const transition =
        smooth(0, 5, x) * smooth(83, 16, x) * bell(y - 752, 40) * smooth(640, 694, y) * smooth(96, 56, z)
      const adductor = smooth(455, 581, y) * smooth(703, 593, y) * smooth(106, 36, x) * smooth(100, 52, z)
      // A signed pair of lobes moves the peak without pulling vertices
      // across the cleft. The lower arc has its own redistribution.
      const lateral = bell(x - 125, 49) - bell(x - 43, 43)
      if (!base && !outer && !high && !dip && !fold && !transition && !adductor) continue
      // Concentrate depth at the crown and taper the shoulders of the
      // arc. A broad projection alone also pushes both slopes outward.
      const roundness = 0.12 * bell(y - 867, 61) - 0.04 * bell(y - 867, 109)
      points.push({
        i,
        base,
        roundness,
        outer,
        high,
        dip,
        fold,
        lateral,
        transition,
        adductor,
        upper: bell(y - 938, 53),
        lower: bell(y - 808, 50),
        core: bell(y - 860, 104),
      })
    }
    return {points, mobile, sign, center, side: sign > 0 ? 'left' : 'right'}
  })
  cache.set(body, result)
  return result
}

function gluteCage(
  p: Float32Array,
  base: Float32Array,
  {sign, side, center, mobile}: GlutePatch,
  settings: TissueSettings,
  bindings: CageBindingCache | undefined,
): Cage {
  const cfg = settings.physics as TissuePhysics,
    edit = settings[side] || {}
  const apex = new Vector3().fromArray(p, center)
  const normal = new Vector3(0.22 * sign, 0, -0.975).normalize()
  const tangent = new Vector3(-normal.z * sign, 0, 0.22).normalize()
  const scale = clamp(Math.abs(base[center]) / 0.08, 0.8, 1.24)
  const growth = base[center + 2] - apex.z
  return makeCage(
    {
      apex,
      normal,
      tangent,
      points: mobile,
      sign,
      width: clamp(0.076 * scale + (edit.width || 0) * 0.0005 + (edit.size || 0) * 0.00023, 0.05, 0.1),
      height: 0.095 * scale,
      depth: clamp(0.062 * scale + growth, 0.036, 0.107),
      preload: clamp(0.65 - 7 * growth, 0.32, 0.8),
      lowerSupport: 1550,
      limit: 0.023,
      mu: 1550 * Math.pow(5, (cfg.firmness - 50) / 50),
      damping: 8 + 0.38 * cfg.damping,
      support: cfg.support * 0.01,
      gravity: 9.81 * (1 + 0.008 * (edit.gravity || 0)),
    },
    bindings,
  )
}

export function shapeGlutes(
  body: EpicArchive,
  rest: SculptedRest,
  input: TissueSettings | null | undefined,
  bindings?: CageBindingCache,
): SculptedRest {
  const settings = gluteSettings(input)
  if (!settings) return rest
  const physics = settings.physics && settings.physics.enabled !== false
  const p = rest.positions.slice(),
    regions = patches(body)
  for (const {side, sign, points} of regions) {
    if (!settings[side]) continue
    const {
      size = 0,
      projection = 0,
      roundness = 0,
      width = 0,
      high = 0,
      dip = 0,
      spread = 0,
      turn = 0,
      upper = 0,
      lower = 0,
      lift = 0,
      fold = 0,
      transition = 0,
      adductor = 0,
      gravity = 0,
    } = settings[side]
    for (const pt of points) {
      const {i, base, core} = pt
      const lateral = pt.outer * (width + 0.17 * size) + pt.high * high + pt.dip * dip + pt.transition * transition
      // Leave clearance across the medial plane on narrower skeletons.
      const room = Math.max(0, sign * p[i] * 1000 - 4)
      p[i] += sign * 0.001 * (lateral - Math.min(room * 0.75, pt.adductor * adductor))
      p[i + 1] += 0.001 * base * (lift - (physics ? 0 : 0.09 * gravity))
      const shift = pt.lateral * (0.11 * spread * core + 0.092 * turn * pt.lower)
      const depth =
        base *
        ((0.51 * size + projection) * core +
          roundness * pt.roundness +
          shift +
          0.15 * upper * pt.upper +
          0.13 * lower * pt.lower)
      p[i + 2] -= 0.001 * (42 * Math.tanh(depth / 42) - 0.065 * fold * pt.fold)
    }
  }
  const gluteCages = physics
    ? settleCages(
        p,
        regions.map(r => gluteCage(p, rest.positions, r, settings, bindings)),
      )
    : null
  return {...rest, positions: p, gluteCages}
}
