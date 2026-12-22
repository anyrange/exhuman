// What the engine hangs on three.js objects, so no module reads `userData` as `any`.
//
// three.js declares `userData` as `Record<string, any>` on Object3D, BufferGeometry, Material and
// Texture; declaration merging cannot narrow it. Read it through the interfaces below:
//   const data = mesh.userData as ObjectUserData
//   if (data.previewGarmentId != null) …
// Every key is optional: an object only carries the keys its producer set. The producers are
// named on each key; a key read under two names (`exhumanGarment`, legacy `ultrahumanGarment`)
// is listed under both.
import type {Color, IUniform, Material, Vector2, Vector4} from 'three'

/** Marks a garment's group or exported mesh (`clothing/workspace.ts`, `studio/rig-export.ts`). */
export interface GarmentOwner {
  id: string
  type: string
  name: string
  /** Export only: the garment was exported from a snapshot instead of the rigged assembly. */
  snapshot?: boolean
  /** Export only. */
  inactiveMarks?: unknown
}

/** `userData` of meshes and groups. */
export interface ObjectUserData {
  /** Garment owner of a group or exported mesh; read by `studio/floor.ts`, `clothing/export.ts`, `hair-studio/index.ts`. */
  exhumanGarment?: GarmentOwner
  /** The same owner as written by projects saved before the rename. */
  ultrahumanGarment?: GarmentOwner
  /** Decoded motion preview mesh → wardrobe item id (`motion/preview-cache.ts`). */
  previewGarmentId?: string
  /** Frustum hint of a preview mesh (`clothing/preview-geometry.ts`). */
  outOfView?: boolean
  /** A pullover grid that already holds a settled drape (`clothing/tailored.ts`). */
  preSettled?: boolean
  /** Eye surfaces added for the live preview; rig export skips them (`portrait/eye-accessories.ts`). */
  eyePreview?: true
  /** Jewelry binding joint name and side (`clothing/jewelry.ts`). */
  jewelryJoint?: string
  side?: string
  /** Toe and finger nail plates: the joint they follow (`extremities/toe-plates.ts`, `extremities/finger-nails.ts`). */
  toeJoint?: string
  fingerJoint?: string
  /** Toe plate group flags (`extremities/toe-plates.ts`). */
  footDetail?: true
  seated?: true
  /** Export root: rig and credit metadata (`studio/rig-export.ts`). */
  exhuman?: Record<string, unknown>
  /** Export root: garments included in and omitted from the file (`studio/rig-export.ts` `garmentReport`). */
  exhumanGarments?: {included: unknown[]; omitted: unknown[]}
}

/** `userData` of the live camera, written each frame (`studio/stage.ts`, `studio/quality-pipeline.ts`). */
export interface CameraUserData {
  /** `false` while drawing a still: deferred temporal samples are skipped. */
  studioViewport?: boolean
  dragging?: boolean
  /** Geometric error scale of the adaptive preview (≥ 1). */
  previewError?: number
  /** Render scale of the adaptive preview (≤ 1). */
  previewScale?: number
}

/** `texture.userData.keyFlag`: the key light's flag projector (`studio/key-flag.ts`). */
export interface KeyFlag {
  axis: Vector4
  ends: Vector2
  tint: Color
}

/** A material whose runtime `defines` map is populated and mutated (`studio/*`, `clothing/night/*`). */
export type DefinedMaterial = Material & {defines: Record<string, unknown>}

/** Uniforms of a shader material or an `onBeforeCompile` hook, one entry per name: `Uniforms<{deep: number}>`. */
export type Uniforms<T> = {[K in keyof T]: IUniform<T[K]>}
