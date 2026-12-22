export {sampleMeasurements as tapeSamples} from './sampling.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {TapeSamples} from '../types/frame.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {Tape} from '../types/epic.ts'
export function samplePoints(tape: Tape, p: NumericArray, scale = 1): Float32Array {
  const values = new Float32Array(3 * tape.length)
  let shift = 0
  for (const sample of tape) {
    const [i, j, k, a, b, c] = sample
    for (let q = 0; q < 3; q++) values[shift++] = (p[3 * i + q] * a + p[3 * j + q] * b + p[3 * k + q] * c) * scale
  }
  return values
}

export function readMeasures(
  data: Pick<EpicArchive, 'contours'>,
  samples: TapeSamples,
  p: NumericArray,
  raw: NumericArray,
): number[] {
  return data.contours.map((def, i) => {
    if (def.type === 'Semantic') {
      let score = 0
      for (let j = 0; j < raw.length; j++) score += def.weights![j] * raw[j]
      return score
    }
    const pts = samplePoints(samples[i], p)
    if (def.type === 'Axis') return pts[4] - pts[1]
    let length = 0
    for (let q = 3; q < pts.length; q += 3)
      length += Math.hypot(pts[q] - pts[q - 3], pts[q + 1] - pts[q - 2], pts[q + 2] - pts[q - 1])
    return length
  })
}
