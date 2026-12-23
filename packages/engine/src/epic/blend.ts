import {clamp} from '../math/mesh.ts'
import {solveDesign} from './design.ts'
import type {BodyTargets, EpicArchive, NativeBody, ShapeFitter} from '../types/engine.ts'
import type {RawCoefficients, RestShape} from '../types/frame.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {BodyBlend} from '../types/state.ts'
import type {MixerContinuation, MixerOptions, NativeRaw} from '../types/epic.ts'

// The global basis is shared by all parts. To blend selected regions, combine
// local raw coefficients first, then project them back into GUI coordinates.
export const blendRegions = {
  Whole: null,
  Torso: /^local_(?:joint_)?(?:spine|back|shoulders|pelvis|gluteus|groin)/,
  Arms: /^local_(?:joint_)?(?:upperarm|lowerarm|bicep|elbow|forearm|hand|wrist)/,
  Legs: /^local_(?:joint_)?(?:thigh|calf|knee|foot)/,
  Neck: /^local_(?:joint_)?(?:neck|head)/,
}

export function identityMixer(
  data: EpicArchive,
  fit: ShapeFitter,
  presets: Readonly<Record<string, BodyTargets>>,
): (values: BodyTargets, options?: MixerOptions) => RestShape {
  const cache = new Map<string, RestShape>(),
    nativeCaches = new WeakMap<NativeBody, Map<string, RawCoefficients>>(),
    space = fit.fitter
  const refined = {extended: true, priorWeight: 0.09, polish: 2, refine: 2}
  function identity(key: string, native: NativeBody | null | undefined): RestShape | NativeRaw {
    // A design is a set of inputs, never a second solver's geometry.
    // Keep a private copy of the prior, separate from mutable drag state.
    if (native) {
      if (!nativeCaches.has(native)) nativeCaches.set(native, new Map())
      const priors = nativeCaches.get(native)!
      if (!priors.has(key)) priors.set(key, solveDesign(native, presets, key).raw)
      return {raw: priors.get(key)!}
    }
    if (!cache.has(key)) cache.set(key, fit.fit(presets[key] ?? {}, refined))
    return cache.get(key)!
  }
  function mix(
    source: RestShape | NativeRaw,
    blend: BodyBlend | undefined,
    native: NativeBody | null | undefined,
  ): RestShape | NativeRaw {
    const ratio = clamp((blend?.amount || 0) / 100, 0, 1)
    if (!ratio || (!presets[blend?.key ?? ''] && !blend?.raw)) return source
    const target = blend!.raw ? fromRaw(blend!.raw, native) : identity(blend!.key!, native),
      region = (blendRegions as Record<string, RegExp | null>)[blend!.region]
    if (!region && ratio === 1) return target
    const raw = source.raw.map((v, i) =>
      !region || region.test(data.rawNames[i]) ? v + (target.raw[i] - v) * ratio : v,
    )
    return native ? {raw} : fit.evaluate({raw, x: space.fromRaw(raw)})
  }
  function fromRaw(raw: NumericArray, native?: NativeBody | null): RestShape | NativeRaw {
    const v = Float32Array.from(raw)
    return native ? {raw: v} : fit.evaluate({raw: v, x: space.fromRaw(v)})
  }
  // Preset generation is a separate step. Its design targets must never
  // become active constraints when a preset is opened in the editor.
  let previous: MixerContinuation | null | undefined
  return function solve(values: BodyTargets, options: MixerOptions = {}): RestShape {
    const {source, prior, sourceRaw, blend, reference = false, native, solved} = options
    if (reference && !native) throw Error('Enable the Creator solver before evaluating a reference body')
    if (!source && !prior && !sourceRaw && !reference) return fit.fit(values, refined)
    const engine = reference ? native : null
    let base: RestShape | NativeRaw
    if (sourceRaw?.length === data.rawNames.length) base = fromRaw(sourceRaw, engine)
    else if (prior?.length === space.D) {
      const x = new Float64Array(prior)
      base = fit.evaluate({raw: space.toRaw(x), x})
    } else base = identity(source && presets[source] ? source : 'neutral', engine)
    base = mix(base, blend, engine)
    if (reference && native) {
      // The editor submits Fat to the same staged fit as every other pin.
      // Studio can isolate that one score to a skeleton-preserving surface edit.
      const creatorFit = options.creatorFit === true
      const tag = JSON.stringify([source, prior, sourceRaw, blend, creatorFit])
      const {27: fat, ...pins} = values
      const pinKey = JSON.stringify(pins)
      const hasFat = !creatorFit && Number.isFinite(fat)
      const continuing = options.continueFit && previous?.native === native && tag === previous.tag
      const samePins = continuing && pinKey === previous!.pinKey
      const sample = options.measurementPreview?.sample
      const saved = solved?.length === data.rawNames.length ? solved : undefined
      const restore = (initial: NumericArray) => native.evaluate(base.raw, values, {initial, solve: false})
      let state, anchor, canRelease
      if (!saved && hasFat) {
        // A detached snapshot survives other uses of the native sampler.
        // Start every drag sample from it, never from the last sample.
        if (samePins) {
          anchor = previous!.anchor
          canRelease = previous!.canRelease
        } else {
          anchor = sample
            ? native.evaluate(base.raw, pins, {initial: sample.anchor, solve: false})
            : Object.keys(pins).length
              ? native.evaluate(base.raw, pins)
              : native.evaluate(base.raw, {}, {initial: base.raw, solve: false})
          canRelease = true
        }
        state = sample ? restore(sample.raw) : space.adjustFat(anchor, fat, pins, restore)
      } else {
        // Reopen a solved body without rounding it through GUI space. Only
        // restore an anchor on release if it predates the Fat pin itself.
        const release = samePins && previous!.hasFat && previous!.canRelease
        if (sample || saved) state = restore(sample?.raw ?? saved!)
        else if (creatorFit) {
          // A refit removes inactive targets from
          // a clone and still calls Solve after the last removal. Restoring
          // a project above instead preserves the stored raw vector exactly.
          const follow = continuing && previous!.revision === native.revision
          const initial = continuing && !follow ? previous!.anchor.raw : undefined
          state = native.evaluate(base.raw, values, {
            follow,
            initial,
            solve: !!continuing || Object.keys(values).length > 0,
          })
        } else if (!Object.keys(values).length) state = restore(base.raw)
        else if (release) state = restore(previous!.anchor.raw)
        else {
          const follow = continuing && !previous!.hasFat && previous!.revision === native.revision
          state = native.evaluate(base.raw, values, {follow})
        }
        anchor = state
        canRelease = !hasFat
      }
      previous = {native, revision: native.revision, tag, pinKey, anchor, hasFat, canRelease}
      return {
        ...fit.evaluate({...state, x: space.fromRaw(state.raw)}),
        measurementPrior: base.raw,
        measurementAnchor: anchor.raw,
      }
    }
    previous = null
    if (solved?.length === data.rawNames.length) return fromRaw(solved) as RestShape
    if (!Object.keys(values).length) return base as RestShape
    const priorX = base.x
    return fit.fit(values, {...refined, prior: priorX, initial: priorX, samples: base.samples})
  }
}
