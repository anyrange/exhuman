import * as T from 'three'
import {validFlowMap, unpackFlowMap, packFlowMap} from './flow-map.ts'
import {readLocalGLB} from '../wardrobe/import.ts'
import {wigFit} from './wig-fit.ts'
import {surfaceFibers} from './surface-flow.ts'
import {followMesh, rootHold, groupFibers} from './flow.ts'
import {compressSolve, N, stride, guides, hasLockIds} from './curves.ts'
import {meshSolve} from './mesh-solve.ts'
import type {RawGroom} from '../types/B13.ts'
import type {
  FlowMapData,
  HairAsset,
  HairTypedArray,
  HairTypedArrayCtor,
  RefineEdit,
  ShapeEdit,
  SolvedCurves,
  StrandOnlyAsset,
  StudioGroom,
  WigAsset,
  WigFit,
  WigFitSettings,
} from '../types/B14.ts'

export async function readWig(
  file: File,
): Promise<{positions: Float32Array; indices: Uint32Array; flowMap: FlowMapData | undefined; fit: WigFit | undefined}> {
  if (file.size > 96e6) throw Error('Use a wig under 96 MB.')
  let root: T.Object3D
  if (/\.obj$/i.test(file.name)) {
    const {OBJLoader} = await import('three/addons/loaders/OBJLoader.js')
    root = new OBJLoader().parse(await file.text())
  } else root = await readLocalGLB(file)
  root.updateMatrixWorld(true)
  let n = 0,
    m = 0,
    map: T.Texture<{width?: number; height?: number} | undefined> | null | undefined
  root.traverse(o => {
    if (!(o as T.Mesh).isMesh) return
    const base = ((o as T.Mesh).material as T.MeshStandardMaterial | undefined)?.map as
      | T.Texture<{width?: number; height?: number} | undefined>
      | null
      | undefined
    map =
      base && (o as T.Mesh).geometry.attributes[base.channel ? 'uv' + base.channel : 'uv'] && (!n || base === map)
        ? base
        : null
    n += (o as T.Mesh).geometry.attributes.position.count
    m += (o as T.Mesh).geometry.index?.count ?? (o as T.Mesh).geometry.attributes.position.count
  })
  if (!n || m % 3 || m > 6000000 || n > 6000000) throw Error('Choose a triangulated hair-only mesh under 2M triangles.')
  const positions = new Float32Array(n * 3),
    indices = new Uint32Array(m)
  const p = new T.Vector3(),
    texel = new T.Vector2()
  const coords = map?.image?.width && map.image.height && m <= 600000 ? new Float32Array(m * 2) : null
  if (coords && map!.matrixAutoUpdate) map!.updateMatrix()
  let v = 0,
    f = 0
  root.traverse(o => {
    if (!(o as T.Mesh).isMesh) return
    const a = (o as T.Mesh).geometry.attributes.position,
      b = (o as T.Mesh).geometry.index
    const uv = coords && (o as T.Mesh).geometry.attributes[map!.channel ? 'uv' + map!.channel : 'uv']
    for (let j = 0; j < (b?.count ?? a.count); j++) {
      const id = b ? b.getX(j) : j
      if (coords) {
        texel.fromBufferAttribute(uv as T.BufferAttribute, id).applyMatrix3(map!.matrix)
        coords[2 * f] = texel.x
        coords[2 * f + 1] = map!.flipY ? texel.y : 1 - texel.y
      }
      indices[f++] = v + id
    }
    for (let j = 0; j < a.count; j++)
      p.fromBufferAttribute(a, j)
        .applyMatrix4(o.matrixWorld)
        .toArray(positions, 3 * v++)
    ;(o as T.Mesh).geometry.dispose()
    for (const mat of [(o as T.Mesh).material].flat()) {
      for (const map of Object.values(mat)) if ((map as T.Texture | null)?.isTexture) (map as T.Texture).dispose()
      mat.dispose()
    }
  })
  const flowMap = coords
    ? (packFlowMap(map!.image as Parameters<typeof packFlowMap>[0], coords) as FlowMapData)
    : undefined
  return {positions, indices, flowMap, fit: wigFit({positions, indices})}
}

