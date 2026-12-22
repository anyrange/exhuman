import {normals} from '../math/mesh.ts'
import {bodyExtras} from './body-extras.ts'
import {createRanges} from './ranges.ts'
import {createShape, deform} from './shape.ts'
import {readMeasures, tapeSamples} from './tapes.ts'
import type {RawCoefficients} from '../types/frame.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {
  ContourTargets,
  MeasuredRaw,
  NativeBodyOptions,
  NativeContinuation,
  NativeEvaluateOptions,
  NativeRangeOptions,
  NativeSource,
} from '../types/epic.ts'

// The editor and drag worker each own an independent fitting session.
// Reuse the editor's shape basis when available. Head data is optional.
export async function createNativeBody(b: NativeSource, options: NativeBodyOptions = {}) {
  const shape = options.shape ?? b.fitter ?? createShape(b)
  const rangeFor = options.rangeFor ?? b.ranges ?? createRanges(b, shape).ranges
  const {fitter} = shape
  const n = b.rawNames.length,
    blank = new Float32Array(n)
  const surface = new Float32Array(b.base.length),
    normal = new Float32Array(surface.length)
  const identityNames = b.rawNames.filter(name => !name.includes('_r_'))
  for (let i = 0; i < b.globalCount; i++) identityNames.push('global_' + i)
  const index = new Map(identityNames.map((name, i) => [name, i]))
  function identityControls(prior: Float32Array, changes: Record<string, number>): Float32Array {
    if (prior.length !== n || !prior.every(Number.isFinite)) throw new RangeError('Invalid control prior')
    const delta = new Float32Array(fitter.D)
    for (const [name, value] of Object.entries(changes)) {
      if (!index.has(name) || !Number.isFinite(value) || Math.abs(value) > 100)
        throw new RangeError('Invalid identity control ' + name)
      delta[index.get(name)!] = value
    }
    // Apply a symmetric change as a delta, preserving any asymmetry in the input.
    const raw = Float32Array.from(prior)
    const change = fitter.toRaw(delta)
    for (let i = 0; i < n; i++) raw[i] += change[i]
    return raw
  }

  function sample(cm: Float32Array): ReturnType<typeof tapeSamples> {
    return tapeSamples(b, cm, normals(cm, b.triangles, normal))
  }
  function inspect(cm: Float32Array, raw: Float32Array): MeasuredRaw {
    const samples = sample(cm)
    const values = readMeasures(b, samples, cm, raw).map(Math.fround)
    if (!values.every(Number.isFinite) || !raw.every(Number.isFinite))
      throw Error('The body fit produced a non-finite result')
    return {raw, values, samples}
  }
  function measure(cm: Float32Array | number[], raw: RawCoefficients): MeasuredRaw {
    if (cm.length !== surface.length || raw.length !== n) throw new RangeError('Invalid measurement dimensions')
    if (!cm.every(x => Number.isFinite(x) && Math.abs(x) < 10000) || !raw.every(Number.isFinite))
      throw new RangeError('Invalid identity measurements')
    return inspect(cm instanceof Float32Array ? cm : Float32Array.from(cm), Float32Array.from(raw))
  }

  let previous: NativeContinuation | undefined,
    revision = 0
  function evaluate(
    prior: NumericArray = blank,
    targets: ContourTargets = {},
    options: NativeEvaluateOptions = {},
  ): MeasuredRaw {
    const {initial, follow = false, solve = Object.keys(targets).length > 0} = options
    if (prior.length !== n || (initial && initial.length !== n)) throw new RangeError('Incorrect identity length')
    const last = follow ? previous : null
    const origin = last?.origin ?? Float32Array.from(prior)
    const start = initial ? Float32Array.from(initial) : (last?.raw ?? origin)
    if (!origin.every(Number.isFinite) || !start.every(Number.isFinite))
      throw new RangeError('Invalid identity measurements')
    const pins = b.contours.map((_, i) => (Number.isFinite(targets[i]) ? Math.fround(targets[i]) : NaN))
    let raw: Float32Array
    if (solve) {
      const anchor = fitter.fromRaw(origin)
      const x = start === origin ? anchor : fitter.fromRaw(start)
      // Fit against the starting body's tapes, then remeasure the rounded
      // coefficients. Reopening a saved solution skips both projection and fit.
      const samples =
        !initial && last ? last.samples : start.every(v => v === 0) ? shape.ref : sample(deform(b, start, surface))
      const fit = fitter.solve(pins, {initial: x, prior: anchor, priorWeight: 1, samples, relaxUnpinned: true})
      raw = Float32Array.from(fit.raw)
    } else raw = initial ? start : start.slice()
    const result = inspect(deform(b, raw, surface), raw)
    // A worker transfers the result buffer, and callers may edit their tapes.
    // Keep the continuation state independent from both.
    previous = {
      origin,
      raw: raw.slice(),
      samples: result.samples.map(t => t.map(p => p.slice())),
      height: Number.isFinite(pins[0]) ? pins[0] : result.values[0],
    }
    revision++
    return result
  }
  function ranges({
    scaleByHeight = true,
    unlock = false,
    multiplier = 2.5,
    scale = 1,
    height,
    target,
  }: NativeRangeOptions = {}): {min: number; max: number}[] {
    if (!previous) evaluate()
    const explicit = Number.isFinite(height)
    const h = explicit ? (Number.isFinite(target) ? target! : height!) : previous!.height
    const table = rangeFor([h], {}, {scaleByHeight, scale: explicit ? scale : 1})
    return table.map(({min, max}) => {
      if (unlock) {
        const mid = (min + max) * 0.5,
          half = (max - min) * 0.5 * multiplier
        min = mid - half
        max = mid + half
      }
      return {min: Math.fround(min), max: Math.fround(max)}
    })
  }
  return {
    ...bodyExtras(b, fitter),
    evaluate,
    measure,
    identityControls,
    identityNames,
    ranges,
    get revision() {
      return revision
    },
    get memory() {
      return surface.byteLength + normal.byteLength + blank.byteLength
    },
  }
}
