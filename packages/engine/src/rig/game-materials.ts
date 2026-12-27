// Fewer draw calls and smaller textures for a game export. Only copies of the live materials change.
import type {GameHair, GameTextures} from '@exhuman/contracts'
import * as T from 'three'
import {drawable} from './fit-textures.ts'

type Standard = T.MeshStandardMaterial
const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'anisotropyMap'] as const
type Slot = (typeof slots)[number]
type Mapped = Standard & Partial<Record<Slot, T.Texture | null>>

function replaceMaterials(out: T.Object3D, replace: (material: T.Material, mesh: T.Mesh) => T.Material): void {
  out.traverse(object => {
    const mesh = object as T.Mesh
    if (!mesh.isMesh) return
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(material => replace(material, mesh))
      : replace(mesh.material, mesh)
  })
}

/** FNV-1a over the bytes: only pictures with the same number are compared byte by byte. */
function hash(bytes: ArrayLike<number>): number {
  let h = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193)
  return h >>> 0
}

interface Pixels {
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
}
function rawPixels(texture: T.Texture): Pixels | undefined {
  const image = texture.image as Partial<Pixels> | null
  return image?.data instanceof Uint8Array || image?.data instanceof Uint8ClampedArray ? (image as Pixels) : undefined
}

/**
 * Prepare the textures for the file: equal pictures become one, and with `jpeg` every picture whose
 * alpha nobody reads is written as a JPEG. The iris height in the alpha of the eyes stays.
 */
export function gameTextures(out: T.Object3D, format: Exclude<GameTextures, 'none'>): {dispose(): void} {
  const sources = new Map<string, {pixels: Pixels; source: T.Source<unknown>}[]>()
  const copies = new Map<string, T.Texture>(),
    materials = new Map<T.Material, T.Material>()
  const opaque = new Map<T.Source<unknown>, T.Source<unknown>>()
  const shared = (texture: T.Texture): T.Source<unknown> => {
    const pixels = rawPixels(texture)
    if (!pixels) return texture.source
    const key = [pixels.width, pixels.height, hash(pixels.data)].join('/'),
      list = sources.get(key) ?? []
    const same = list.find(({pixels: {data}}) => data === pixels.data || data.every((v, i) => v === pixels.data[i]))
    if (same) return same.source
    sources.set(key, [...list, {pixels, source: texture.source}])
    return texture.source
  }
  // A JPEG is drawn over black, so a picture with an alpha channel would darken.
  const flat = (source: T.Source<unknown>): T.Source<unknown> => {
    const done = opaque.get(source)
    if (done) return done
    const image = source.data as Pixels | CanvasImageSource
    let pixels: Uint8ClampedArray, width: number, height: number
    if (drawable(image)) {
      ;({width, height} = image)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d', {willReadFrequently: true})!
      context.drawImage(image, 0, 0)
      pixels = context.getImageData(0, 0, width, height).data
    } else {
      const raw = image as Pixels
      ;({width, height} = raw)
      pixels = new Uint8ClampedArray(raw.data)
    }
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
    const result = new T.Source({data: new Uint8Array(pixels.buffer), width, height})
    opaque.set(source, result)
    return result
  }
  const convert = (texture: T.Texture, slot: Slot, material: Mapped, mesh: T.Mesh): T.Texture => {
    const source = shared(texture)
    const {width, height} = source.data as {width: number; height: number}
    const seen = slot === 'map' && (material.transparent || material.alphaTest > 0 || mesh.name.endsWith(' eye'))
    const jpeg = format === 'jpeg' && !seen && width * height > 256 * 256 && texture.format === T.RGBAFormat
    if (!jpeg && source === texture.source) return texture
    const key = texture.uuid + jpeg
    let copy = copies.get(key)
    if (!copy) {
      copy = new T.Texture().copy(texture)
      copy.source = jpeg ? flat(source) : source
      copy.userData = {...texture.userData, ...(jpeg ? {mimeType: 'image/jpeg'} : {})}
      copies.set(key, copy)
    }
    return copy
  }
  replaceMaterials(out, (material, mesh) => {
    const done = materials.get(material)
    if (done) return done
    const mapped = material as Mapped
    const swaps = slots.flatMap(slot => {
      const texture = mapped[slot]
      if (!texture) return []
      const next = convert(texture, slot, mapped, mesh)
      return next === texture ? [] : [[slot, next] as const]
    })
    const result = swaps.length ? Object.assign(material.clone(), Object.fromEntries(swaps)) : material
    materials.set(material, result)
    return result
  })
  return {
    dispose() {
      for (const copy of copies.values()) copy.dispose()
      for (const [material, copy] of materials) if (copy !== material) copy.dispose()
    },
  }
}