// HAI2 inserts signed per-curve lock IDs before the 16-bit links so the
// arrays stay 4-byte aligned even for odd strand counts. Keep HAI1 exact
// for legacy assets, whose bytes are used as content-addressed keys.
// Textured imports use HAI3. Append packed UVs and luminance after the
// regular curve payload. The 3 additional words describe dimensions and IDs.
// HAI4 adds one coverage byte per face. Bit 0 stores lock presence, bit 1
// enables the per-station taper on a solved scalp-supported groom.
const HAI1 = 0x48414931,
  HAI2 = 0x48414932,
  HAI3 = 0x48414933,
  HAI4 = 0x48414934

// HAI5 contains portrait-local curves only. The header records samples per
// curve, guide count, follower count and the presence of signed lock labels.
// Follicle IDs are source metadata and may repeat. Only links index guides.
const HAI5 = 0x48414935,
  followers = 20000
function strandFields(locked: boolean | number): [keyof StrandOnlyAsset, HairTypedArrayCtor, number][] {
  const fields: [keyof StrandOnlyAsset, HairTypedArrayCtor, number][] = [
    ['src', Float32Array, guides * stride],
    ['fibers', Float32Array, followers * stride],
    ['follicleIds', Uint32Array, followers],
  ]
  if (locked) fields.push(['guideLockId', Int32Array, guides], ['renderLockId', Int32Array, followers])
  fields.push(['links', Uint16Array, followers])
  return fields
}
const strandSize = (fields: [keyof StrandOnlyAsset, HairTypedArrayCtor, number][]): number =>
  fields.reduce((n, [, type, count]) => n + type.BYTES_PER_ELEMENT * count, 20)
function checkStrands({src, fibers, links}: Pick<StrandOnlyAsset, 'src' | 'fibers' | 'links'>): void {
  if (links.some(id => id >= guides)) throw Error('Invalid hair guide reference.')
  // Apply the same metre bounds as resample() to directly authored curves.
  for (const paths of [src, fibers])
    for (let i = 0; i < paths.length; i++) if (!(Math.abs(paths[i]) <= 5)) throw Error('Invalid curve coordinates.')
}
function encodeStrands(obj: StrandOnlyAsset): ArrayBuffer {
  if (obj.positions !== undefined || obj.indices !== undefined || obj.flowMap !== undefined || obj.widths !== undefined)
    throw Error('A strand-only asset cannot contain a wig mesh, flow map or width samples.')
  const locked = hasLockIds(obj as Parameters<typeof hasLockIds>[0], guides, followers),
    fields = strandFields(locked)
  for (const [name, type, count] of fields)
    if (!(obj[name] instanceof type) || (obj[name] as HairTypedArray).length !== count)
      throw Error('Invalid strand-only hair ' + name + '.')
  checkStrands(obj)
  const buf = new ArrayBuffer(strandSize(fields))
  new Uint32Array(buf, 0, 5).set([HAI5, N, guides, followers, Number(locked)])
  let pos = 20
  for (const [name, type, count] of fields) {
    new type(buf, pos, count).set(obj[name] as HairTypedArray)
    pos += count * type.BYTES_PER_ELEMENT
  }
  return buf
}
function decodeStrands(buf: ArrayBuffer): StrandOnlyAsset {
  const [, samples, n, m, flag] = new Uint32Array(buf, 0, 5)
  const fields = strandFields(flag)
  if (samples !== N || n !== guides || m !== followers || flag > 1 || buf.byteLength !== strandSize(fields))
    throw Error('Invalid strand-only hair file.')
  const obj = {strandOnly: true} as unknown as Record<string, unknown>
  let pos = 20
  for (const [name, type, count] of fields) {
    obj[name] = new type(buf, pos, count)
    pos += (obj[name] as HairTypedArray).byteLength
  }
  checkStrands(obj as unknown as StrandOnlyAsset)
  return obj as unknown as StrandOnlyAsset
}

