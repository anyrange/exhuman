// The toolbar uses a horizontal Super 35 filmback and centimetres.
// A Three perspective camera stores vertical FOV and metre-based distances.
import type {NativeLens, OpticsState} from '../types/studio.ts'
const degrees = 180 / Math.PI
const finite = (n: unknown, lo: number, hi: number, fallback: number) =>
  Number.isFinite(n) ? Math.max(lo, Math.min(hi, n as number)) : fallback
export const standardLens: NativeLens = {
  defaults: [18.001738, 1, 0, 24.89],
  field: (mm: number) => 2 * degrees * Math.atan(24.89 / (2 * mm)),
  focal: (fov: number) => 24.89 / (2 * Math.tan(fov / (2 * degrees))),
}
export function creatorCamera(native: NativeLens = standardLens) {
  const [fov, near, far] = native.defaults
  return {fov, near, far, ortho: false, speed: 1}
}
// Changing navigation or clipping must not convert a saved vertical lens
// into a horizontal lens tied to the current inspector width.
export function patchOptics(state: OpticsState, patch: OpticsState, native?: NativeLens): OpticsState {
  const camera = {...state, ...patch}
  if ('fov' in patch) delete camera.focal
  if (camera.far != null && ('near' in patch || 'far' in patch)) camera.far = readOptics(camera, 1, native).far
  return camera
}

// Fit a saved width/height inside the live viewport without moving the
// camera. The lens at the saved gate controls perspective and zoom.
export function fitGate(vfov: number, aspect: number, gate: number): number {
  if (!(gate > aspect && aspect > 0)) return vfov
  return 2 * degrees * Math.atan((Math.tan(vfov / (2 * degrees)) * gate) / aspect)
}

export function readOptics(state: OpticsState | null | undefined, aspect: number, native?: NativeLens | null) {
  native ??= standardLens
  const defaults = creatorCamera(native)
  const near = finite(state?.near, 0.001, 100, defaults.near)
  const savedFar = finite(state?.far, 0.01, 100000, 0)
  const far = state?.far && savedFar < 100000 && savedFar > near ? savedFar : 0
  const speed = finite(state?.speed, 0.1, 4, 1)
  // Legacy projects encode focal length against a fixed 24 mm vertical gate.
  // Preserve those saved compositions until the artist chooses optics.
  const legacy = !Number.isFinite(state?.fov)
  const vertical = 2 * degrees * Math.atan(12 / finite(state?.focal, 1, 1000, 68))
  const horizontal = legacy
    ? 2 * degrees * Math.atan(aspect * Math.tan(vertical / (2 * degrees)))
    : finite(state!.fov, 1, 170, defaults.fov)
  const vfov = legacy ? vertical : 2 * degrees * Math.atan(Math.tan(horizontal / (2 * degrees)) / aspect)
  return {ortho: !!state?.ortho, near, far, speed, fov: horizontal, vfov, focal: native.focal(horizontal), legacy}
}
