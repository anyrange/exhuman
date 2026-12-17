// @ts-nocheck -- phase-1 untyped; remove when typed (batch B01)
import asian from '../survey/asian.identity.json' with {type: 'json'}

// A studio design may carry named symmetric channels in addition
// to tape inputs. Both operations finish before the next measurement edit.
export const designControls = {asian}
export function solveDesign(native, presets, key) {
  const base = native.evaluate(undefined, presets[key] ?? {})
  const channels = designControls[key]
  if (!channels) return base
  const raw = native.identityControls(base.raw, channels)
  return native.evaluate(raw, {}, {initial: raw, solve: false})
}
