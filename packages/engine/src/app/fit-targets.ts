import type {EditorState} from '../types/state.ts'
// Old projects have no provenance. Treat every existing target as an artist pin.
// Keep estimates in targets for the native solver and for backwards compatibility.
export const estimated = (s: Pick<EditorState, 'targets' | 'fitTargets'>, id: string) =>
  s.targets[id] != null && s.fitTargets?.[id] === s.targets[id]
export const pinned = (s: Pick<EditorState, 'targets' | 'fitTargets'>, id: string) =>
  s.targets[id] != null && !estimated(s, id)
export function forgetEstimate(s: Pick<EditorState, 'fitTargets'>, id: string) {
  if (!s.fitTargets) return
  delete s.fitTargets[id]
  if (!Object.keys(s.fitTargets).length) delete s.fitTargets
}
export function fitBounds<B extends {min: number; max: number}>(value: number, bounds: B) {
  return {...bounds, min: Math.min(value, bounds.min), max: Math.max(value, bounds.max)}
}
