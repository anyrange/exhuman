import {normals} from '../math/mesh.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {PoseResult} from '../types/frame.ts'
import type {SurfacePreviewFrame} from '../types/epic.ts'

// A local sculpt moves points relative to an unchanged skeleton. Transform
// just the moving vectors, without the joint translations or a second FK pass.
export function poseDelta(
  {skinMatrices: m, skin}: Pick<PoseResult, 'skinMatrices' | 'skin'>,
  delta: Float32Array,
): void {
  if (!m) return
  for (let k = 0, i = 0; k < delta.length; k += 3, i++) {
    const x = delta[k],
      y = delta[k + 1],
      z = delta[k + 2]
    if (!x && !y && !z) continue
    delta[k] = delta[k + 1] = delta[k + 2] = 0
    for (let h = skin.offsets[i]; h < skin.offsets[i + 1]; h++) {
      const j = skin.jointIds[h] * 12,
        w = skin.weights[h]
      delta[k] += w * (m[j] * x + m[j + 1] * y + m[j + 2] * z)
      delta[k + 1] += w * (m[j + 4] * x + m[j + 5] * y + m[j + 6] * z)
      delta[k + 2] += w * (m[j + 8] * x + m[j + 9] * y + m[j + 10] * z)
    }
  }
}

// Own the display buffers for this gesture. Input events always start from
// the same posed frame, including any contact and foot corrections.
export function surfacePreview(
  body: Pick<EpicArchive, 'triangles'>,
  displayed: Float32Array,
  delta: Float32Array,
): (scale?: number) => SurfacePreviewFrame {
  const base = displayed.slice(),
    positions = new Float32Array(base.length)
  const frame: SurfacePreviewFrame = {base, positions, normals: new Float32Array(base.length), delta, scale: 0}
  return (scale = 1) => {
    frame.scale = scale
    for (let i = 0; i < positions.length; i++) positions[i] = base[i] + delta[i] * scale
    normals(positions, body.triangles, frame.normals)
    return frame
  }
}
