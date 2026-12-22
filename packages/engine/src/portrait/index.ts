import {eyeOverlays} from './eye-accessories.ts'
import {inheritSource} from '../studio/material-slots.ts'
import {eyeKeys} from './eye-settings.ts'
import {periocular} from './periocular.ts'
import * as T from 'three'
import {follower, sat} from './surface.ts'
import {createAccents} from './accents.ts'
import {facialHair} from './follicles.ts'
import {beardStrands} from './beard.ts'
import {pigmentation} from './pigment.ts'
import {eyes} from './eyes.ts'
import {hair} from './hair.ts'
import {articulation} from './articulation.ts'
import {attachments} from './attachment.ts'
import {browStyle} from './brows.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {PortraitFrame, PortraitHead, PortraitOptions, PortraitSource} from '../types/portrait.ts'

/**
 * Portrait accessories fitted to the welded neutral template.
 * Add group to the figure, then call update(posed, options) before drawing.
 * A true return means the linear RGB multiplier tint changed in place.
 * Hair choices are bun, crop and none. The frame range runs from -1 to +1.
 * Both skin and hairColor are linear THREE.Color values.
 */
export function createPortrait(
  data: PortraitSource,
  closure: T.Vector2 | null | undefined,
): {
  group: T.Group
  tint: Float32Array
  update(m: PortraitFrame, options: PortraitOptions): boolean
  moveEyes(head: PortraitHead, positions: NumericArray, pupil?: number): void
  previewEyes(look: Record<string, unknown>): void
  dispose(): void
} {
  const group = new T.Group()
  group.name = 'Portrait'
  const follow = follower(data.anchor, group)
  const pigment = pigmentation(data.anchor)
  const finish = createAccents(data.anchor, pigment)
  const stubble = facialHair(data, group)
  const beard = beardStrands(data, group)
  const socket = periocular(data, finish)
  const eye = eyes(data, group)
  const groom = hair(data, group)
  const surfaces = eyeOverlays(group)
  const articulate = articulation(group),
    attach = attachments(data, group)
  function setLids(head: PortraitHead | undefined): void {
    if (closure) closure.set(head?.raw[head.layout.blinkLeft] ?? 0, head?.raw[head.layout.blinkRight] ?? 0)
  }
  let current: {frame: number; options: PortraitOptions; head: PortraitHead | undefined} | undefined
  function moveEyes(head: PortraitHead, positions: NumericArray, pupil: number = 0): void {
    follow(positions, head.anchor)
    setLids(head)
    eye.update(current!.frame, current!.options, head, pupil)
    articulate.update(head, current!.options)
    surfaces.update(head, current!.options)
    socket.update(head, false)
  }
  function update(m: PortraitFrame, options: PortraitOptions): boolean {
    // Small changes to the body frame score would regenerate every brow
    // strand and pigment mask. Keep the portrait style until release.
    const f = options.bodyEditing && current ? current.frame : sat(0.5 + 0.5 * options.frame)
    const head = m.head ?? m.rest?.head
    follow(m.positions, head?.anchor)
    group.visible = options.mode !== 'wire'
    setLids(head)
    current = {frame: f, options, head}
    eye.update(f, options, head, m.preview?.pupil ?? 0)
    groom.update(options)
    stubble(head?.anchor ?? data.anchor, options)
    beard(head?.anchor ?? data.anchor, options)
    articulate.update(head, options)
    surfaces.update(head, options)
    const brow = browStyle(options, f, head?.brows)
    attach(head, brow, m.preview?.scalp)
    const dirty = finish.update(options, pigment.update(f, options.hair, brow.density * (1 - brow.strength)), brow)
    return socket.update(head, dirty)
  }
  function dispose(): void {
    surfaces.dispose()
    articulate.dispose()
    groom.dispose()
    const materials = new Set(eye.materials)
    group.traverse((obj: T.Object3D & {geometry?: T.BufferGeometry; material?: T.Material | T.Material[]}) => {
      obj.geometry?.dispose()
      if (obj.material) materials.add(obj.material)
    })
    for (const material of materials as Set<T.MeshStandardMaterial>) {
      material.map?.dispose()
      material.dispose()
    }
    group.removeFromParent()
    group.clear()
  }
  function previewEyes(look: Record<string, unknown>): void {
    if (!current || !inheritSource(look)) return
    for (const key of eyeKeys) current.options[key] = look[key]
    eye.update(current.frame, current.options, current.head)
  }
  return {group, tint: socket.tint, update, moveEyes, previewEyes, dispose}
}
