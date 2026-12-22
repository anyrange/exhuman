import {JOINTS} from './archive.ts'
import type {DentalModel} from '../types/head.ts'

export const jointValues = JOINTS * 9
const radians = Math.PI / 180

function check(ok: boolean): void {
  if (!ok) throw Error('Unexpected dental model layout.')
}

// A maps a region's latent coordinates to its neutral shape coefficients.
// Fit z by minimizing ||A z - (input - mean)||² + .01 ||z||². Factor the
// smaller matrix A Aᵀ + .01 I once, then recover z with a final Aᵀ multiply.
function regionFit(
  a: Float32Array,
  width: number,
  mean: Float32Array,
): (input: ArrayLike<number>, offset: number) => Float64Array {
  const n = mean.length,
    lower = new Float64Array(n * n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let dot = i === j ? 0.01 : 0
      for (let k = 0; k < width; k++) dot += a[i * width + k] * a[j * width + k]
      for (let k = 0; k < j; k++) dot -= lower[i * n + k] * lower[j * n + k]
      lower[i * n + j] = i === j ? Math.sqrt(dot) : dot / lower[j * n + j]
    }
  }
  const x = new Float64Array(n),
    z = new Float64Array(width)
  return (input, offset) => {
    for (let i = 0; i < n; i++) {
      let v = Math.fround(input[offset + i]) - mean[i]
      for (let j = 0; j < i; j++) v -= lower[i * n + j] * x[j]
      x[i] = v / lower[i * n + i]
    }
    z.fill(0)
    for (let i = n - 1; i >= 0; i--) {
      let v = x[i]
      for (let j = i + 1; j < n; j++) v -= lower[j * n + i] * x[j]
      x[i] = v / lower[i * n + i]
      for (let j = 0; j < width; j++) z[j] += a[i * width + j] * x[i]
    }
    return z
  }
}

function expression(
  mean: Float32Array,
  transform: Float32Array,
  indices: Float32Array,
  weights: Float32Array,
  modes: Float32Array,
): (z: Float64Array, channels: Float64Array) => void {
  const delta = new Float64Array(indices.length * 3)
  return (z, channels) => {
    if (!delta.length) return
    delta.fill(0)
    for (let i = 0; i < mean.length; i++) {
      let weight = mean[i]
      for (let j = 0; j < z.length; j++) weight += transform[i * z.length + j] * z[j]
      for (let j = 0; j < delta.length; j++) delta[j] += weight * modes[i * delta.length + j]
    }
    // Multiple face regions may contribute to the same joint.
    for (let i = 0; i < indices.length; i++) {
      const k = 3 * indices[i]
      for (let j = 0; j < 3; j++) channels[k + j] += weights[i] * delta[3 * i + j]
    }
  }
}

// Two pose centers are followed by a matrix per region. Each region shares
// one latent vector across its neutral, lip and jaw coefficient spans.
export function createDentalModel(data: Float32Array, inputs: number[]): DentalModel {
  let cursor = 0
  function take(count: number): Float32Array {
    check(cursor + count <= data.length)
    const start = cursor
    cursor += count
    return data.subarray(start, cursor)
  }
  function number(): number {
    const v = data[cursor++]
    check(Number.isInteger(v) && v >= 0)
    return v
  }
  const centers = [take(jointValues), take(jointValues)]
  const regions: {
    offset: number
    fit: (input: ArrayLike<number>, offset: number) => Float64Array
    poses: ((z: Float64Array, channels: Float64Array) => void)[]
  }[] = []
  let offset = 0
  for (const n of inputs) {
    const width = number(),
      columns = number()
    const mean = take(columns),
      matrix = take(width * columns)
    function span(): {center: Float32Array; basis: Float32Array} {
      const start = number(),
        end = number()
      check(start <= end && end <= columns)
      return {center: mean.subarray(start, end), basis: matrix.subarray(width * start, width * end)}
    }
    const neutral = span()
    check(width > 0 && neutral.center.length === n && n > 0)
    const poses = centers.map(() => {
      const {center, basis} = span(),
        count = number()
      const indices = take(count),
        weights = take(count),
        modes = take(center.length * count * 3)
      check(indices.every(i => Number.isInteger(i) && i >= 0 && i < 3 * JOINTS))
      return expression(center, basis, indices, weights, modes)
    })
    regions.push({offset, fit: regionFit(neutral.basis, width, neutral.center), poses})
    offset += n
  }
  check(cursor === data.length)
  const dimensions = offset
  const channels = centers.map(() => new Float64Array(jointValues))
  return input => {
    if (input.length !== dimensions || !input.every(x => Number.isFinite(x) && Math.abs(x) < 1e4))
      throw Error('Invalid dental calibration coefficients.')
    for (let i = 0; i < 2; i++) channels[i].set(centers[i])
    for (const {offset, fit, poses} of regions) {
      const z = fit(input, offset)
      for (let i = 0; i < 2; i++) poses[i](z, channels[i])
    }
    // The file stores translations, rotations and scales in separate planes.
    // The rig consumes interleaved XYZ triples, with rotations in radians.
    const out = new Float32Array(2 * jointValues)
    for (let i = 0; i < 2; i++) {
      const pose = channels[i]
      for (let j = 0; j < JOINTS; j++) {
        const k = i * jointValues + 9 * j
        for (let axis = 0; axis < 3; axis++) {
          const p = 3 * j + axis
          out[k + axis] = pose[p]
          out[k + axis + 3] = pose[p + 3 * JOINTS] * radians
          out[k + axis + 6] = pose[p + 6 * JOINTS]
        }
      }
    }
    if (!out.every(Number.isFinite)) throw Error('The dental calibration was unstable.')
    return out
  }
}
