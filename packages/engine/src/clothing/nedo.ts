import {addPleats, hemCoverage} from './pleat-physics.ts'
import {requestBake} from './bake-request.ts'
import {garmentURL, rememberBackend, supportedBackend} from './cloth-host.ts'
import type {GarmentInput, GarmentPacket, GarmentPart, SolveStats} from '../types/wardrobe.ts'
import type {PatternLayout} from '../types/garments.ts'
import type {WardrobeBody} from '../types/conform.ts'

export function encode(values: ArrayBufferView) {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength)
  if (bytes.toBase64) return bytes.toBase64()
  let data = ''
  for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(data)
}

export function decodeMotion(result: string) {
  if (Uint8Array.fromBase64) return new Float32Array(Uint8Array.fromBase64(result).buffer)
  const binary = atob(result),
    bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Float32Array(bytes.buffer)
}

// Each pattern keeps its UV seams for rendering. Sewn vertices share a
// single particle in the solver, including where multiple seams meet.
export function weld(pattern: Pick<PatternLayout, 'positions' | 'seams'>) {
  const parent = Int32Array.from({length: pattern.positions.length / 3}, (_, i) => i)
  function root(i: number) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (const [a, b, s] of pattern.seams) if (s?.strength !== 0) parent[root(a)] = root(b)
  const ids = new Map<number, number>(),
    groups: number[][] = []
  const map = parent.map((_, i) => {
    const r = root(i)
    if (!ids.has(r)) ids.set(r, groups.push([]) - 1)
    const id = ids.get(r)!
    groups[id].push(i)
    return id
  })
  return {map, groups}
}

function gather(out: number[], src: ArrayLike<number>, group: number[]) {
  for (let d = 0; d < 3; d++) {
    let sum = 0
    for (const i of group) sum += src[3 * i + d]
    out.push(sum / group.length)
  }
}

export function garmentInput(
  body: Pick<WardrobeBody, 'anchor' | 'triangles'>,
  frames: ArrayLike<number>[],
  parts: GarmentPart[],
): GarmentPacket {
  const indices: number[] = [],
    pins: number[] = [],
    positions: number[] = [],
    fabric: number[] = [],
    anchors: {poses: ArrayLike<number>[]; fixed: number[]}[] = [],
    folds: number[][] = [],
    tacks: number[][] = []
  let low = Infinity,
    high = -Infinity
  const maps = parts.map(({pattern, poses, item, extra = []}) => {
    const {map, groups} = weld(pattern)
    const offset = positions.length / 3
    const pinned = new Set([...pattern.pins, ...extra])
    for (const group of groups) {
      const id = positions.length / 3
      gather(positions, poses[0], group)
      const y = positions[3 * id + 1]
      low = Math.min(low, y)
      high = Math.max(high, y)
      const fixed = group.filter(i => pinned.has(i))
      if (fixed.length) {
        pins.push(id)
        anchors.push({poses, fixed})
      }
      const panel = pattern.groups[pattern.panelIds?.[group[0]!]]?.id
      const p = (item.regions[panel!] ?? item.regions.whole).physical
      const hem = hemCoverage(pattern, group[0])
      fabric.push(
        p.weight * (1 + hem),
        (1 + 3 * hem) * 2 ** ((p.bend - 40) / 25),
        2 ** (((p.warp + p.weft + p.shear) / 3 - 60) / 40),
        p.damping * 0.1,
      )
    }
    for (let i = 0; i < map.length; i++) map[i] += offset
    for (let i = 0; i < pattern.indices.length; i += 3) {
      const a = map[pattern.indices[i]],
        b = map[pattern.indices[i + 1]],
        c = map[pattern.indices[i + 2]]
      if (a !== b && a !== c && b !== c) indices.push(a, b, c)
    }
    if (pattern.pleats) addPleats(pattern as Parameters<typeof addPleats>[0], map, folds, tacks)
    return map
  })
  const targets: number[] = []
  for (let k = 0; k < frames.length; k++) for (const {poses, fixed} of anchors) gather(targets, poses[k], fixed)
  if (!pins.length) throw Error('Add a pinned edge or a pin to hold the garment.')
  // Keep a consistent collision topology over the full trajectory. Only
  // transfer the slice of the body that can reach the fabric.
  const vertices = new Map<number, number>(),
    bodyIndices: number[] = [],
    t = body.triangles
  const inside = new Uint8Array(body.anchor.length / 3)
  for (const p of frames)
    for (let i = 0; i < inside.length; i++) {
      const y = p[i * 3 + 1]
      if (y > low - 0.15 && y < high + 0.15) inside[i] = 1
    }
  for (let i = 0; i < t.length; i += 3) {
    if (!inside[t[i]] && !inside[t[i + 1]] && !inside[t[i + 2]]) continue
    for (let k = i; k < i + 3; k++) {
      if (!vertices.has(t[k])) vertices.set(t[k], vertices.size)
      bodyIndices.push(vertices.get(t[k])!)
    }
  }
  const xyz = new Float32Array(frames.length * vertices.size * 3)
  let j = 0
  for (const p of frames)
    for (const i of vertices.keys()) {
      xyz[j++] = p[3 * i]
      xyz[j++] = p[3 * i + 1]
      xyz[j++] = p[3 * i + 2]
    }
  const input: GarmentInput = {
    count: frames.length,
    indices,
    pins,
    bodyIndices,
    fabric,
    body: encode(xyz),
    positions: encode(Float32Array.from(positions)),
    targets: encode(Float32Array.from(targets)),
  }
  if (folds.length) input.folds = folds
  if (tacks.length) input.tacks = tacks
  return {input, maps}
}

export async function solveGarments(
  {input, maps}: GarmentPacket,
  signal: AbortSignal | undefined,
  progress: (value: number) => void = () => {},
  rebuild = false,
  interactive = true,
) {
  const {data, stats} = await requestBake(
    garmentURL,
    input,
    signal,
    progress,
    rebuild,
    msg => {
      const data = decodeMotion(msg.result!)
      const backend = msg.stats?.backend
      if (
        !supportedBackend(backend) ||
        data.length !== (input.count * 3 * input.fabric.length) / 4 ||
        !data.every(Number.isFinite)
      )
        throw Error('Invalid NeDO motion result.')
      return {data, stats: msg.stats as SolveStats}
    },
    interactive,
  )
  rememberBackend(stats.backend)
  const stride = (3 * input.fabric.length) / 4
  function read(part: number, key: number, out: Float32Array | number[]) {
    const map = maps[part]
    for (let i = 0; i < map.length; i++) {
      const j = key * stride + 3 * map[i]
      out[3 * i] = data[j]
      out[3 * i + 1] = data[j + 1]
      out[3 * i + 2] = data[j + 2]
    }
  }
  return {read, stats}
}

export async function settlePattern(
  packet: GarmentPacket,
  signal: AbortSignal | undefined,
  base: ArrayLike<number>,
  progress: ((value: number) => void) | undefined,
  rebuild = false,
  interactive = true,
) {
  const {read, stats} = await solveGarments(packet, signal, progress, rebuild, interactive)
  const positions = new Array(base.length)
  read(0, 0, positions)
  let total = 0
  for (let i = 0; i < base.length; i += 3)
    total += Math.hypot(positions[i] - base[i], positions[i + 1] - base[i + 1], positions[i + 2] - base[i + 2])
  stats.meanMovementMm = (3000 * total) / base.length
  return {positions, stats}
}