// Pair the decoded geometry with the recipe before installing either one.
export function validateGroomAsset(g: StudioGroom, asset: HairAsset | null | undefined): void {
  if ((g.cut === 'custom') !== !!asset || !!g.strandOnly !== !!asset?.strandOnly || (g.strandOnly && g.pending))
    throw Error('The hairstyle and its source asset do not match.')
  if (asset && !g.pending && !asset.src) throw Error('The hairstyle has no solved strands.')
  // Older solved meshes can contain fewer guides than the recipe limit.
  if (asset?.src && asset.src.length < guides * stride) {
    const count = asset.src.length / stride,
      missing = ([id]: [number, ...number[]]) => id >= count
    if (
      g.lockGroups?.some(group => group.guides.some(id => id >= count)) ||
      g.guideWidths?.some((v, i) => i >= count && v !== 100) ||
      g.edits?.some(
        e =>
          (e.op === 'Shape' && (e as unknown as ShapeEdit).hits.some(missing)) ||
          (e.op === 'Refine' && (e as unknown as RefineEdit).locks.some(missing)),
      )
    )
      throw Error('The hairstyle references a missing hair guide.')
  }
}

function assetSize(v: number, f: number, n: number, m: number, locked: boolean): number {
  return 20 + (v + f + n + m * stride + (locked ? n / stride + m : 0)) * 4 + m * 2
}
export function encodeAsset(obj: HairAsset): ArrayBuffer {
  if (obj.strandOnly === true) return encodeStrands(obj)
  if (obj.strandOnly || obj.follicleIds !== undefined) throw Error('Invalid strand-only hair asset.')
  const n = obj.src?.length || 0,
    m = obj.links?.length || 0
  const locked = hasLockIds(obj as Parameters<typeof hasLockIds>[0], n / stride, m)
  if (n % stride || n > guides * stride || m > 20000 || !!m !== !!n || (obj.fibers?.length ?? 0) !== m * stride)
    throw Error('Invalid hair curve counts.')
  const map = obj.flowMap
  if (map && !validFlowMap(map as Parameters<typeof validFlowMap>[0], obj.indices.length))
    throw Error('Invalid hair flow map.')
  if (
    obj.widths !== undefined &&
    (!map?.coverage || !m || !(obj.widths instanceof Uint8Array) || obj.widths.length !== m * N)
  )
    throw Error('Invalid hair width samples.')
  const extra = map
    ? 12 + map.uv.byteLength + map.gray.byteLength + (map.coverage?.length ?? 0) + (obj.widths?.length ?? 0)
    : 0
  const buf = new ArrayBuffer(assetSize(obj.positions.length, obj.indices.length, n, m, locked) + extra)
  new Uint32Array(buf, 0, 5).set([
    map?.coverage ? HAI4 : map ? HAI3 : locked ? HAI2 : HAI1,
    obj.positions.length,
    obj.indices.length,
    n,
    m,
  ])
  let pos = 20
  if (map) {
    new Uint32Array(buf, pos, 3).set([map.width, map.height, Number(locked) + (obj.widths ? 2 : 0)])
    pos += 12
  }
  for (const a of [
    obj.positions,
    obj.indices,
    obj.src,
    obj.fibers,
    obj.guideLockId,
    obj.renderLockId,
    obj.links,
    map?.uv,
    map?.gray,
    map?.coverage,
    obj.widths,
  ])
    if (a) {
      new (a.constructor as HairTypedArrayCtor)(buf, pos, a.length).set(a)
      pos += a.byteLength
    }
  return buf
}
export function decodeAsset(bytes: ArrayBuffer | ArrayBufferView): HairAsset {
  const buf =
    bytes instanceof ArrayBuffer
      ? bytes
      : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  if (buf.byteLength < 20) throw Error('Invalid wig file.')
  const [magic, v, f, n, m] = new Uint32Array(buf, 0, 5)
  if (magic === HAI5) return decodeStrands(buf)
  const mapped = magic === HAI3 || magic === HAI4
  if (mapped && buf.byteLength < 32) throw Error('Invalid hair flow map.')
  const [width, height, flag] = mapped ? new Uint32Array(buf, 20, 3) : [0, 0, 0]
  if (mapped && (!width || !height || width > 1024 || height > 1024 || flag > (magic === HAI4 ? 3 : 1) || (!m && flag)))
    throw Error('Invalid hair flow map.')
  const locked = magic === HAI2 || !!(flag & 1)
  const extra = mapped ? 12 + f * 4 + width * height + (magic === HAI4 ? f / 3 + (flag & 2 ? N * m : 0) : 0) : 0
  if (
    (magic !== HAI1 && !mapped && !locked) ||
    (locked && !n) ||
    !v ||
    !f ||
    v % 3 ||
    f % 3 ||
    v > 18e6 ||
    f > 6e6 ||
    n % stride ||
    n > guides * stride ||
    m > 20000 ||
    !!m !== !!n ||
    buf.byteLength !== assetSize(v, f, n, m, locked) + extra
  )
    throw Error('Invalid wig file.')
  let pos = mapped ? 32 : 20
  function read<T extends HairTypedArray>(type: HairTypedArrayCtor<T>, count: number): T {
    const arr = new type(buf, pos, count)
    pos += arr.byteLength
    return arr
  }
  const obj: WigAsset = {positions: read(Float32Array, v), indices: read(Uint32Array, f)}
  if (n) {
    obj.src = read(Float32Array, n)
    obj.fibers = read(Float32Array, m * stride)
    if (locked) {
      obj.guideLockId = read(Int32Array, n / stride)
      obj.renderLockId = read(Int32Array, m)
    }
    obj.links = read(Uint16Array, m)
  }
  if (mapped) obj.flowMap = {width, height, uv: read(Uint16Array, 2 * f), gray: read(Uint8Array, width * height)}
  if (magic === HAI4) obj.flowMap!.coverage = read(Uint8Array, f / 3)
  if (flag & 2) obj.widths = read(Uint8Array, m * N)
  if (
    obj.indices.some(i => i >= v / 3) ||
    obj.links?.some(i => i >= n / stride) ||
    [obj.positions, obj.src, obj.fibers].some(a => a?.some(x => !Number.isFinite(x)))
  )
    throw Error('Corrupt hair geometry.')
  return obj
}

