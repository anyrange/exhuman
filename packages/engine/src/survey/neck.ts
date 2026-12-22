import type {NumericArray} from '../types/geometry.ts'
import type {NeckSectionRow} from '../types/survey.ts'
import {smooth} from '../math/mesh.ts'

// Profile offsets are in mm. Optional fifth entry sets the minimum. Each row names
// the measurement whose pin disables its automatic adjustment.
export const neckSections: NeckSectionRow[] = [
  ['throatTop', 'Under the jaw', 10, 10],
  ['throatBase', 'Lower throat', 12, 9],
  ['neckChest', 'Throat to collarbone', 14, 9],
  ['collarChest', 'Collarbone to chest', 12, 9],
  ['napeTop', 'Skull to nape', 10, 10],
  ['napeMid', 'Middle nape', 12, 10],
  ['napeBase', 'Nape to shoulders', 14, 9],
  ['neckBack', 'Shoulders to upper back', 14, 9],
  ['napeSlope', 'Nape slope', 15, 9, 0],
  ['trapezius', 'Trapezius height', 22, 23, -6],
  ['shoulderBlade', 'Shoulder blade depth', 12, 21],
]

// Smooth, overlapping cubic basis functions in template space. Moving
// one section has a continuous slope through both adjacent sections.
// Keep the deformation on the skin, clear of the jaw, arms and spine.
function band(y: number, center: number, radius: number): number {
  const t = Math.abs(y - center) / radius
  return t >= 2 ? 0 : t < 1 ? 1 - 1.5 * t * t + 0.75 * t * t * t : 0.25 * (2 - t) ** 3
}
export function shapeNeck(anchor: NumericArray, p: Float32Array, config: Readonly<Record<string, number>>): void {
  const values = neckSections.map(([key, , limit, , min = -limit]) =>
    Math.max(min, Math.min(limit, Number(config[key]) || 0)),
  )
  if (!values.some(Boolean)) return
  const [throat, lower, collar, chest, upper, nape, base, back, slope, trap, blade] = values
  for (let i = 0; i < p.length; i += 3) {
    const x = Math.abs(anchor[i]),
      y = anchor[i + 1],
      z = anchor[i + 2]
    if (y < 1.18 || y > 1.57 || x > 0.18) continue
    // Open the compressed rings above the shoulder blades. The upper
    // nape rises and the upper back descends, leaving the skull fixed.
    const rear = smooth(0.005, -0.065, z) * smooth(0.152, 0.048, x)
    const stretch = smooth(1.26, 1.403, y) * smooth(1.549, 1.485, y) * (1.5 * smooth(1.405, 1.49, y) - 1)
    const crest =
      smooth(0.172, 0.056, x) *
      smooth(1.363, 1.461, y) *
      smooth(1.534, 1.465, y) *
      smooth(-0.078, -0.028, z) *
      smooth(0.052, 0.002, z)
    p[i + 1] += 0.001 * (slope * rear * stretch + trap * crest)
    p[i + 2] += 0.001 * slope * rear * band(y, 1.419, 0.046) * 0.43
    if (z > 0) {
      const w = smooth(0.002, 0.045, z) * smooth(0.132, 0.052, x) * smooth(1.495, 1.467, y) * smooth(0.11, 0.07, z)
      const d =
        throat * band(y, 1.472, 0.032) +
        lower * band(y, 1.445, 0.027) +
        collar * band(y, 1.42, 0.026) +
        chest * band(y, 1.389, 0.037)
      p[i + 2] += 0.001 * w * d
    } else {
      const w = smooth(-0.005, -0.05, z) * smooth(0.172, 0.068, x) * smooth(1.565, 1.52, y)
      // Carry depth farther down the back as the slope opens, so the
      // lower edge of the offset does not leave a second ridge.
      const d =
        upper * band(y, 1.515, 0.035) +
        nape * band(y, 1.481, 0.034) +
        base * band(y, 1.445, 0.039) +
        back * band(y, 1.395, y < 1.395 ? 0.05 + 0.0038 * slope : 0.05)
      // Each shoulder blade has its own projection away from the spine.
      const wing =
        smooth(0.016, 0.091, x) *
        smooth(0.18, 0.112, x) *
        smooth(-0.018, -0.069, z) *
        smooth(1.272, 1.38, y) *
        smooth(1.49, 1.436, y)
      p[i + 2] -= 0.001 * (w * d + blade * wing)
    }
  }
}

// Face presets can change the head's seat without overwriting the body's
// landmark offsets. Length is in mm, width in percent of the local span.
export const neckFitControls = [
  {id: 'length', label: 'Neck length', min: -32, max: 20, unit: 'mm'},
  {id: 'width', label: 'Neck width', min: -18, max: 18, unit: '%'},
]

export function checkNeckFit(fit: unknown): void {
  if (fit === undefined) return
  if (
    !fit ||
    typeof fit !== 'object' ||
    Array.isArray(fit) ||
    Object.entries(fit).some(
      ([key, v]) =>
        !Number.isFinite(v) || !neckFitControls.some(({id, min, max}) => key === id && v >= min && v <= max),
    )
  )
    throw Error('Invalid face neck fit')
}
