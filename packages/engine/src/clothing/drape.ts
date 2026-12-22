import {bodySurface} from '../head/body-surface.ts'
import {isPullover} from './definitions.ts'
import {requestBake} from './bake-request.ts'
import type {SavedDrape} from '../types/wardrobe.ts'
import type {GarmentItem} from '../types/state.ts'

// A bake is a displacement field over the authored cut. Keep it separate from
// live pins and material edits. Re-baking always starts from the original fit.
const seed = 2166136261
const scale = 100000 // 0.01 mm
function hash(values: ArrayLike<number>, factor = 1, h = seed) {
  for (let i = 0; i < values.length; i++) h = Math.imul(h ^ Math.round(values[i] * factor), 16777619)
  return (h >>> 0).toString(16).padStart(8, '0')
}
export const fullFitKey = (rest: ArrayLike<number>) => hash(rest, 10000)
export function fitKey(
  rest: Float32Array,
  body: {engine?: string; anchor?: ArrayLike<number> | null},
  item: Pick<GarmentItem, 'type'>,
) {
  // Headwear and imported patterns can depend on the portrait itself.
  const anchor = body.engine === 'epic' && !['custom', 'glasses', 'beanie'].includes(item.type) ? body.anchor : null
  return hash(bodySurface(rest, anchor, item.type !== 'skirt'), 10000)
}
export function cutKey(
  rest: Float32Array,
  cut: {indices: ArrayLike<number>; positions: ArrayLike<number>; lap?: unknown},
  type: string | undefined,
  fit = fullFitKey(rest),
) {
  // The sweater front can be recut without changing a single index.
  // Keep old offsets suspended and leave other garments' keys intact.
  // The neutral pleat layout supersedes the pre-swept hem. Salt its
  // topology only, as the pattern positions depend on the current pose.
  // Seated and standing pleats have the same indices, but their displacements
  // are defined in different rest frames. Never carry a drape across them.
  const topology = hash(cut.indices, 1, cut.lap ? seed + 2 : type === 'pleated' ? seed + 1 : seed)
  return fit + (isPullover(type as string) ? hash(cut.positions, 10000, parseInt(topology, 16)) : topology)
}
export function drapeKey(
  cutId: string,
  item: Pick<GarmentItem, 'type' | 'regions' | 'pattern'>,
  pattern: unknown = item.pattern,
  bands?: unknown,
) {
  const settings = Object.values(item.regions).map(r => [r.fit, r.physical])
  const inputs: unknown[] = [item.type, settings]
  if (item.type === 'sweater') inputs.push('foldover-1')
  if ((pattern as {pleats?: unknown} | null | undefined)?.pleats) inputs.push('pressed-pleats-1')
  if (pattern) inputs.push(pattern)
  if ((bands as unknown[] | null | undefined)?.length) inputs.push(bands)
  return cutId + hash(new TextEncoder().encode(JSON.stringify(inputs)))
}

export function normalizeDrape(record: unknown): SavedDrape {
  const {version, key, rotations, offsets} = (record ?? {}) as {
    version?: unknown
    key?: unknown
    rotations?: unknown
    offsets?: unknown
  }
  if (
    version !== 1 ||
    typeof key !== 'string' ||
    !/^[a-f0-9]{24}$/.test(key) ||
    !Array.isArray(rotations) ||
    !rotations.length ||
    rotations.length % 4 ||
    rotations.length > 16384 ||
    !rotations.every(x => Number.isFinite(x) && Math.abs(x) <= 1.001) ||
    typeof offsets !== 'string' ||
    !offsets.length ||
    offsets.length % 8 ||
    offsets.length > 800000 ||
    /[^A-Za-z0-9+/]/.test(offsets)
  )
    throw Error('Invalid garment bake.')
  return {version, key, rotations: rotations.slice(), offsets}
}
export function packDrape(
  {key, base, rotations}: {key: string; base: ArrayLike<number>; rotations: ArrayLike<number>},
  positions: unknown,
) {
  if (!Array.isArray(positions) || positions.length !== base.length)
    throw Error('NeDO returned a different garment mesh.')
  const bytes = new Uint8Array(base.length * 2),
    view = new DataView(bytes.buffer)
  for (let i = 0; i < base.length; i++) {
    const n = Math.round((positions[i] - base[i]) * scale)
    if (!Number.isFinite(positions[i]) || !Number.isFinite(n) || Math.abs(n) > 32767)
      throw Error('NeDO returned an unstable drape.')
    view.setInt16(i * 2, n, true)
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return normalizeDrape({version: 1, key, rotations: Array.from(rotations), offsets: btoa(binary)})
}
export function readDrape(record: Pick<SavedDrape, 'offsets'>) {
  const data = atob(record.offsets),
    delta = new Float32Array(data.length / 2)
  for (let i = 0; i < delta.length; i++) {
    const low = data.charCodeAt(i * 2),
      high = data.charCodeAt(i * 2 + 1)
    delta[i] = (((low | (high << 8)) << 16) >> 16) / scale
  }
  return delta
}

export function solveDrape(
  input: {positions: ArrayLike<number>},
  signal: AbortSignal | undefined,
  progress: ((value: number) => void) | undefined,
  rebuild = false,
  interactive = true,
) {
  return requestBake(
    '/api/clothing/bake',
    input,
    signal,
    progress,
    rebuild,
    msg => {
      if (
        !Array.isArray(msg.positions) ||
        msg.positions.length !== input.positions.length ||
        !msg.positions.every(Number.isFinite)
      )
        throw Error('Invalid garment fit.')
      return msg
    },
    interactive,
  )
}
