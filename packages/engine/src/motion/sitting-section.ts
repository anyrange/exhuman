// A persistent worker owns one fitted actor and outfit. Only its current
// interval is in flight. The first key beyond each interval permits smooth
// interpolation without requiring a second worker to finish first.
import {takeTrack, bakeFaceKeys} from './take.ts'
import {openBake} from '../dynamics/cache.ts'
import {Vector3} from 'three'
import {poseFromFit} from '../head/index.ts'
import {readClip} from './clip.ts'
import {seatedTrack} from './sitting.ts'
import {animateIdentity} from './frame.ts'
import {createDynamics} from '../dynamics/engine.ts'
import {createLayer} from '../clothing/layers.ts'
import {fittedBandKeys, prepareContacts} from '../clothing/contact.ts'
import {encodePreview} from './preview-encode.ts'
import {previewHair} from '../hair-studio/preview.ts'
import {N} from '../hair-studio/curves.ts'
import type {FaceShape} from '../types/B06.ts'
import type {
  CapturedTake,
  EncodedFrame,
  PreviewCage,
  PreviewInput,
  PreviewKey,
  PreviewMeshEntry,
  SectionInput,
} from '../types/B12.ts'

export async function sittingSection(input: SectionInput) {
  const {body, model, state, items, fit, cuff, db, tracks, stride, groom, take} = input
  const clip = take ? await takeTrack(take, tracks) : seatedTrack(tracks.Sitting, await readClip('Idle', tracks.Idle))
  body.head = {rawControls: db.raw, previewPose: (settings: FaceShape) => poseFromFit(db, body.anchor, settings, fit)}
  for (const cages of [model.rest.breastCages, model.rest.gluteCages]) {
    for (const cage of (cages as PreviewCage[] | null | undefined) ?? []) {
      for (const v of [cage.root, cage.normal, ...cage.rest, ...cage.upright])
        Object.setPrototypeOf(v, Vector3.prototype)
    }
  }
  const cached = take?.bytes && openBake(take.bytes, model, body)
  const actor = cached
    ? {pose: cached.sample}
    : animateIdentity(body, model, state, clip, {ground: false, faceTrack: take ? !!take.raw : !state.sittingBodyOnly})
  const bakeFace = take && bakeFaceKeys(input as PreviewInput & {take: CapturedTake})
  const sim = createDynamics(body, model),
    instances = new Map()
  const layerFor = (id: string) => instances.get(id)
  const garments = items.slice().reverse(),
    encode = encodePreview()
  const bands = fittedBandKeys({items})
  const fps = clip.fps / stride
  function dress(time: number, reset: boolean) {
    const pose = actor.pose(time, reset)
    const tools = cached
      ? null
      : // @ts-expect-error clothing/contact.ts (B24) is untyped: its layer lookup default takes no id
        {...state.controls, ...prepareContacts({items}, layerFor, model), cuff, contactTime: time * 1000}
    // The captured feet already contain their own support and pressure.
    // The standing stance pass would put them back on the floor.
    if (reset) sim.reset()
    const frame = cached
      ? pose
      : take?.physics
        ? // @ts-expect-error clothing/contact.ts (B24) is untyped: its inferred garment loads are not GarmentLoad
          sim.step(pose, state.dynamics, tools, time)
        : // @ts-expect-error clothing/contact.ts (B24) is untyped: its inferred garment loads are not GarmentLoad
          sim.garments(pose, state.dynamics, tools)
    const layers: unknown[] = [],
      meshes: PreviewMeshEntry[] = []
    for (const item of garments) {
      let g = instances.get(item.id)
      if (!g) {
        // @ts-expect-error clothing/layers.ts (B24) is untyped: refresh and prepared have no defaults
        g = createLayer(body, item, frame, layers.length, () => model)
        instances.set(item.id, g)
      }
      g.update(frame, item, reset ? 0 : 1 / fps, '', layers, null, item.pattern ? bands : null)
      if (g.cloth) layers.push(g.cloth)
      for (const mesh of g.group.children) meshes.push({mesh, id: item.id})
    }
    return {frame, meshes}
  }
  // Bind the skirt to a consistent lap, even when starting at a heel lift.
  dress(0, true)
  return ({start, end}: {start: number; end: number}, progress: (fraction: number) => void) => {
    const samples: PreviewKey[] = [],
      transfer: ArrayBuffer[] = []
    // Only legacy guides run here. The stream coordinator owns the lock
    // rig so its history survives parallel workers and disk page reloads.
    const hairStride = take ? Math.max(1, Math.round(fps / 5)) : 5
    const advance = groom && !groom.rig && previewHair(body, model.head, groom, fps / hairStride, 4)
    let previous: PreviewKey | undefined, previousKey!: number
    sim.clearGarments()
    const first = start - (take ? 2 : 1)
    for (let i = first; i <= end; i++) {
      const t = Math.min(clip.length, i < 0 ? (take ? 0 : clip.length + i / fps) : i / fps)
      const {frame, meshes} = dress(t, i === first)
      if (i < start) continue
      const sample = encode({...frame, dynamics: frame.dynamics ?? {loads: [0, 0]}} as EncodedFrame, meshes)
      if (bakeFace && samples.length) {
        const prev = samples.at(-1)!
        bakeFace(prev, sample, (i - 1) * stride)
        for (const delta of prev.expressions!) transfer.push(delta.buffer as ArrayBuffer)
      }
      if (advance && ((i - start) % hairStride === 0 || i === end)) {
        sample.motion = advance(
          frame,
          t,
          // @ts-expect-error hair-studio/preview.ts (B14) is untyped: its layer list default infers never[]
          meshes.map(({mesh: {geometry: g}}) => ({positions: g.attributes.position.array, index: g.index.array})),
        )
        if (groom.fibers) {
          sample.contact = advance.contacts(groom.fibers)
          sample.contactSize = Math.ceil((groom.fibers.ids.length * N) / 1024) * 4096
          transfer.push(sample.contact!.buffer as ArrayBuffer)
        }
        transfer.push(sample.motion!.buffer as ArrayBuffer)
        if (previous)
          for (let k = previousKey + 1; k < i; k++) {
            const key = samples[k - start],
              f = (k - previousKey) / (i - previousKey)
            const a = previous.motion!,
              b = sample.motion!,
              c = (key.motion = new Float32Array(a.length))
            for (let j = 0; j < a.length; j++) c[j] = a[j] + f * (b[j] - a[j])
            transfer.push(c.buffer)
            key.contact = f < 0.5 ? previous.contact : sample.contact
            key.contactSize = sample.contactSize
          }
        previous = sample
        previousKey = i
      }
      samples.push(sample)
      for (const a of [...sample.positions, ...sample.strain, sample.knit])
        if (a) transfer.push(a.buffer as ArrayBuffer)
      progress((i - start + 1) / (end - start + 1))
    }
    return {samples, transfer}
  }
}
