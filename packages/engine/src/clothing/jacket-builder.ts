import type {WardrobeBody} from '../types/conform.ts'
import type {CutFrame, PanelBuilder, PanelGroup, PanelPoint} from '../types/garments.ts'
import {waistHeight} from './pattern-fit.ts'

// Author seams with independent vertices so sharp turns retain a crease.
// Groups map directly onto the editor's named regions and material slots.
export function jacketBuilder(frame: Partial<CutFrame>): PanelBuilder {
  const positions: number[] = [],
    uv: number[] = [],
    regions: string[] = [],
    faces = new Map<string, number[]>()
  function regionFaces(index: number) {
    const key = regions[index]
    let list = faces.get(key)
    if (!list) {
      list = []
      faces.set(key, list)
    }
    return list
  }
  return {
    waist: waistHeight(frame),
    scale: (frame.stature || 170) / 170,
    positions,
    uv,
    regions,
    vertex(region: string, xyz: PanelPoint, u = 0, v = 0) {
      const i = positions.length / 3
      if (xyz.isVector3) xyz.toArray(positions, 3 * i)
      else positions.push(xyz[0], xyz[1], xyz[2])
      uv.push(u, v)
      regions.push(region)
      return i
    },
    tri(a: number, b: number, c: number) {
      regionFaces(a).push(a, b, c)
    },
    quad(a: number, b: number, c: number, d: number) {
      regionFaces(a).push(a, b, c, a, c, d)
    },
    finish() {
      const groups: PanelGroup[] = []
      let size = 0
      for (const [name, data] of faces) {
        groups.push({name, start: size, count: data.length})
        size += data.length
      }
      const indices = new Uint32Array(size)
      for (const {name, start} of groups) indices.set(faces.get(name)!, start)
      if (!positions.every(Number.isFinite) || !uv.every(Number.isFinite))
        throw Error('A tailored panel has invalid coordinates.')
      return {positions: new Float32Array(positions), uv: new Float32Array(uv), indices, regions, groups}
    },
  }
}

// Height of the deltoid crown in the fitting pose. Use a narrow band around
// the pivot so a longer arm or a higher neck doesn't add a shoulder pad.
export function shoulderHeight(
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: Pick<CutFrame, 'positions' | 'joints'>,
  waist: number,
  mm: number,
): number {
  const p = frame.positions
  let total = 0
  for (const side of ['l', 'r']) {
    const j = body.jointNames.indexOf('upperarm_' + side) * 3
    const x = frame.joints[j],
      y = frame.joints[j + 1],
      z = frame.joints[j + 2]
    let high = y
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i] - x) < 12 * mm && Math.abs(p[i + 2] - z) < 36 * mm && p[i + 1] < y + 100 * mm)
        high = Math.max(high, p[i + 1])
    }
    total += high === y ? y + 70 * mm : high
  }
  return (0.5 * total - waist) / mm
}