export function fittedGeometry(data: Pick<WigAsset, 'positions' | 'indices'>, s: WigFitSettings): T.BufferGeometry {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(data.positions.slice(), 3))
  geo.setIndex(new T.BufferAttribute(data.indices, 1))
  geo.rotateX((s.pitch * Math.PI) / 180)
  geo.rotateY((s.yaw * Math.PI) / 180)
  geo.computeBoundingBox()
  const box = geo.boundingBox!,
    center = box.getCenter(new T.Vector3()),
    size = box.getSize(new T.Vector3())
  if (size.x < 1e-7 || size.y < 1e-7 || size.z < 1e-7) throw Error('The wig needs three-dimensional volume.')
  const scale = (0.22 / size.x) * s.scale * 0.01
  geo.translate(-center.x, -box.max.y, -center.z)
  geo.scale(scale, scale * s.height * 0.01, scale * s.depth * 0.01)
  geo.translate(s.x * 0.001, 1.737 + s.y * 0.001, s.z * 0.001)
  if (s.hairline || s.drape || s.sweep) {
    // Work in head-local meters. Fade the two corrections before they meet
    // at the nape so adjusting the chest never drags the roots forward.
    const p = geo.attributes.position,
      v = new T.Vector3(),
      ease = T.MathUtils.smoothstep
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      const below = 1.61 - v.y
      const front = ease(v.z, -0.028, 0.064)
      const lower = ease(below, 0.075, 0.36) * front
      const angle = (((s.hairline || 0) * Math.PI) / 180) * (1 - ease(below, -0.05, 0.03)) * ease(v.z, -0.07, 0.04)
      const radius = v.y - 1.61
      v.y = 1.61 + radius * Math.cos(angle) - v.z * Math.sin(angle)
      v.z = radius * Math.sin(angle) + v.z * Math.cos(angle) + (s.drape || 0) * 0.001 * lower
      v.x += (s.sweep || 0) * 0.001 * lower
      p.setXYZ(i, v.x, v.y, v.z)
    }
    geo.computeBoundingBox()
  }
  geo.computeVertexNormals()
  return geo
}
export const fitDefaults: WigFitSettings = {
  scale: 100,
  height: 100,
  depth: 100,
  x: 0,
  y: 0,
  z: 0,
  pitch: 0,
  yaw: 0,
  parting: 0,
  follow: true,
  comb: false,
  bangs: false,
}