/**
 * Alpha from which a hair card is solid. Under a fringe only the dense middle of a card is, so that no hard
 * edge shows. Without one a low cutoff keeps the fine hairs at the hairline.
 */
export const hairCutoff = {layered: 0.75, mask: 0.25}

/**
 * Blended cards do not sort within one mesh: strands behind draw over strands in front. A core that
 * is cut out writes depth, and `layered` adds the soft edges as a second, blended mesh over it.
 */
export function gameHair(out: T.Object3D, name: string, mode: GameHair): {dispose(): void} {
  const made: T.Material[] = []
  if (mode === 'layered' || mode === 'mask')
    for (const mesh of out.children.slice() as T.Mesh[]) {
      if (mesh.name !== name || Array.isArray(mesh.material)) continue
      const soft = mesh.material,
        core = soft.clone()
      core.transparent = false
      core.depthWrite = true
      core.alphaTest = hairCutoff[mode]
      made.push(core)
      mesh.material = core
      if (mode !== 'layered') continue
      const fringe = (mesh as T.SkinnedMesh).clone()
      fringe.material = soft
      fringe.name = 'Hair fringe'
      fringe.renderOrder = mesh.renderOrder + 1
      out.add(fringe)
    }
  return {
    dispose() {
      for (const material of made) material.dispose()
    },
  }
}

/** What the image of a texture holds, as bytes. */
function pixelsOf(texture: T.Texture): Pixels | undefined {
  const raw = rawPixels(texture)
  if (raw) return raw
  const image: unknown = texture.image
  if (!drawable(image)) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d', {willReadFrequently: true})!
  context.drawImage(image, 0, 0)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}
/** The linear colour of a texture at each texture coordinate of a mesh. */
function colorsAt(texture: T.Texture, uv: T.BufferAttribute): Float32Array | undefined {
  const pixels = pixelsOf(texture)
  if (!pixels) return undefined
  const {data, width, height} = pixels,
    colors = new Float32Array(3 * uv.count)
  texture.updateMatrix()
  const at = new T.Vector2(),
    color = new T.Color()
  for (let i = 0; i < uv.count; i++) {
    at.fromBufferAttribute(uv, i)
    texture.transformUv(at)
    const x = Math.min(width - 1, Math.floor(at.x * width)),
      y = Math.min(height - 1, Math.floor(at.y * height)),
      k = 4 * (Math.max(0, y) * width + Math.max(0, x))
    color.setRGB(data[k] / 255, data[k + 1] / 255, data[k + 2] / 255, texture.colorSpace || T.NoColorSpace)
    color.toArray(colors, 3 * i)
  }
  return colors
}

/**
 * A file without pictures. The skin, eyes and teeth keep their colours in `COLOR_0`; cloth, whose weave is
 * finer than its vertices, becomes one colour per material. Meshes that only a picture gives their outline
 * are left out. Call it on the export copy: geometry changes.
 */
