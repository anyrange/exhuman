// Which part of the body each spot of a render shows, for the numbers of `exh render.diff`.
import {Vector3, type Camera} from 'three'
import type {AreaMap} from '../host/difference.ts'
import {at, treeOf} from './mesh.ts'
import type {Part} from './regions.ts'
import type {Drawn} from './scene.ts'

export const AREAS = ['face', 'hair', 'torso', 'hips', 'arms', 'hands', 'legs', 'feet'] as const
type Area = (typeof AREAS)[number]

const areaOf: Record<Part, Area> = {
  head: 'face',
  neck: 'torso',
  chest: 'torso',
  waist: 'torso',
  hips: 'hips',
  'upper arm': 'arms',
  forearm: 'arms',
  hand: 'hands',
  thigh: 'legs',
  calf: 'legs',
  foot: 'feet',
}

/** Fine enough for a hand, coarse enough that the vertices of a body leave few gaps. */
const CELL = 5
const GARMENT_POINTS = 12_000

export function areaMap({skin, worn, hair}: Drawn, camera: Camera, width: number, height: number): AreaMap {
  const w = Math.ceil(width / CELL),
    h = Math.ceil(height / CELL),
    cells = new Uint8Array(w * h),
    depth = new Float32Array(w * h).fill(Infinity),
    point = new Vector3()
  const put = ([x, y, z]: readonly [number, number, number], area: Area) => {
    point.set(x, y, z).project(camera)
    const column = Math.floor(((point.x + 1) / 2) * w),
      row = Math.floor(((1 - point.y) / 2) * h)
    if (column < 0 || column >= w || row < 0 || row >= h || Math.abs(point.z) > 1) return
    const cell = row * w + column
    if (point.z >= depth[cell]!) return
    depth[cell] = point.z
    cells[cell] = AREAS.indexOf(area) + 1
  }
  const parts = skin.regions.map(({part}) => areaOf[part])
  for (let v = 0; v < skin.region.length; v++) put(at(skin.surface.positions, v), parts[skin.region[v]!]!)
  const tree = treeOf(skin.surface)
  for (const {surface} of worn) {
    const count = surface.positions.length / 3
    for (let v = 0; v < count; v += Math.max(1, Math.floor(count / GARMENT_POINTS))) {
      const spot = at(surface.positions, v)
      if (tree.closest(...spot, 0.4)) put(spot, parts[skin.region[skin.surface.indices[tree.face]!]!]!)
    }
  }
  if (hair) for (let v = 0; 3 * v < hair.positions.length; v++) put(at(hair.positions, v), 'hair')
  return {width: w, height: h, cells: filled(cells, w, h)}
}

/** Closes the gaps between vertices: an empty cell between filled ones takes the area of a neighbour. */
function filled(cells: Uint8Array, w: number, h: number): Uint8Array {
  let now = cells
  for (let pass = 0; pass < 2; pass++) {
    const next = now.slice()
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        if (now[i]) continue
        const near = [now[i - 1]!, now[i + 1]!, now[i - w]!, now[i + w]!].filter(Boolean)
        if (near.length >= 2) next[i] = near[0]!
      }
    now = next
  }
  return now
}
