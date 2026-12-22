import asian from '../survey/asian.identity.json' with {type: 'json'}
import type {BodyTargets, NativeBody} from '../types/engine.ts'
import type {MeasuredRaw} from '../types/epic.ts'

// A studio design may carry named symmetric channels in addition
// to tape inputs. Both operations finish before the next measurement edit.
export const designControls = {asian}
export function solveDesign(
  native: NativeBody,
  presets: Readonly<Record<string, BodyTargets>>,
  key: string,
): MeasuredRaw {
  const base = native.evaluate(undefined, presets[key] ?? {})
  const channels = (designControls as Record<string, Record<string, number> | undefined>)[key]
  if (!channels) return base
  const raw = native.identityControls(base.raw, channels)
  return native.evaluate(raw, {}, {initial: raw, solve: false})
}