export function colorsInVertices(out: T.Object3D): {dispose(): void} {
  const made: T.Material[] = [],
    bare = new Map<string, T.Material>()
  for (const mesh of out.children.slice() as T.Mesh[]) {
    if (!mesh.isMesh) continue
    const {geometry} = mesh,
      uv = geometry.attributes.uv as T.BufferAttribute | undefined,
      list = [mesh.material].flat() as (T.MeshPhysicalMaterial & Mapped)[]
    if (list.every(m => (m.transparent || m.alphaTest > 0) && (m.map || m.alphaMap))) {
      mesh.removeFromParent()
      continue
    }
    const perVertex = !mesh.userData.exhumanGarment && list.length === 1
    let painted = false
    const plain = list.map(source => {
      const colors = source.map && uv && colorsAt(source.map, uv)
      const tint = new T.Color(1, 1, 1)
      if (colors && perVertex) {
        geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
        painted = true
      } else if (colors) {
        tint.setRGB(0, 0, 0)
        for (let i = 0; i < colors.length; i++) {
          const channel = (['r', 'g', 'b'] as const)[i % 3]
          tint[channel] += (3 * colors[i]) / colors.length
        }
      }
      const key = [source.uuid, painted, tint.getHex(T.LinearSRGBColorSpace)].join('/'),
        known = bare.get(key)
      if (known) return known
      const result = source.clone()
      result.color.multiply(tint)
      // These numbers scale a picture. On their own they would make a part bare metal, glass or a lamp.
      if (source.metalnessMap) result.metalness = 0
      if (source.roughnessMap) result.roughness = Math.max(0.5, source.roughness)
      if (source.transmissionMap) result.transmission = 0
      if (source.emissiveMap) result.emissive.set(0)
      if (source.anisotropy) result.anisotropy = 0
      if (source.map || source.alphaMap) Object.assign(result, {transparent: false, opacity: 1, alphaTest: 0})
      for (const [slot, value] of Object.entries(result))
        if (value instanceof T.Texture) Object.assign(result, {[slot]: null})
      if (painted) result.vertexColors = true
      made.push(result)
      bare.set(key, result)
      return result
    })
    mesh.material = Array.isArray(mesh.material) ? plain : plain[0]
    geometry.deleteAttribute('uv')
    geometry.deleteAttribute('tangent')
  }
  return {
    dispose() {
      for (const material of made) material.dispose()
    },
  }
}

/** Every number and switch of a material that ends up in the file, next to its colour and roughness. */
const written = [
  'side',
  'metalness',
  'emissiveIntensity',
  'clearcoat',
  'clearcoatRoughness',
  'sheen',
  'sheenRoughness',
  'transmission',
  'thickness',
  'ior',
  'iridescence',
  'anisotropy',
  'dispersion',
  'specularIntensity',
] as const
/** Rough materials this close together look the same. */
const roughnessRange = 0.12
const plainSlots: readonly string[] = ['map', 'normalMap']

/** What two materials must share to become one, or null for a material that stays as it is. */
function family(material: T.Material): string | null {
  const m = material as Mapped & Record<string, unknown>
  if (!m.isMeshStandardMaterial || m.transparent || m.alphaTest > 0 || m.opacity < 1 || m.vertexColors) return null
  const maps = Object.entries(m).filter((entry): entry is [string, T.Texture] => entry[1] instanceof T.Texture)
  if (maps.some(([slot, texture]) => !plainSlots.includes(slot) || !canBake(texture))) return null
  const [first] = maps
  if (first && maps.some(([, texture]) => !sameTiling(texture, first[1]))) return null
  return [
    ...written.map(key => m[key]),
    m.emissive.getHex(),
    m.normalMap ? m.normalScale.toArray() : '',
    ...maps.map(([slot, texture]) => [slot, texture.source.uuid, texture.wrapS, texture.wrapT]),
  ].join('/')
}
// Repeats move into the texture coordinates. Turned ones would also have to turn the tangents.
const canBake = ({rotation, repeat, matrixAutoUpdate}: T.Texture): boolean =>
  !rotation && repeat.x > 0 && repeat.y > 0 && matrixAutoUpdate
const sameTiling = (a: T.Texture, b: T.Texture): boolean => a.repeat.equals(b.repeat) && a.offset.equals(b.offset)

interface Region {
  triangles: {start: number; count: number}[]
  material: Mapped
}

/** Sort the regions into sets that one material can draw. Only the materials decide, so every level gets the same. */
function sets(regions: Region[]): Region[][] {
  const found: {key: string; members: Region[]; low: number; high: number}[] = []
  for (const region of regions) {
    const key = family(region.material),
      {roughness} = region.material
    const set =
      key === null
        ? undefined
        : found.find(
            ({key: other, low, high}) =>
              other === key && Math.max(high, roughness) - Math.min(low, roughness) <= roughnessRange,
          )
    if (!set) found.push({key: key ?? '', members: [region], low: roughness, high: roughness})
    else {
      set.members.push(region)
      set.low = Math.min(set.low, roughness)
      set.high = Math.max(set.high, roughness)
    }
  }
  return found.map(({members}) => members)
}