// Apply defaults only on a new solve. Imported styles keep their authored finish.
export function finishSolve(s: StudioGroom, curves: SolvedCurves): StudioGroom {
  // Keep short, scalp-supported cuts in place during head turns. Only
  // the last few samples should move freely.
  const finish: Partial<StudioGroom> = curves.widths
    ? {frizz: 0, hold: 94, gloss: 40, clump: 0, width: 133, coverage: 145, renderMode: 'strands'}
    : s.fit!.follow
      ? {frizz: 2, hold: rootHold(curves.fibers), gloss: 36, clump: 8, width: 115, coverage: 132}
      : s.fit!.comb
        ? {frizz: 3, hold: 40, gloss: 34, clump: 16, width: 115}
        : s.fit!.longLocks
          ? {frizz: 5, hold: 40, gloss: 36, clump: 25, width: 115}
          : {}
  // Painted lengths and named selections refer to the old guide topology.
  const {rootOffsets, guideWidths, lockGroups, ...rest} = s
  return {...rest, ...finish, pending: false, density: curves.links.length, edits: []}
}

export function solve(
  geo: T.BufferGeometry,
  fit: WigFitSettings,
  progress: (percent: number) => void,
  signal: AbortSignal,
  flowMap?: FlowMapData,
  radius?: unknown,
): Promise<SolvedCurves> {
  if (signal.aborted) throw Error('Solve cancelled')
  if (radius && flowMap?.coverage && fit.follow && !fit.parting && !fit.longLocks) {
    const surface = surfaceFibers(geo, flowMap, radius as Parameters<typeof surfaceFibers>[2])
    if (surface)
      return Promise.resolve({...(groupFibers as (f: unknown) => SolvedCurves)(surface.fibers), widths: surface.widths})
  }
  const positions = (geo.attributes.position.array as Float32Array).slice(),
    indices = new Int32Array(geo.index!.array)
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1]
    positions[i + 1] = -positions[i + 2]
    positions[i + 2] = y - 1.61
  }
  const mesh = {
    positions,
    indices,
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
    baseColorLinear: [0.16, 0.08, 0.05],
  }
  if (flowMap) {
    Object.assign(mesh, unpackFlowMap(flowMap, indices.length))
  }
  const params = {
    frontAxis: 4,
    partingMode: fit.parting,
    seed: 317,
    strandCount: 20000,
    pointsPerCurve: 24,
    flowPrecision: 2,
    rootRadiusMm: 0.108,
    tipRadiusMm: 0.028,
    volumeLoft: 1,
    headClearanceMm: 1.5,
    threadMode: 'half',
  }
  return meshSolve(mesh, params, progress, signal).then(groom =>
    fit.follow ? followMesh(groom as RawGroom, fit) : compressSolve(groom as RawGroom, fit),
  )
}
