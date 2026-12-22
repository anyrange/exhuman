import type {Camera, Material, Mesh, MeshPhysicalMaterial, Object3D} from 'three'
import type {GlassesPass, GlassesRenderer} from '../../types/night-tops.ts'
import {previewPart, regions} from './glasses.ts'

// Even a slightly transmissive rim makes Three redraw the opaque scene
// into a multisampled HDR texture. Use the acetate shader's ambient fallback
// in the editor. Leave clear openings, and respect darker user tints with
// ordinary alpha blending. Captures retain the authored optical materials.
export function glassesPass(renderer: GlassesRenderer): GlassesPass {
  const saved = new Map<MeshPhysicalMaterial, number>()
  function prepare(material: Material): void {
    const part = previewPart(material)
    if (!part || !material.visible || saved.has(material as MeshPhysicalMaterial)) return
    saved.set(material as MeshPhysicalMaterial, (material as MeshPhysicalMaterial).transmission)
    ;(material as MeshPhysicalMaterial).transmission = 0
    if (part === 'lenses' && material.opacity <= regions.lenses.material.opacity) material.visible = false
  }
  function visit(object: Object3D): void {
    if (!(object as Mesh).isMesh) return
    if (Array.isArray((object as Mesh).material)) ((object as Mesh).material as Material[]).forEach(prepare)
    else prepare((object as Mesh).material as Material)
  }
  function render(scene: Object3D, camera: Camera, live?: boolean): void {
    if (!live || saved.size) return renderer.render(scene, camera)
    try {
      // Apply before scene.onBeforeRender clones hair-shadow receivers.
      scene.traverseVisible(visit)
      return renderer.render(scene, camera)
    } finally {
      for (const [material, transmission] of saved) {
        material.visible = true
        material.transmission = transmission
      }
      saved.clear()
    }
  }
  return {render}
}