/**
 * Draw the regions of a garment that differ only in colour, tiling or a little roughness with one
 * material: the colour moves to the vertices, the tiling to the texture coordinates. Answers the undo.
 */
export function mergeMaterials(out: T.Object3D): () => void {
  const undo: (() => void)[] = []
  for (const mesh of out.children as T.Mesh[]) {
    const {geometry, material} = mesh
    if (!mesh.isMesh || !Array.isArray(material) || !geometry.index || geometry.attributes.color) continue
    if (Object.keys(geometry.morphAttributes).length) continue
    const regions = material.map((own, i): Region => ({
      material: own as Mapped,
      triangles: geometry.groups.filter(({materialIndex = 0}) => materialIndex === i),
    }))
    const merged = sets(regions)
    if (merged.length === regions.length) continue
    const order: number[] = [],
      indices: number[] = [],
      looks: {material: Mapped; to: number}[] = []
    const groups: {start: number; count: number}[] = []
    for (const members of merged) {
      const first = indices.length
      for (const {triangles, material: own} of members) {
        const map = new Map<number, number>()
        for (const {start, count} of triangles)
          for (let i = start; i < start + count; i++) {
            const v = geometry.index.getX(i)
            let to = map.get(v)
            if (to === undefined) map.set(v, (to = order.push(v) - 1))
            indices.push(to)
          }
        looks.push({material: own, to: order.length})
      }
      groups.push({start: first, count: indices.length - first})
    }
    const result = new T.BufferGeometry()
    result.setIndex(
      new T.BufferAttribute(order.length > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices), 1),
    )
    for (const [name, source] of Object.entries(geometry.attributes)) {
      const {array, itemSize, normalized} = source as T.BufferAttribute
      const data = new (array.constructor as new (n: number) => T.TypedArray)(order.length * itemSize)
      for (const [to, from] of order.entries())
        for (let k = 0; k < itemSize; k++) data[to * itemSize + k] = array[from * itemSize + k]
      result.setAttribute(name, new T.BufferAttribute(data, itemSize, normalized))
    }
    const colors = new Uint16Array(order.length * 4).fill(65535),
      uv = result.attributes.uv as T.BufferAttribute | undefined
    let vertex = 0
    const alone = new Set(merged.filter(({length}) => length === 1).map(([{material: own}]) => own))
    for (const {material: own, to} of looks) {
      const tiled = own.map ?? own.normalMap
      for (; vertex < to; vertex++) {
        if (alone.has(own)) continue
        for (const [k, value] of own.color.toArray().entries())
          colors[4 * vertex + k] = Math.round(Math.min(1, Math.max(0, value)) * 65535)
        if (uv && tiled)
          uv.setXY(
            vertex,
            uv.getX(vertex) * tiled.repeat.x + tiled.offset.x,
            uv.getY(vertex) * tiled.repeat.y + tiled.offset.y,
          )
      }
    }
    result.setAttribute('color', new T.BufferAttribute(colors, 4, true))
    const made: {dispose(): void}[] = [result]
    const materials = merged.map(members => {
      const [{material: main}] = members
      if (members.length === 1) return main
      const one = main.clone()
      one.roughness = members.reduce((sum, {material: own}) => sum + own.roughness, 0) / members.length
      one.color.set(0xffffff)
      one.vertexColors = true
      made.push(one)
      for (const slot of ['map', 'normalMap'] as const) {
        const texture = main[slot]
        if (!texture) continue
        const plain = texture.clone()
        plain.repeat.set(1, 1)
        plain.offset.set(0, 0)
        one[slot] = plain
        made.push(plain)
      }
      return one
    })
    if (materials.length > 1)
      for (const [i, {start, count}] of groups.entries()) if (count) result.addGroup(start, count, i)
    mesh.geometry = result
    mesh.material = materials.length > 1 ? materials : materials[0]
    undo.push(() => {
      mesh.geometry = geometry
      mesh.material = material
      for (const thing of made) thing.dispose()
    })
  }
  return () => {
    for (const step of undo) step()
  }
}
