import {jewelry} from './definitions.ts'
import {back, mandrelRadius as R} from '../content/accessories.ts'
import type {AccessoryDesign} from '../types/garments.ts'
import type {JewelrySweep, StripPath, StripSink} from '../types/wardrobe.ts'

// The same unrolled strips drive mesh generation, previews and contact shadows.
export function jewelryPattern({bands, paths}: Pick<AccessoryDesign, 'bands' | 'paths'>, strip: StripSink) {
  for (const [i, {y, width}] of bands.entries())
    strip(
      [
        [-back, y],
        [back, y],
      ],
      width,
      false,
      0,
      i,
    )
  for (const {points, width, closed, lift} of paths) strip(points, width, closed, lift)
}

// Miter the corners in the flat pattern before bending, so the diamond
// retains its sharp outline. Sweep the rounded profile continuously.
export function jewelryDesign(source: string | AccessoryDesign, roundness?: number): JewelrySweep {
  const pattern = typeof source === 'string' ? jewelry[source] : source
  roundness ??= pattern.fit.roundness
  const points: [number, number, number][] = [],
    faces: number[] = []
  function strip(path: StripPath, width: number, loop = false, lift = 0, band?: number) {
    const ring = band !== undefined
    // Superelliptic section with a deeper outside crown and a gentler
    // inside curve on the rings. The inner tangent stays at zero as the
    // smith changes thickness or roundness. Slimmer braces use finer wire.
    const half = width / 2,
      gauge = ring ? 1 : Math.min(1, width / pattern.gauge)
    const shoulder = ring ? 0.32 : 0.45
    const exponent = 0.31 + (0.69 * roundness!) / 100
    const curve = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), exponent)
    const profile: [number, number, boolean][] = []
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI) / 16
      const crown = i <= 16
      const h = shoulder + curve(Math.sin(a)) * (crown ? 1 - shoulder : shoulder)
      profile.push([half * curve(Math.cos(a)), h * gauge, crown])
    }
    const rows = profile.length,
      start = points.length
    const normal = ([x, y]: readonly number[], [u, v]: readonly number[]) => {
      const d = Math.hypot(u - x, v - y)
      return [(y - v) / d, (u - x) / d]
    }
    function miter(i: number) {
      const p = path[i],
        a = path.at(i - 1)!,
        b = path[(i + 1) % path.length]
      const n = normal(a, p),
        m = normal(p, b)
      if (!loop && i === 0) return m
      if (!loop && i === path.length - 1) return n
      const scale = 1 / Math.max(0.18, 1 + n[0] * m[0] + n[1] * m[1])
      return [(n[0] + m[0]) * scale, (n[1] + m[1]) * scale]
    }
    const join = (a: number, b: number) => {
      for (let k = 0; k < rows; k++) {
        const j = (k + 1) % rows
        faces.push(a + k, a + j, b + k, b + k, a + j, b + j)
      }
    }
    const miters = path.map((_, i) => miter(i))
    const segments = loop ? path.length : path.length - 1
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % path.length,
        a = path[i],
        b = path[j]
      const steps = ring ? 128 : Math.max(2, Math.ceil(Math.abs(b[0] - a[0]) / 6))
      for (let s = 0; s < steps + (!loop && i === segments - 1 && !ring ? 1 : 0); s++) {
        const t = s / steps,
          base = points.length
        for (const [l, h, crown] of profile) {
          const coord = (k: number) => (a[k] + l * miters[i][k]) * (1 - t) + (b[k] + l * miters[j][k]) * t
          const angle = coord(0) / R
          // Lightly planished faces and a rolled, uninterrupted rim.
          const ripple =
            ring && crown
              ? Math.sin(angle * 13 + band * 7 + l * 0.24) +
                0.65 * Math.cos(angle * 19 - l * 0.4 + band) +
                0.22 * Math.sin(37 * angle + band * 5)
              : 0
          const facet = 0.032 * ripple * Math.max(0, 1 - (l / half) ** 2)
          points.push([angle, coord(1) / R, h + lift / 6 + facet])
        }
        if (base > start) join(base - rows, base)
      }
    }
    const last = points.length - rows
    if (loop || ring) join(last, start)
    else for (let j = 1; j < rows - 1; j++) faces.push(start, start + j + 1, start + j, last, last + j, last + j + 1)
  }
  jewelryPattern(pattern, strip)
  const span = pattern.fitSpan ?? points.reduce((max, [, y]) => Math.max(max, Math.abs(y)), 0.1)
  return {points, faces, roundness, span}
}
