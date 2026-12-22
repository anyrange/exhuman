import {envelope} from './preview-bounds.ts'
import {restoreFaceKey} from './take.ts'
import {blendContacts} from '../hair-studio/follower-contact.ts'
import {Quaternion} from 'three'
import {createPatch, finishPatch} from '../dynamics/refine.ts'
import {normals} from '../math/mesh.ts'
import {layerLightTrack} from '../clothing/layer-light.ts'
import {validFan} from './preview-fan.ts'
import {knitLength, samePreviewLayout} from './preview-layout.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {RefinementPatch} from '../types/frame.ts'
import type {PatchBody} from '../types/posing.ts'
import type {
  CapturedTake,
  DecodedFrame,
  DecodeRequest,
  PreviewChannels,
  PreviewItem,
  PreviewKey,
  PreviewLayout,
  PreviewSection,
  PreviewTrack,
} from '../types/motion.ts'

function mix(out: Float32Array, a: Float32Array, b: Float32Array, t: number): void {
  if (!t) {
    out.set(a)
    return
  }
  for (let j = 0; j < a.length; j++) out[j] = a[j] + t * (b[j] - a[j])
}
function mixFan(out: Uint8Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  if (!t) {
    out.set(a)
    return
  }
  for (let j = 0; j < a.length; j++) out[j] = Math.round(a[j] + t * (b[j] - a[j]))
}
function interpolate(out: PreviewChannels, a: PreviewKey, b: PreviewKey, t: number, join?: unknown): PreviewChannels {
  for (let j = 0; j < a.positions.length; j++) mix(out.positions[j], a.positions[j], b.positions[j], t)
  for (let j = 0; j < a.strain.length; j++) if (a.strain[j]) mix(out.strain[j]!, a.strain[j]!, b.strain[j]!, t)
  if (a.knit) mix(out.knit!, a.knit, b.knit!, t)
  if (join) blendContacts(out.contact!, join as ArrayLike<number>, join as ArrayLike<number>, 0)
  else if (a.contact) blendContacts(out.contact!, a.contact, b.contact!, t)
  if (a.motion) mix(out.motion!, a.motion, b.motion!, t)
  mix(out.joints, a.joints, b.joints, t)
  mix(out.raw, a.raw, b.raw, t)
  for (let i = 0; i < a.rotations.length; i += 4)
    // @ts-expect-error three types slerpFlat's buffers as number[]; it reads and writes typed arrays alike
    Quaternion.slerpFlat(out.rotations, i, a.rotations, i, b.rotations, i, t)
  out.loads = a.loads.map((x, i) => x + (b.loads[i] - x) * t)
  out.pupil = (a.pupil ?? 0) + ((b.pupil ?? 0) - (a.pupil ?? 0)) * t
  return out
}

// Each section runs a few steps before its start and overlaps the previous
// section. Blend those matching time samples, including the last-to-first join.
export function joinSections(sections: PreviewSection[], overlap: number): PreviewTrack {
  const layouts: PreviewLayout[] = [],
    ids = new Map<PreviewLayout, number>(),
    samples: PreviewKey[] = []
  for (const section of sections) {
    for (const sample of section.samples) {
      const layout = sample.layout!
      if (!ids.has(layout)) {
        const id = layouts.findIndex(l => samePreviewLayout(l, layout))
        ids.set(layout, id < 0 ? layouts.push(layout) - 1 : id)
      }
      sample.id = ids.get(layout)
      delete sample.layout
    }
    samples.push(...section.samples.slice(overlap))
  }
  for (const section of sections) {
    for (let i = 0; i < overlap; i++) {
      const k = (section.start - overlap + i + samples.length) % samples.length
      const a = samples[k],
        b = section.samples[i]
      const t = (i + 1) / (overlap + 1)
      if (a.id === b.id) {
        const w = t * t * (3 - 2 * t)
        interpolate(a, a, b, w)
        if (a.fan) mixFan(a.fan, a.fan, b.fan!, w)
      }
    }
  }
  return {samples, layouts}
}

