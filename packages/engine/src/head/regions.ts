import {Euler} from 'three'
import {principalQuaternion, addRotation} from '../conform/alignment.ts'
import {blendPatch, projectRegions} from '../conform/face-projection.ts'
import type {Quaternion} from 'three'
import type {BoundFacePatch, FaceBlendSource, FaceRegion, FaceRegionState} from '../types/conform.ts'
import type {
  FaceRegions,
  FaceShape,
  HeadArchive,
  IdentitySolve,
  PatchState,
  RegionInfo,
  RegionMark,
} from '../types/head.ts'

const rad = 180 / Math.PI
const modes = ['proportions', 'features', 'both']
export const hasRegions = (h: FaceShape | null | undefined): boolean =>
  !!(
    h &&
    (h.appliedBlends?.length ||
      Object.keys(h.strokes || {}).length ||
      Object.keys(h.regionEdits || {}).length ||
      (h.creatorBlend &&
        Object.values(h.blend || {}).some(op => (Array.isArray(op) ? op : [op]).some(x => (x?.weight ?? 0) > 0))))
  )
const named = (db: Pick<HeadArchive, 'byName'>, id: string): number => {
  const index = db.byName[id]?.index
  if (!Number.isInteger(index)) throw Error('Unrecognized facial region.')
  return index
}

function angles(q: Quaternion): number[] {
  const e = new Euler().setFromQuaternion(q, 'ZYX')
  return [e.x * rad, e.y * rad, e.z * rad]
}
function orientation(sources: FaceBlendSource[], index: number): Quaternion {
  if (sources.length === 1) return sources[0].src[index].quaternion
  const moment = new Float64Array(16)
  for (const {src, weight} of sources) addRotation(moment, src[index].quaternion, weight)
  return principalQuaternion(moment)
}
function limit(x: number, lo: number, hi: number, soft: boolean): number {
  const edge = Math.min(hi, Math.max(lo, x))
  return soft ? edge + 10 * Math.tanh((x - edge) / 50) : edge
}

export function createRegions(
  model: {patches: BoundFacePatch[]; mean: Float32Array},
  db: Pick<HeadArchive, 'byName' | 'patches'>,
): FaceRegions {
  if (model.patches.length !== 22 || model.mean.length !== 92115)
    throw Error('The face editor requires the latest fitting data.')
  const origins = Float32Array.from(model.patches.flatMap(p => Array.from(p.origin)))
  const size = model.patches.reduce((sum, p) => sum + 3 * p.ids.length, 0)
  function details(state: PatchState[], buffer: Float32Array, scale = 1): void {
    buffer.fill(0)
    let k = 0
    for (const p of model.patches) {
      const n = 3 * p.ids.length
      for (const {patch, amount} of state[p.index].details) {
        const w = amount * patch.unit * scale
        if (w) for (let i = 0; i < n; i++) buffer[k + i] += w * patch.offsets[i]
      }
      k += n
    }
  }
  // The numeric ranges use the central 60% of the measured translation
  // span. A pose already outside this envelope must remain editable.
  function bounds(state: PatchState[], id: string): RegionInfo {
    const i = named(db, id),
      p = db.patches[i],
      t = state[i],
      l = p.limits
    const origin = Array.from(model.patches[i].origin)
    const translation = Array.from(t.translation),
      rotation = angles(t.quaternion)
    const edge = (a: number, b: number, k: number): number =>
      10 * (Math.fround(p.origin[k] + 0.1 * (0.8 * a + 0.2 * b)) - origin[k])
    return {
      origin,
      translation,
      rotation,
      scale: t.scale,
      min: l.min.map((x, k) => Math.min(translation[k], edge(x, l.max[k], k))),
      max: l.max.map((x, k) => Math.max(translation[k], edge(x, l.min[k], k))),
      minRotation: l.minRotation.map((x, k) => Math.min(rotation[k], x)),
      maxRotation: l.maxRotation.map((x, k) => Math.max(rotation[k], x)),
      minScale: Math.min(t.scale, l.minScale),
      maxScale: Math.max(t.scale, l.maxScale),
    }
  }
  function transform(
    state: PatchState[],
    id: string,
    kind: number,
    // any: a scale for kind 4, a three-vector otherwise; the checks below tell them apart
    value: any,
    {symmetry = true, bounds: bounded = true}: {symmetry?: boolean; bounds?: boolean} = {},
  ): PatchState[] {
    const i = named(db, id),
      p = db.patches[i],
      t = state[i],
      b = bounds(state, id)
    if (
      ![1, 2, 3, 4].includes(kind) ||
      (kind === 4 ? !(value > 0 && Number.isFinite(value)) : value?.length !== 3 || !value.every(Number.isFinite))
    )
      throw Error('Invalid facial transform.')
    const clamp = (v: number, lo: number, hi: number): number => (bounded ? limit(v, lo, hi, kind === 1) : v)
    const translation = b.translation,
      rotation = b.rotation
    if (kind === 4) t.scale = clamp(value, b.minScale, b.maxScale)
    else
      for (let k = 0; k < 3; k++) {
        if (kind === 3) rotation[k] = clamp(value[k], b.minRotation[k], b.maxRotation[k])
        else translation[k] = clamp(value[k] + (kind === 1 ? translation[k] : 0), b.min[k], b.max[k])
      }
    const midline = symmetry && p.mirror === id
    if (midline) {
      translation[0] = -10 * b.origin[0]
      rotation[1] = rotation[2] = 0
    }
    t.translation = translation
    t.rotation = rotation
    if (kind === 3 || midline)
      t.quaternion.setFromEuler(new Euler(rotation[0] / rad, rotation[1] / rad, rotation[2] / rad, 'ZYX'))
    if (symmetry && !midline) {
      // Reflect the absolute centre. Opposite neutral patches can have
      // slightly different origins, even on a symmetric edit.
      const j = named(db, p.mirror),
        opposite = state[j],
        other = model.patches[j].origin
      opposite.translation = translation.map(
        (x: number, k: number) => (k ? 1 : -1) * (x + 10 * b.origin[k]) - 10 * other[k],
      )
      opposite.rotation = [rotation[0], -rotation[1], -rotation[2]]
      const q = t.quaternion
      opposite.quaternion.set(q.x, -q.y, -q.z, q.w)
      opposite.scale = t.scale
    }
    return state
  }
  function blend(
    state: PatchState[],
    id: string,
    sources: FaceBlendSource[],
    mode = 'both',
    symmetry = true,
    absolute = false,
  ): PatchState[] {
    if (
      !modes.includes(mode) ||
      !sources.length ||
      sources.length > 3 ||
      sources.some(s => !Number.isFinite(s.weight) || s.weight < 0)
    )
      throw Error('Invalid face blend.')
    const global = id === 'global'
    const selected = global ? db.patches.filter(p => p.id !== 'neck') : [db.patches[named(db, id)]]
    if (!global && symmetry && selected[0].mirror !== id) selected.push(db.patches[named(db, selected[0].mirror)])
    // Opposite patches may overlap. Both use the neighbours' original
    // centres so blending the left side first cannot bias the right.
    const reference = selected.length === 2 ? state.map(t => ({translation: t.translation.slice()})) : state
    for (const p of selected) {
      const q = mode === 'features' ? undefined : orientation(sources, p.index)
      blendPatch(p, state, sources, mode, !global && !absolute, q, reference)
      if (q) state[p.index].rotation = angles(state[p.index].quaternion)
    }
    return state
  }
  function geometry(state: FaceRegionState[], detailScale = 1): Float32Array {
    const result = projectRegions(model as {patches: FaceRegion[]; mean: Float32Array}, state, detailScale)
    if (!result.every(Number.isFinite)) throw Error('Invalid face projection.')
    return result
  }
  return {size, bounds, transform, blend, geometry, origins, details}
}

