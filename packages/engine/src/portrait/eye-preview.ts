import {normals as computeNormals} from '../math/mesh.ts'
import {facePlayer} from '../motion/face-player.ts'
import {HEAD} from '../head/archive.ts'
import {eyeChannels} from './eye-motion.ts'
import type {BufferAttribute, BufferGeometry} from 'three'
import type {HeadedEngine} from '../types/B03.ts'
import type {Portrait} from '../types/stage.ts'
import type {EyeSample, PortraitHead} from '../types/B08.ts'
<<<<<<< HEAD
import type {EpicFrame} from '../types/frame.ts'
=======
>>>>>>> origin/main

// The editor may be displaying a posed body, a blend of several scanned
// heads or a free-standing face. Apply only the change from its edited eye
// pose, in its own head frame. Never use project or solver arrays as scratch.
export function eyePreview(
  body: HeadedEngine,
  geometry: BufferGeometry,
  portrait: Portrait,
  model: {head: PortraitHead},
  settings: unknown,
): {update(sample: EyeSample): Float32Array; restore(): void} {
  const {position, normal, pigment} = geometry.attributes as Record<string, BufferAttribute>
  const original = position.array as Float32Array,
    normals = normal.array as Float32Array
  const shading = normals.slice()
  const channels = eyeChannels(body.head.rawControls, model.head.raw)
<<<<<<< HEAD
  const pose = facePlayer(body, model as unknown as EpicFrame, settings)
=======
  const pose = facePlayer(body, model, settings)
>>>>>>> origin/main
  function draw(frame: PortraitHead, pupil: number | undefined): void {
    portrait.moveEyes(frame, position.array, pupil)
    pigment.array.set(portrait.tint.subarray(0, 3 * HEAD))
    pigment.needsUpdate = true
    position.needsUpdate = true
    normal.needsUpdate = true
  }
  function update(sample: EyeSample): Float32Array {
    const {head, positions} = pose!(channels(sample))
    position.array = positions
    normal.array = shading
    computeNormals(positions, geometry.index!.array, shading)
    // An eye-only preview must retain the fitted fabric normals below the head.
    shading.set(normals.subarray(3 * HEAD), 3 * HEAD)
    draw(head as PortraitHead, sample.pupil)
    return head.raw as Float32Array
  }
  function restore(): void {
    position.array = original
    normal.array = normals
    draw(model.head, 0)
  }
  return {update, restore}
}