export function previewDecoder(
  body: Pick<EpicArchive, 'anchor' | 'triangles'>,
  samples: PreviewKey[],
  layouts: PreviewLayout[],
  stride: number,
  track: CapturedTake | undefined,
  first = 0,
  items: PreviewItem[],
) {
  const patch = createPatch(body as PatchBody)
  const coarse = {positions: new Float32Array(body.anchor.length), normals: new Float32Array(body.anchor.length)}
  let layout: PreviewLayout,
    detail: RefinementPatch | null,
    size: number,
    knitSize: number,
    light: ReturnType<typeof layerLightTrack>
  return ({index, buffer, boundary, hidden}: DecodeRequest): DecodedFrame => {
    const key = Math.floor(index / stride)
    const a = samples[key],
      b = samples[(key + 1) % samples.length],
      id = a.id!
    const header = layouts[id]
    if (header !== layout) {
      layout = header
      detail = layout.mask ? patch(layout.mask) : null
      if (detail) detail.weights.set(layout.weights!)
      knitSize = knitLength(layout)
      light = layerLightTrack(items, layout.meshes)
      size = a.positions.reduce((n, v) => n + v.length, 0) + a.positions[0].length + (a.motion?.length ?? 0) + knitSize
      for (const mesh of layout.meshes) size += mesh.count * (mesh.attributes.strain ? 4 : 3)
    }
    const step = index % stride,
      global = first + index
    const interval = track ? Math.min(stride, track.count - 1 - global + step) : stride
    const next = a.id === b.id ? b : a,
      blend = step / (interval || 1)
    const join = boundary && boundary.id === id && key === samples.length - 2 && step
    const last = join ? boundary : next,
      t = join ? step / stride : blend
    if (
      (a.knit?.length ?? 0) !== knitSize ||
      (next.knit?.length ?? 0) !== knitSize ||
      (last.knit?.length ?? 0) !== knitSize
    )
      throw Error('Mismatched knit samples in garment preview')
    if (
      (a.fan !== undefined || last.fan !== undefined) &&
      (!validFan(a.fan, a.motion?.length) ||
        !validFan(last.fan, a.motion!.length) ||
        last.motion?.length !== a.motion!.length)
    )
      throw Error('Mismatched lock fan in hair preview')
    const supportOffset = size * 4 + (a.contactSize ?? 0)
    const fanOffset = supportOffset + 2 * (a.support?.byteLength ?? 0)
    const lightOffset = fanOffset + (a.fan?.byteLength ?? 0)
    const bytes = lightOffset + (light?.size ?? 0)
    if (buffer?.byteLength !== bytes) buffer = new ArrayBuffer(bytes)
    let offset = 0
    function take(n: number): Float32Array {
      const dst = new Float32Array(buffer!, offset * 4, n)
      offset += n
      return dst
    }
    const positions = a.positions.map(v => take(v.length))
    const strain = a.strain.map(v => v && take(v.length))
    const knit = knitSize ? take(knitSize) : undefined
    const motion = a.motion && take(a.motion.length)
    const contact = a.contact && new Uint8Array(buffer, size * 4, a.contactSize)
    const out = {
      index,
      id,
      buffer,
      positions,
      strain,
      knit,
      motion,
      contact,
      joints: a.joints.slice(),
      rotations: a.rotations.slice(),
      raw: a.raw.slice(),
    } as DecodedFrame
    interpolate(out, a, next, blend, a.joinContacts?.[step])
    if (light) {
      out.layerKey = light.key
      out.layerShadow = new Uint8Array(buffer, lightOffset, light.size)
      const start = light.read(a)
      mixFan(out.layerShadow, start, t ? light.read(last) : start, t)
    }
    if (a.fan) {
      out.fan = new Uint8Array(buffer, fanOffset, a.fan.length)
      mixFan(out.fan, a.fan, last.fan!, t)
    }
    if (a.support) {
      // Keep both 16-bit depths and their empty-column sentinels intact.
      // The shader blends in metres, at exactly the cloth's time and seam.
      const n = a.support.byteLength
      if (last.support?.byteLength !== n) throw Error('Mismatched garment support in hair preview')
      out.supportA = new Uint8Array(buffer, supportOffset, n)
      out.supportB = new Uint8Array(buffer, supportOffset + n, n)
      out.supportA.set(a.support)
      out.supportB.set(last.support)
      out.supportMix = t
    }
    if (step && a.expressions?.[step - 1])
      restoreFaceKey(out, a.expressions[step - 1], track!.raw!.subarray(global * 263, global * 263 + 263))
    if (join) {
      if (a.motion) mix(motion!, a.motion, boundary!.motion!, t)
      if (a.contact) blendContacts(contact!, a.contact, boundary!.contact!, t)
      for (let i = 6; i < positions.length; i++) mix(positions[i], a.positions[i], boundary.positions[i], t)
      for (let i = 0; i < strain.length; i++) if (strain[i]) mix(strain[i]!, a.strain[i]!, boundary!.strain[i]!, t)
      if (knit) mix(knit, a.knit!, boundary!.knit!, t)
    }
    out.bounds = layout.meshes.map((_, j) => envelope(a.positions[j + 6], last.positions[j + 6], t))
    out.shading = layout.meshes.map(({index, count, id}, j) => {
      const dst = take(count * 3)
      if (hidden?.includes(id)) {
        ;(out.deferred ??= []).push(j)
        return dst
      }
      return normals(positions[j + 6], index, dst)
    })
    out.normal = take(positions[0].length)
    if (detail) {
      detail.positions = positions[0]
      detail.normals = out.normal
      finishPatch(detail, coarse)
    } else normals(positions[0], body.triangles, out.normal)
    return out
  }
}
