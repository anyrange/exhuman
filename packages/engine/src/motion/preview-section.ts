import {Vector3} from 'three'
import {poseFromFit} from '../head/index.ts'
import {readClip} from './clip.ts'
import {loadRoutine} from './routines.ts'
import {animateIdentity} from './frame.ts'
import {createDynamics} from '../dynamics/engine.ts'
import {createLayer} from '../clothing/layers.ts'
import {prepareContacts} from '../clothing/contact.ts'
import {encodePreview} from './preview-encode.ts'
import type {FaceShape} from '../types/B06.ts'
import type {EncodedFrame, PostingScope, PreviewCage, PreviewKey, PreviewMeshEntry, SectionInput} from '../types/B12.ts'

declare const self: PostingScope

export async function bake({
  body,
  model,
  state,
  items,
  template,
  fit,
  cuff,
  db,
  tracks,
  start,
  end,
  fps,
  warm,
  overlap,
}: SectionInput): Promise<void> {
  const clip = await loadRoutine(template, id => readClip(id, tracks[id]), db.raw)
  body.dynamicPreview = true
  body.head = {previewPose: (settings: FaceShape) => poseFromFit(db, body.anchor, settings, fit)}
  for (const cages of [model.rest.breastCages, model.rest.gluteCages]) {
    for (const cage of (cages as PreviewCage[] | null | undefined) ?? []) {
      for (const v of [cage.root, cage.normal, ...cage.rest, ...cage.upright])
        Object.setPrototypeOf(v, Vector3.prototype)
    }
  }
  const actor = animateIdentity(body, model, state, clip, {ground: false})
  const sim = createDynamics(body, model),
    instances = new Map()
  const layerFor = (id: string) => instances.get(id)
  const {length} = clip
  const encode = encodePreview(),
    samples: PreviewKey[] = [],
    transfer: ArrayBuffer[] = []

  // Waistband anchors supply pressure during the body solve. Free vertices
  // will be replaced by NeDO after all sections are joined.
  const garments = items.slice().reverse()
  // Run in order including the preceding settle and overlap samples.
  const first = start - warm - overlap
  for (let i = first; i < end; i++) {
    const t = i / fps
    // @ts-expect-error clothing/contact.ts (B24) is untyped: its layer lookup default takes no id
    const tools = {...prepareContacts({items}, layerFor, model), cuff, contactTime: ((i - first) * 1000) / fps}
    // @ts-expect-error clothing/contact.ts (B24) is untyped: its inferred garment loads are not GarmentLoad
    const frame = sim.step(actor.pose(i < 0 ? length + t : t), state.dynamics, tools, t)
    const layers: unknown[] = [],
      meshes: PreviewMeshEntry[] = []
    for (const item of garments) {
      let g = instances.get(item.id)
      if (!g) {
        // @ts-expect-error clothing/layers.ts (B24) is untyped: refresh and prepared have no defaults
        g = createLayer(body, item, frame, layers.length, () => model)
        instances.set(item.id, g)
      }
      g.update(frame, item, i === first ? 0 : 1 / fps, '', layers)
      if (g.cloth) layers.push(g.cloth)
      for (const mesh of g.group.children) meshes.push({mesh, id: item.id})
    }
    self.postMessage({step: true})
    if (i < start - overlap) continue
    const sample = encode(frame as EncodedFrame, meshes)
    samples.push(sample)
    for (const a of [...sample.positions, ...sample.strain, sample.knit]) if (a) transfer.push(a.buffer as ArrayBuffer)
  }
  self.postMessage({samples, start}, transfer)
}
