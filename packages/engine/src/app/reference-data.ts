import type {ImagePoint, ReferenceInput} from '../types/app.ts'
// Registration lives in model metres, with (0, 0) on the centre of the
// floor. Changing the character's height must not stretch the reference.
export const angles = ['Front', 'Side', 'Back']
export const faceAngles = ['Front', 'Left', 'Right']
export const slot = (angle: string, face = false) => (face ? 'faceReference' : 'reference') + angle
export const referenceSlots = [...angles.map(a => slot(a)), ...faceAngles.map(a => slot(a, true))]
// Face image origins are relative to the head joint, in metres. The centre
// stays put as the user adjusts the jaw, lips and other facial features.
export const faceFrame = 0.3
// Five pixels per tenth of a degree, or per hundredth with Shift.
export const photoRotation = {min: -180, max: 180, step: 0.01, unitsPerPixel: 0.02}
export const facePlacement = () => ({height: faceFrame, x: 0, y: 0, rotation: 0, flip: false})
export function registerFace(eye: ImagePoint, chin: ImagePoint, targetEye: ImagePoint, targetChin: ImagePoint) {
  // Image coordinates are relative to the image centre in units of height,
  // positive down. Target coordinates use metres and positive up.
  const height = (targetEye.y - targetChin.y) / (chin.y - eye.y)
  if (!Number.isFinite(height) || height < 0.01 || height > 100 || chin.y - eye.y < 0.01)
    throw Error('Mark the chin below the eye line.')
  const x = targetEye.x - eye.x * height,
    y = targetEye.y + eye.y * height
  if (![x, y].every(n => Number.isFinite(n) && Math.abs(n) <= 100)) throw Error('Crop the photo closer to the face.')
  return {height, x, y, rotation: 0}
}
export function validateReference(item: ReferenceInput) {
  if (
    typeof item.name !== 'string' ||
    !Number.isFinite(item.height) ||
    item.height < 0.01 ||
    item.height > 100 ||
    ![item.x, item.y].every(v => Number.isFinite(v) && Math.abs(v) <= 100) ||
    typeof item.flip !== 'boolean'
  )
    throw Error('Invalid reference image alignment')
  if (item.rotation !== undefined && (!Number.isFinite(item.rotation) || Math.abs(item.rotation) > 180))
    throw Error('Invalid reference rotation')
  if (item.camera !== undefined) {
    const c = item.camera
    if (
      typeof c?.ortho !== 'boolean' ||
      Object.entries(cameraLimits).some(([key, [min, max]]) => !Number.isFinite(c[key]) || c[key] < min || c[key] > max)
    )
      throw Error('Invalid reference camera')
  }
}

export function registration(crown: ImagePoint, feet: ImagePoint, bodyHeight: number) {
  // Input points are measured in image heights from its top centre.
  const height = bodyHeight / (feet.y - crown.y)
  if (!Number.isFinite(height) || height <= 0 || height > 100 || Math.abs(feet.x * height) > 100)
    throw Error('Mark the feet below the top of the head.')
  return {height, x: -feet.x * height, y: (feet.y - 1) * height}
}

export const cameraDefaults = {ortho: true, focal: 68, size: 100, yaw: 0, pitch: 0, roll: 0, x: 0, y: 0}
export const cameraLimits = {
  focal: [12, 250],
  size: [25, 300],
  yaw: [-90, 90],
  pitch: [-80, 80],
  roll: [-90, 90],
  x: [-10, 10],
  y: [-10, 10],
  frame: [0.05, 100],
  pivot: [0, 5],
}
