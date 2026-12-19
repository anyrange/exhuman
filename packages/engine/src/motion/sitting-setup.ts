import {sourceFootDetail} from '../extremities/foot-detail.ts'
import type {EditorState, Viewpoint} from '../types/state.ts'
import plates from './sitting-polish.json' with {type: 'json'}

export function setupSitting(s: EditorState): void {
  const {digits, ...polish} = plates
  Object.assign(s.look, polish, {footDetail: structuredClone(sourceFootDetail), shade: 'studio'})
  for (const side of ['left', 'right']) {
    s.digits[side] ??= {}
    Object.assign(s.digits[side], digits, {padCompression: 80, plantarFolds: 85})
  }
  Object.assign(s, {pose: 'sitting', angles: {}, translations: {}, amount: 100, poseOffsets: null, correctives: true})
  delete s.poseGround
  delete s.keepRootHeight
}

export function sittingView(camera: {fov?: number} | null | undefined, scale = 1): Viewpoint {
  const distance = (scale * 0.795) / Math.tan(((camera?.fov || 20) * Math.PI) / 360)
  return {
    position: [0.359 * distance, 0.635 * scale + 0.09 * distance, 0.16 * scale + 0.929 * distance],
    target: [0, 0.635 * scale, 0.16 * scale],
    crop: 'full',
    side: 'both',
  }
}
