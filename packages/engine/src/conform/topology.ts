import {epicExportNotice} from '../app/export-notice.ts'
import {assembly} from '../dna/archive.ts'
import {faceLayout} from '../dna/face.ts'
import {Reader} from '../dna/format.ts'
import {zipSync, strToU8} from 'fflate'
import type {Zippable} from 'fflate'
import type {FaceLayout, FaceSnapshotField} from '../types/rig.ts'
import type {ConformSlot, FaceConformSlot, TemplateLayout} from '../types/conform.ts'

export const slots: Record<ConformSlot, string> = {
  combined: 'Full character',
  body: 'Body',
  head: 'Head',
  teeth: 'Teeth',
  eyeLeft: 'Left eye',
  eyeRight: 'Right eye',
}
const cache = new Map<string, Promise<TemplateLayout>>()
function indexList(r: Reader, count?: number): Uint32Array {
  const len = r.u32()
  if (count !== undefined && len !== count) throw Error('Template layout size mismatch')
  return Uint32Array.from({length: len}, () => r.u32())
}
async function topology(slot: string): Promise<TemplateLayout> {
  let meta: FaceLayout, ids: Uint32Array | null | undefined
  if (slot === 'combined' || slot === 'body') {
    const a = await assembly(),
      k = slot + '0'
    ids = slot === 'body' ? (a.bodyIndex0 as Uint32Array) : null
    meta = {
      name: slot + '_lod0_mesh',
      count: ids?.length || a.counts[0],
      layout: a[k + 'Topology'] as Uint8Array,
      uv: a[k + 'UV'] as Uint8Array,
    }
  } else meta = await faceLayout(slot as FaceSnapshotField)
  const uvReader = new Reader(meta.uv),
    n = uvReader.u32()
  const uv = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) uv[i * 2] = uvReader.float()
  uvReader.expect(n)
  for (let i = 0; i < n; i++) uv[2 * i + 1] = uvReader.float()
  uvReader.done()
  const reader = new Reader(meta.layout)
  const vertex = indexList(reader),
    tex = indexList(reader, vertex.length)
  indexList(reader, vertex.length)
  const faces = new Int32Array(4 * reader.u32()).fill(-1)
  let triangleCount = 0
  for (let i = 0; i < faces.length; i += 4) {
    const size = reader.u32()
    triangleCount += size - 2
    if (size !== 3 && size !== 4) throw Error('Unexpected template polygon')
    for (let j = i; j < i + size; j++) faces[j] = reader.u32()
  }
  return {slot, count: meta.count, name: meta.name, ids, uv, vertex, tex, faces, triangleCount}
}
export function layout(slot: string): Promise<TemplateLayout> {
  if (!Object.hasOwn(slots, slot)) throw Error('Choose a template slot')
  if (!cache.has(slot)) cache.set(slot, topology(slot))
  return cache.get(slot)!
}

export function templateOBJ(t: TemplateLayout, p: ArrayLike<number>): string {
  if (p.length !== 3 * t.count) throw Error('Template geometry changed vertex count')
  const lines = [
    '# exhuman · Creator template, neutral space, Y up, centimetres',
    '# Preserve point order or UV correspondence.',
    'o ' + t.name,
  ]
  for (let i = 0; i < p.length; i += 3) lines.push('v ' + p[i] + ' ' + p[i + 1] + ' ' + p[i + 2])
  for (let i = 0; i < t.uv.length; i += 2) lines.push('vt ' + t.uv[i] + ' ' + t.uv[i + 1])
  for (let i = 0; i < t.faces.length; i += 4) {
    let s = 'f'
    for (let j = i; j < i + 4; j++) {
      const id = t.faces[j]
      if (id >= 0) s += ' ' + (t.vertex[id] + 1) + '/' + (t.tex[id] + 1)
    }
    lines.push(s)
  }
  return lines.join('\n') + '\n'
}
export async function templatePositions(
  slot: string,
  rest: ArrayLike<number>,
  neutral: Record<FaceConformSlot, Float32Array>,
): Promise<Float32Array> {
  if (slot === 'combined') return Float32Array.from(rest, x => x * 100)
  if (slot === 'body') {
    const {ids} = await layout('body')
    return Float32Array.from({length: ids!.length * 3}, (_, i) => rest[ids![(i / 3) | 0] * 3 + (i % 3)] * 100)
  }
  return neutral[slot as FaceConformSlot].slice()
}
export async function templatePackage(
  rest: ArrayLike<number>,
  neutral: Record<FaceConformSlot, Float32Array>,
): Promise<Uint8Array> {
  const files: Zippable = {}
  for (const slot of Object.keys(slots)) {
    const t = await layout(slot)
    const p = await templatePositions(slot, rest, neutral)
    files[slot + '.obj'] = strToU8(templateOBJ(t, p))
  }
  files['README.txt'] = strToU8(
    [
      'exhuman · Creator template parts',
      '',
      'These untextured neutral meshes use centimetres and the Y axis points up.',
      'combined.obj has the welded body and head in body space.',
      'body.obj uses the separate body order. The four face parts use the facial rig’s neutral coordinates.',
      'In a DCC, edit the neutral shape, keeping each part’s vertex order or original UVs.',
      'Keep the four face parts together when applying a transform.',
      'Choose Conform mesh to reopen individual OBJ files. Use the full mesh or separate parts.',
      'For editable poses and materials, keep your .exhuman project.',
      ...epicExportNotice,
    ].join('\n'),
  )
  return zipSync(files, {level: 3})
}
