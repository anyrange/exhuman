import {makeFit, basis} from '../skirt/fit.ts'
import {
  sin,
  cos,
  min,
  max,
  abs,
  tau,
  clamp,
  smooth,
  mix,
  grid,
  finish,
  draw,
  release,
  mode,
  colors,
  tint,
  textile,
} from './core.ts'
import type {Mesh} from 'three'
import type {SkirtFrame} from '../types/survey.ts'
import type {SatinRow, WardrobeBody, WardrobeFrame, WardrobeLook} from '../types/conform.ts'

const columns = 216,
  width = columns + 1
// The broad bias-cut panels relax into soft flutes. Their curved hem carries a
// woven scalloped guard, two narrow cords and a turned-under binding.
const rows: SatinRow[] = []
function mm(mm: number, h = 0, t = 0, value = 1): void {
  rows.push({mm, h: h * 0.001, t, value})
}
mm(0, 0, 0, 0.44)
mm(0.7, 1)
mm(2, 1.8, 0.12, 1.08)
mm(4, 1.4)
mm(6, 1.1, 0.11)
mm(7, 1.3, 0.67)
mm(8, 1.1, 0.2)
mm(10, 1.2)
mm(24, 2, 0, 0.95)
mm(35, 1.7)
mm(37, 1, 0.18)
mm(38, 1.3, 0.49)
mm(39, 1, 0.18)
mm(40, 1)
mm(42, 1.2)
mm(44, 0, 0, 0.52)
for (let j = 0; j < 48; j++) rows.push({f: j / 48, h: 0, t: 0, value: 1})
mm(-63)
mm(-48)
mm(-43, 0.25, 0.1)
mm(-42, 0.39, 0.47)
mm(-40, 0.28, 0.105)
for (let i = 0; i <= 12; i++) rows.push({mm: -39 + i * 2.1, h: 0.0002, t: 0.028, value: 0.93, embroidery: i / 12})
mm(-12, 0.33, 0.17)
mm(-11, 0.4, 0.68)
mm(-10, 0.35, 0.66)
mm(-9, 0.21, 0.1)
mm(-7, 0.14)
mm(-5, 0.21)
mm(-4, 0.49, 0.15, 1.2)
mm(-2, 0.67, 0, 1)
mm(-0.1, 0, 0, 0.47)

export function createSatin(body: WardrobeBody) {
  const bones = Object.fromEntries(body.jointNames.map((n, i) => [n, i]))
  const fit = makeFit(body, bones, true),
    axes = basis()
  const geometry = grid(width, rows.length)
  const mat = textile('Satin jacquard', 34, 24, true)
  const mesh = draw('Fluted satin skirt', geometry, mat)
  const {position: p, color, uv, skinIndex: id, skinWeight: w} = geometry.attributes
  function update(m: WardrobeFrame, look: WardrobeLook): Mesh {
    mode(mat, look.shade)
    const {base, trim} = colors(look, 'bottom')
    const length = clamp(0.5 + (look.bottomLength || 0) * 0.005) * 2 - 1
    const ease = clamp(0.5 + (look.bottomFit || 0) * 0.005) * 2 - 1
    const profile = fit.update(m as SkirtFrame, length, ease)
    const {span, scale} = profile
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j],
        s = row.mm!
      const t =
        row.f !== undefined
          ? (0.046 * scale + row.f * (span - 0.109 * scale)) / span
          : s > 0
            ? (s * 0.001 * scale) / span
            : s < 0
              ? 1 + (s * 0.001 * scale) / span
              : 0
      const lower = smooth(0.07, 0.98, t),
        wrinkle = smooth(0.05, 0.37, t)
      const spine = 0.84 * (1 - smooth(0.015, 0.31, t)),
        leg = 0.84 * smooth(0.11, 0.72, t),
        calf = 0.74 * smooth(0.57, 1, t) * smooth(-0.94, 0.37, length)
      for (let i = 0; i <= columns; i++) {
        const k = j * width + i,
          a = (tau * i) / columns
        const sweep = 0.073 * sin(3 * a + 2.15 * t) + 0.032 * cos(7 * a - t)
        const theta = a + sweep * lower
        const phase = 13 * a + 0.84 * sin(3 * a - 1.27 * t) + 0.32 * sin(5 * a + 2.88 * t)
        const wave = 0.5 + 0.5 * cos(phase)
        const roll = clamp(0.79 * wave + 0.17 * sin(7 * a - 1.5 * t) + 0.14 * cos(3 * a + 1.1 * t) + 0.12)
        const fold = wrinkle * (0.078 + 0.91 * lower) * (0.08 + 0.91 * roll)
        const level =
          t + ((0.014 * sin(3 * a + 0.21) + 0.009 * cos(6 * a + 0.45) - 0.008 * wave) * lower * lower * scale) / span
        const r = fit.radial(level, theta, fold) + row.h * scale
        const {x, z, o} = profile.frame(level, axes)
        const dx = r * sin(theta),
          dz = r * cos(theta)
        p.setXYZ(k, o.x + x.x * dx + z.x * dz, o.y + x.y * dx + z.y * dz, o.z + x.z * dx + z.z * dz)
        const left = smooth(-0.42, 0.42, sin(theta))
        const thigh = leg * (1 - calf)
        // Four influences spread symmetrically at the front and rear seam.
        if (calf > 0) {
          id.setXYZW(k, bones.pelvis, bones.thigh_l, bones.thigh_r, left > 0.5 ? bones.calf_l : bones.calf_r)
          const ankle = leg * calf * abs(2 * left - 1)
          w.setXYZW(k, 1 - leg, (leg - ankle) * left, (leg - ankle) * (1 - left), ankle)
        } else {
          id.setXYZW(k, bones.pelvis, bones.spine_03, bones.thigh_l, bones.thigh_r)
          w.setXYZW(k, 1 - spine - leg, spine, thigh * left, thigh * (1 - left))
        }
        let tape = row.t
        if (row.embroidery !== undefined) {
          const ribbon = 0.5 + 0.34 * sin(18 * a + 0.42)
          const petal = 0.5 - 0.34 * sin(18 * a + 0.42)
          tape +=
            0.37 * smooth(0.13, 0.028, abs(row.embroidery - ribbon)) +
            0.15 * smooth(0.115, 0.03, abs(row.embroidery - petal))
        }
        const shade = 1 - lower * (1 - roll) * 0.39 + 0.09 * wrinkle * cos(phase + 0.32)
        tint(color, k, base, trim, clamp(tape), row.value * shade)
        uv.setXY(k, i / columns, 1 - t)
      }
    }
    finish(geometry, width)
    return mesh
  }
  return {
    update,
    dispose() {
      release(mesh)
    },
  }
}
