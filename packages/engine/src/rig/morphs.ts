// @ts-nocheck -- phase-1 untyped; remove when typed (batch B03)
import epicTables from '../epic/tables.ts'
const poses = epicTables['rig/mapping.json']
import {gzipSync, gunzipSync} from 'fflate'
import {LIDS, LASH} from '../head/archive.ts'
export {poses}
export const shapeVersion = 1,
  shapeStride = (LIDS + LASH) * 3
const header = 16,
  bytes = header + 4 * shapeStride * poses.length
const tag = 0x41524b31
export function poseRaw(rawControls, channels, amount = 1) {
  const raw = new Float32Array(263)
  for (const [key, v] of Object.entries(channels)) {
    const index = rawControls.indexOf(key)
    if (index < 0) throw Error('Missing mapped control ' + key)
    raw[index] = Math.min(1, Math.max(0, amount * v))
  }
  return raw
}
export async function fittedShapes(head, settings, progress) {
  const pose = head.previewPose(settings)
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
  return gzipSync(new Uint8Array(buffer), {level: 1, mtime: 0})
}
export function decodeShapes(data) {
  const packed = new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength)
  const bad = () => {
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
  const arr = poses.map(({name}, i) => ({
    name,
    delta: new Float32Array(bin.buffer, bin.byteOffset + header + i * 4 * shapeStride, shapeStride),
  }))
  for (const x of arr) if (!x.delta.every(v => Math.abs(v) < 0.4)) bad()
  return arr
}
