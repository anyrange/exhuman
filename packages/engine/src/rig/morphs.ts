import type {HeadRuntime} from '../types/engine.ts'
import type {HeadSettings} from '../types/state.ts'
import type {ExpressionPose, ExpressionShape, PreviewPose, RigProgress} from '../types/rig.ts'
import epicTables from '../epic/tables.ts'
const poses: ExpressionPose[] = epicTables['rig/mapping.json']
import {gzipSync, gunzipSync} from 'fflate'
import {LIDS, LASH} from '../head/archive.ts'
export {poses}
export const shapeVersion = 1,
  shapeStride = (LIDS + LASH) * 3
const header = 16,
  bytes = header + 4 * shapeStride * poses.length
const tag = 0x41524b31
export function poseRaw(rawControls: string[], channels: Record<string, number>, amount = 1): Float32Array {
  const raw = new Float32Array(263)
  for (const [key, v] of Object.entries(channels)) {
    const index = rawControls.indexOf(key)
    if (index < 0) throw Error('Missing mapped control ' + key)
    raw[index] = Math.min(1, Math.max(0, amount * v))
  }
  return raw
}
async function fitBuffer(
  head: HeadRuntime,
  settings: Partial<HeadSettings>,
  progress?: RigProgress,
): Promise<ArrayBuffer> {
  const pose = head.previewPose(settings) as PreviewPose
  const neutral = pose(new Float32Array(263))
  const buffer = new ArrayBuffer(bytes)
  const view = new DataView(buffer)
  view.setUint32(0, tag)
  view.setUint32(4, shapeVersion, true)
  view.setUint32(8, poses.length, true)
  view.setUint32(12, shapeStride, true)
  for (const [i, entry] of poses.entries()) {
    const dst = new Float32Array(buffer, header + 4 * i * shapeStride, shapeStride)
    pose(poseRaw(head.rawControls, entry.channels), dst)
    let peak = 0
    for (let j = 0; j < dst.length; j++) {
      const delta = dst[j] - neutral[j]
      // Lower than one micrometre. Suppress floating point FK noise so
      // dormant regions have exactly zero displacement in sparse glTF.
      dst[j] = Math.abs(delta) < 1e-6 ? 0 : delta
      peak = Math.max(peak, Math.abs(dst[j]))
    }
    if (!Number.isFinite(peak) || peak > 0.4 || peak < 0.000001) throw Error('Unstable pose ' + entry.name)
    if (progress && i % 4 === 0) await progress(i + 1, poses.length)
  }
  return buffer
}
export async function fittedShapes(
  head: HeadRuntime,
  settings: Partial<HeadSettings>,
  progress?: RigProgress,
): Promise<Uint8Array> {
  return gzipSync(new Uint8Array(await fitBuffer(head, settings, progress)), {level: 1, mtime: 0})
}
const shapeViews = (buffer: ArrayBufferLike, offset = 0): ExpressionShape[] =>
  poses.map(({name}, i) => ({
    name,
    delta: new Float32Array(buffer as ArrayBuffer, offset + header + i * 4 * shapeStride, shapeStride),
  }))
/** The fitted expressions for one export, without the archive a saved rig keeps. */
export async function transientShapes(
  head: HeadRuntime,
  settings: Partial<HeadSettings>,
  progress?: RigProgress,
): Promise<ExpressionShape[]> {
  return shapeViews(await fitBuffer(head, settings, progress))
}
export function decodeShapes(data: Uint8Array | ArrayBuffer): ExpressionShape[] {
  const packed = new Uint8Array(
    (data as Uint8Array).buffer || data,
    (data as Uint8Array).byteOffset || 0,
    data.byteLength,
  )
  const bad = (): never => {
    throw Error('Incompatible expression shape data. Rebuild the local rig.')
  }
  if (packed.length < 32 || new DataView(packed.buffer, packed.byteOffset).getUint32(packed.length - 4, true) !== bytes)
    bad()
  const bin = gunzipSync(packed, {out: new Uint8Array(bytes)}),
    v = new DataView(bin.buffer, bin.byteOffset)
  if (
    bin.byteLength !== bytes ||
    v.getUint32(0) !== tag ||
    v.getUint32(4, true) !== shapeVersion ||
    v.getUint32(8, true) !== poses.length ||
    v.getUint32(12, true) !== shapeStride
  )
    bad()
  const arr = shapeViews(bin.buffer, bin.byteOffset)
  for (const x of arr) if (!x.delta.every(v => Math.abs(v) < 0.4)) bad()
  return arr
}