export function applyTransforms(db: Pick<HeadArchive, 'byName'>, state: PatchState[], h: FaceShape): PatchState[] {
  for (const [id, row] of Object.entries(h.regionEdits || {})) {
    const p = state[named(db, id)]
    if (
      !Array.isArray(row) ||
      row.length !== 8 ||
      !row.every(x => Number.isFinite(x) && Math.abs(x) < 1000) ||
      row[0] < 0.01 ||
      row[0] > 10
    )
      throw Error('Invalid saved facial transform.')
    p.scale = row[0]
    p.translation = row.slice(1, 4)
    p.quaternion.fromArray(row, 4)
    if (Math.abs(p.quaternion.length() - 1) > 0.0001) throw Error('Invalid facial rotation.')
    const e = new Euler().setFromQuaternion(p.quaternion, 'ZYX')
    p.rotation = [e.x * rad, e.y * rad, e.z * rad]
  }
  return state
}
export function applyTransformEdit(
  db: HeadArchive,
  identity: IdentitySolve,
  h: FaceShape,
  before: FaceShape,
  mark: RegionMark,
  field: string,
  value: number | number[],
  soft: boolean | 'handle' = false,
): void {
  const state = identity(before)
  const kind = field === 'scale' ? 4 : field === 'rotation' ? 3 : soft === true ? 1 : 2
  if (kind === 1) {
    const t = state[named(db, mark.id)].translation
    value = (value as number[]).map((v, k) => v - t[k])
  }
  // The handle supplied an absolute, already bounded value. Applying the
  // model's hard clamp here as well would erase the gizmo's soft boundary.
  const bounded = soft === 'handle' || (soft && kind === 3)
  db.regions!.transform(state, mark.id, kind, value, bounded ? {...before, bounds: false} : before)
  h.regionEdits = {...before.regionEdits}
  for (const name of before.symmetry ? [mark.id, mark.mirror] : [mark.id]) {
    const p = state[named(db, name)]
    h.regionEdits[name] = [p.scale, ...p.translation, ...p.quaternion.toArray()]
  }
}
