import {strToU8, zlibSync} from 'fflate'
import {
  BufferGeometry,
  BufferAttribute,
  Vector3,
  Color,
  MathUtils,
  DataTexture,
  Mesh,
  MeshPhysicalMaterial,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  DoubleSide,
} from 'three'
import {writeGlb} from '../../rig/sparse.ts'
import {N, accentMask} from '../curves.ts'
import {guideRootLengths, lockRootLengths, pigmentSampler} from '../root-pigment.ts'
import {scalpOrigin} from '../scalp-field.ts'
import type {StudioGroom} from '../../types/hair.ts'
import type {
  AtlasLayer,
  BuiltCards,
  ExportFibers,
  ExportHairLook,
  GameGlbGeometry,
  GameGlbJson,
  GameGlbWriter,
  GameHairCore,
  GameHairRig,
  LockBake,
  LockPigmentSampler,
  StaticHairMesh,
} from '../../types/hair-locks.ts'

// The atlas is linear data. Preserve all channels, even in zero-alpha
// pixels. A canvas round trip would premultiply away their edge colors.
const crcTable = Uint32Array.from({length: 256}, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})
export function png(size: number, pixels: Uint8Array | Uint8ClampedArray, grayscaleAlpha = false): Uint8Array {
  const gray = pixels.length === size * size
  // Encode grayscale + alpha directly for the color masks. glTF
  // expands grayscale to RGB without changing the texture's coverage.
  if (grayscaleAlpha) {
    const compact = new Uint8Array(size * size * 2)
    for (let i = 0; i < pixels.length; i += 4) {
      compact[i / 2] = pixels[i]
      compact[i / 2 + 1] = pixels[i + 3]
    }
    pixels = compact
  }
  const row = size * (gray ? 1 : grayscaleAlpha ? 2 : 4),
    rows = new Uint8Array(size * (row + 1))
  for (let y = 0; y < size; y++) rows.set(pixels.subarray(y * row, (y + 1) * row), y * (row + 1) + 1)
  const data = zlibSync(rows, {level: 4})
  const out = new Uint8Array(57 + data.length),
    view = new DataView(out.buffer)
  out.set([137, 80, 78, 71, 13, 10, 26, 10])
  let at = 8
  function chunk(name: string, bytes: Uint8Array): void {
    view.setUint32(at, bytes.length)
    out.set(strToU8(name), at + 4)
    out.set(bytes, at + 8)
    const end = at + 8 + bytes.length
    let crc = 0xffffffff
    for (let i = at + 4; i < end; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ out[i]) & 255]
    view.setUint32(end, ~crc)
    at = end + 4
  }
  const header = new Uint8Array(13),
    dimensions = new DataView(header.buffer)
  dimensions.setUint32(0, size)
  dimensions.setUint32(4, size)
  header.set([8, gray ? 0 : grayscaleAlpha ? 4 : 6], 8)
  chunk('IHDR', header)
  chunk('IDAT', data)
  chunk('IEND', new Uint8Array())
  return out
}

// Keep PNG rows in atlas order and keep UVs unchanged. glTF v=0 samples
// row zero. Streak color multiplies the per-vertex pigment in linear space.
function textures(
  {coverage, flow}: Pick<AtlasLayer, 'coverage' | 'flow'>,
  groom: StudioGroom,
  highlight = flow,
): [Uint8Array, Uint8Array] {
  // Preserve a sparse contribution at zero fill. Unlike the editor,
  // standard GLB clients have no separate individual-fiber draw.
  const density = 0.25 + 0.75 * (groom.coverage ?? 100) * 0.01
  const alpha = Uint8Array.from({length: 256}, (_, i) => Math.round(255 * (1 - (1 - i / 255) ** density)))
  const base = new Uint8Array(coverage.length),
    direction = new Uint8Array(highlight.length)
  for (let k = 0; k < base.length; k += 4) {
    const v = Math.max(
      120,
      Math.min(
        255,
        Math.round(
          213 +
            0.57 * (coverage[k + 2] - 128) +
            0.65 * (coverage[k + 3] - 128) +
            0.15 * (flow[k + 3] - 128) +
            0.14 * (coverage[k] - 128),
        ),
      ),
    )
    base[k] = base[k + 1] = base[k + 2] = v
    base[k + 3] = alpha[coverage[k]]
  }
  // The wide axis of the highlight runs across the strand.
  for (let k = 0; k < highlight.length; k += 4) {
    direction[k] = highlight[k + 1]
    direction[k + 1] = 255 - highlight[k]
    direction[k + 2] = highlight[k + 2]
    direction[k + 3] = 255
  }
  return [base, direction]
}

// Find a continuous hem for the volume. An isolated, shorter lock near
// the surface must not punch a hole in the longer layers behind it.
function hemOpacity(positions: ArrayLike<number>, i: number): number {
  const x = positions[i],
    y = positions[i + 1],
    z = positions[i + 2]
  if (y > 1.56) return 1
  let hem = y
  for (let j = 0; j < positions.length; j += 3) {
    if (positions[j + 1] >= hem) continue
    const dx = positions[j] - x,
      dz = positions[j + 2] - z,
      d2 = dx * dx + dz * dz
    if (d2 < 0.055 ** 2) hem = Math.min(hem, positions[j + 1] + 0.4 * Math.sqrt(d2))
  }
  const back = 1 - MathUtils.smoothstep(z, -0.07, 0)
  return (
    1 -
    (0.98 - 0.02 * back) *
      (1 - MathUtils.smoothstep(y, 1.46, 1.56)) *
      (1 - MathUtils.smoothstep(y - hem, 0, 0.14 - 0.035 * back))
  )
}

function attributes(
  g: GameGlbGeometry,
  bake: Pick<LockBake, 'rig' | 'optics'>,
  look: ExportHairLook,
  {tint, pigment}: LockPigmentSampler,
  center = true,
  cardSize = 0,
) {
  const {frames} = bake.rig,
    {groom} = look
  const positions = g.positions.slice(),
    indices = new Uint16Array(g.indices)
  const count = positions.length / 3,
    colors = new Uint8Array(count * 4)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setIndex(new BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  const normals = geometry.attributes.normal.array as Float32Array
  if (g.streaks) {
    for (let i = 0; i < count; i++) {
      const a = g.source![i]
      if (a === i) continue
      for (let d = 0; d < 3; d++) normals[3 * a + d] = normals[3 * i + d] = normals[3 * i + d] + normals[3 * a + d]
    }
  }
  if (!g.streaks) {
    geometry.setAttribute('uv', new BufferAttribute(g.uv, 2))
    geometry.computeTangents()
  }
  const tangents = geometry.attributes.tangent?.array as Float32Array | undefined
  const normal = new Vector3(),
    axis = new Vector3(),
    v = new Vector3()
  const visibility = bake.optics?.visibility
  for (let i = 0; i < count; i++) {
    const lock = g.lockIds[i],
      station = lock * N + g.stations[i],
      s = 3 * station,
      t = g.stations[i] / (N - 1)
    if (center) for (let d = 0; d < 3; d++) positions[i * 3 + d] -= scalpOrigin[d]
    let occlusion = 1
    normal.fromArray(normals, i * 3)
    if (!(normal.lengthSq() > 0.001)) normal.fromArray(frames.binormals, s)
    if (g.streaks) {
      // Round the centre of the exposed forehead and keep the shell
      // just inside the contour below the temples.
      const x = positions[3 * i],
        y = positions[3 * i + 1],
        z = positions[3 * i + 2]
      const front = MathUtils.smoothstep(z, 0.052, 0.079) * (1 - MathUtils.smoothstep(Math.abs(x), 0.002, 0.03))
      const blend = front * MathUtils.smoothstep(y, 0.045, 0.073) * (1 - MathUtils.smoothstep(y, 0.09, 0.114))
      positions[3 * i + 1] -= 0.005 * blend
      v.set(x, Math.max(0, positions[3 * i + 1]), z).normalize()
      // A heavily decimated shell can share an interior-facing normal
      // with an exposed triangle. Limit its shading effect to occlusion.
      const outward = MathUtils.smoothstep(normal.normalize().dot(v), -0.35, 0.25)
      occlusion = 0.8 + 0.2 * outward
      normal.lerp(v, 0.91)
      const shrink = (cardSize ? 0.003 : 0) * MathUtils.smoothstep(-y, 0.01, 0.15) * outward
      positions[3 * i] -= shrink * v.x
      positions[3 * i + 1] -= shrink * v.y
      positions[3 * i + 2] -= shrink * v.z
    }
    if (!g.streaks) {
      // Match highlights across neighboring strips. Keep the normal in
      // the same hemisphere for the back side of double-sided cards.
      v.set(
        g.positions[3 * i],
        Math.max(0, g.positions[3 * i + 1] - scalpOrigin[1]),
        g.positions[3 * i + 2] - scalpOrigin[2],
      ).normalize()
      // Let contour wisps clear the simplified volume by a few
      // millimetres. Hold the roots and leave the full static fit intact.
      if (cardSize) {
        const forehead =
          MathUtils.smoothstep(positions[3 * i + 1], 0.006, 0.06) *
          MathUtils.smoothstep(positions[3 * i + 2], 0.036, 0.082)
        const fringe =
          cardSize > 512 &&
          frames.centers[(lock + 1) * N * 3 - 2] > 1.55 &&
          frames.centers[(lock + 1) * N * 3 - 1] > 0.035
        const lift = (0.0024 + (fringe ? 0.004 * forehead : 0)) * MathUtils.smoothstep(t, 0, 0.12)
        positions[3 * i] += lift * v.x
        positions[3 * i + 1] += lift * v.y
        positions[3 * i + 2] += lift * v.z
      }
      if (normal.dot(v) < 0) v.negate()
      normal.lerp(v, 0.76)
    }
    normal.normalize().toArray(normals, i * 3)
    // Only contour strips use directional highlights. Re-orthogonalize
    // their UV tangents after smoothing the normals.
    if (tangents) {
      axis.fromArray(tangents, i * 4)
      axis.addScaledVector(normal, -normal.dot(axis))
      if (!(axis.lengthSq() > 1e-10))
        axis.crossVectors(normal, Math.abs(normal.x) > 0.75 ? v.set(0, 1, 0) : v.set(1, 0, 0))
      axis.normalize().toArray(tangents, i * 4)
      tangents[i * 4 + 3] = tangents[i * 4 + 3] < 0 ? -1 : 1
    }
    const q = station * 4
    const light = visibility ? (visibility[q] + visibility[q + 1] + visibility[q + 2] + visibility[q + 3]) / 1020 : 1
    const root = 1 - (groom.roots ?? 32) * 0.01 * (1 - MathUtils.smoothstep(t, 0, 0.23))
    const tip = 1 + (groom.tips ?? 15) * 0.005 * MathUtils.smoothstep(t, 0.24, 1)
    const color = pigment(lock, t, frames.arcLengths[station]).multiplyScalar(
      root * tip * (0.8 + 0.2 * light) * (g.shade?.[i] ?? 1) * (g.streaks ? 1.05 : 1.18),
    )
    if (g.streaks) {
      const part = 1 - MathUtils.smoothstep(Math.abs(positions[i * 3]), 0, 0.048)
      const roots = MathUtils.smoothstep(positions[i * 3 + 1], 0.06, 0.09)
      color.multiplyScalar(1 - 0.21 * part * roots)
    }
    // Approximate indirect light at the crown and around the face.
    // Light pigment scatters much more than dark pigment.
    if (center) {
      const value = Math.max(tint.r, tint.g, tint.b)
      const lightness = MathUtils.smoothstep(value, 0.04, 0.55)
      const height = MathUtils.smoothstep(positions[i * 3 + 1], -0.16, 0.08)
      const face = MathUtils.smoothstep(positions[i * 3 + 2], -0.115, 0.085)
      const scatter = 0.05 + 0.51 * height + face * (0.4 + 0.32 * height)
      const exponent = 1 + lightness * scatter
      color.r = 1 - Math.max(0, 1 - color.r) ** exponent
      color.g = 1 - Math.max(0, 1 - color.g) ** exponent
      color.b = 1 - Math.max(0, 1 - color.b) ** exponent
      color.multiplyScalar(1 - 0.18 * lightness * (1 - face))
    }
    color.multiplyScalar(occlusion)
    colors[i * 4] = Math.min(255, Math.round(255 * color.r))
    colors[i * 4 + 1] = Math.min(255, Math.round(255 * color.g))
    colors[i * 4 + 2] = Math.min(255, Math.round(255 * color.b))
    // Avoid a hard edge at the ends of a group. The fading coverage
    // narrows the mask progressively instead of cutting an entire row.
    const highFringe = frames.centers[(lock + 1) * N * 3 - 2] > 1.6 && frames.centers[(lock + 1) * N * 3 - 1] > 0.04
    // At mid distance a hard alpha test across the crown produces
    // discontinuous highlights. Fade the strips in below the ears.
    let strength = 1
    if (g.strength) strength = g.strength[i]
    else if (highFringe) strength = cardSize > 512 ? 0.66 * (1 - MathUtils.smoothstep(t, 0.35, 1)) : 0.48
    colors[4 * i + 3] = g.streaks
      ? cardSize
        ? Math.round(255 * hemOpacity(g.positions, i * 3))
        : 255
      : Math.round(255 * strength * (1 - MathUtils.smoothstep(t, 0.75, 1)))
  }
  return {positions, normals, tangents, colors, indices}
}

export function dye(bake: Pick<LockBake, 'clusters'>, fibers: ExportFibers, look: ExportHairLook): number[] {
  const {groups} = bake.clusters,
    weights: Float32Array = accentMask(look.groom)
  return groups.map(group => group.reduce((sum, i) => sum + weights[fibers.ids[i]], 0) / group.length)
}

export function lockPigment(
  bake: Pick<LockBake, 'clusters' | 'fiberLocks' | 'rig'>,
  fibers: ExportFibers,
  look: ExportHairLook,
): LockPigmentSampler {
  const weights = dye(bake, fibers, look),
    roots: Float32Array | null | undefined = guideRootLengths(look.groom)
  const lengths: ArrayLike<number> | null | undefined = lockRootLengths(bake, fibers, roots)
  const tint = new Color(look.hairColor),
    sample = pigmentSampler(look.groom, tint)
  function pigment(lock: number, t: number, arc: number, fiber?: number): Color {
    const length = fiber === undefined ? lengths?.[lock] : roots?.[fibers.ids[fiber]]
    return sample(weights[lock], t, arc, lock, length)
  }
  return {tint, pigment}
}

// High-detail portrait-space snapshot used by the whole-character GLB
// and standalone cards. Neither mesh nor textures own the cached arrays.
export function staticMesh(
  bake: Pick<LockBake, 'cards' | 'clusters' | 'rig' | 'optics' | 'fiberLocks'>,
  fibers: ExportFibers,
  look: ExportHairLook,
): StaticHairMesh {
  const g = bake.cards
  const {positions, normals, tangents, colors, indices} = attributes(
    g,
    bake,
    look,
    lockPigment(bake, fibers, look),
    false,
  )
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(positions, 3))
  geo.setAttribute('normal', new BufferAttribute(normals, 3))
  geo.setAttribute('tangent', new BufferAttribute(tangents!, 4))
  geo.setAttribute('color', new BufferAttribute(colors, 4, true))
  geo.setAttribute('uv', new BufferAttribute(g.uv.slice(), 2))
  geo.setIndex(new BufferAttribute(indices, 1))
  const [map, anisotropyMap] = textures(g.atlas, look.groom).map(data => {
    const texture = new DataTexture(data, g.atlas.size, g.atlas.size)
    texture.magFilter = LinearFilter
    texture.minFilter = LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.needsUpdate = true
    return texture
  })
  map.colorSpace = SRGBColorSpace
  const gloss = (look.groom.gloss ?? 35) * 0.01
  const material = new MeshPhysicalMaterial({
    name: 'Fitted cards',
    map,
    anisotropyMap,
    anisotropy: 0.32 + 0.45 * gloss,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexColors: true,
    roughness: 0.77 - 0.36 * gloss,
  })
  const mesh = new Mesh(geo, material) as StaticHairMesh
  mesh.name = 'Baked hair cards'
  mesh.dispose = () => {
    geo.dispose()
    map.dispose()
    anisotropyMap.dispose()
    material.dispose()
  }
  return mesh
}

export function gameGlb({
  bake,
  fibers,
  look,
  core,
  cards,
  rig,
}: {
  bake: LockBake
  fibers: ExportFibers
  look: ExportHairLook
  core: GameHairCore
  cards: BuiltCards | null
  rig: GameHairRig | null
}): Uint8Array {
  const paint = lockPigment(bake, fibers, look)
  return assembleGameGlb(rig, ({json, accessor, attribute, view}) => {
    if (cards) json.extensionsUsed = ['KHR_materials_anisotropy']
    for (const geometry of cards ? [core, cards] : [core]) {
      const {positions, normals, tangents, colors, indices} = attributes(
        geometry,
        bake,
        look,
        paint,
        true,
        cards?.atlas.size,
      )
      const attrs: Record<string, number> = {
        POSITION: attribute(positions, 3, false, true),
        NORMAL: attribute(normals, 3),
        COLOR_0: attribute(colors, 4, true),
      }
      if (tangents) attrs.TANGENT = attribute(tangents, 4)
      if (rig) {
        const {joints, weights} = rig.bind(geometry)
        attrs.JOINTS_0 = attribute(joints, 4)
        attrs.WEIGHTS_0 = attribute(weights, 4, true)
      }
      const gloss = (look.groom.gloss ?? 35) / 100
      const pbr: Record<string, unknown> = {metallicFactor: 0, roughnessFactor: 0.71 - 0.38 * gloss}
      const material: Record<string, unknown> = {name: 'Hair volume', pbrMetallicRoughness: pbr}
      attrs.TEXCOORD_0 = attribute(geometry.uv, 2)
      if (geometry === cards) {
        // Flow changes slowly. Use the baker's coherence-weighted mip
        // with per-island gutters to save 75% of the direction texture.
        const direction = cards.atlas.mips[0] ?? cards.atlas
        const [base, flow] = textures(cards.atlas, look.groom, direction.flow)
        json.images!.push(
          {name: 'Strands and coverage', mimeType: 'image/png', bufferView: view(png(cards.atlas.size, base, true))},
          {name: 'Highlight direction', mimeType: 'image/png', bufferView: view(png(direction.size, flow))},
        )
        json.samplers!.push({wrapS: 33071, wrapT: 33071, minFilter: 9987, magFilter: 9729})
        json.textures!.push({source: 1, sampler: 1}, {source: 2, sampler: 1})
        pbr.baseColorTexture = {index: 1}
        material.extensions = {
          KHR_materials_anisotropy: {anisotropyStrength: 0.32 + 0.45 * gloss, anisotropyTexture: {index: 2}},
        }
        const blend = cards.atlas.size > 512
        Object.assign(material, {
          name: 'Hair contour',
          alphaMode: blend ? 'BLEND' : 'MASK',
          alphaCutoff: blend ? undefined : 0.24,
          doubleSided: true,
        })
      } else {
        const size = cards ? cards.atlas.size / 2 : 128,
          scale = 512 / size
        ;(pbr.roughnessFactor as number) += 0.2
        const streaks = new Uint8ClampedArray(size * size)
        for (let y = 0; y < size; y++)
          for (let x = 0; x < size; x++) {
            let sum = 0
            for (let j = 0; j < scale; j++)
              for (let i = 0; i < scale; i++) sum += core.streaks![(y * scale + j) * 512 + x * scale + i]
            streaks[y * size + x] = 228 + (sum / (scale * scale) - 227) * Math.sqrt(scale)
          }
        // Treat trailing fibers as distinct subpixel edges. Modulating the
        // clip threshold by longitudinal streak softens the blunt end of a
        // decimated mass. Surviving fragments still contribute to depth.
        let texture: Uint8ClampedArray | Uint8Array = streaks
        if (cards) {
          texture = new Uint8Array(size * size * 4)
          for (let x = 0; x < size; x++) {
            const hash = Math.sin(x * 37.51 + 7.14) * 29339
            for (let i = x; i < streaks.length; i += size) {
              const k = 4 * i,
                v = streaks[i]
              texture[k] = texture[k + 1] = texture[k + 2] = v
              texture[k + 3] = Math.max(
                121,
                Math.min(255, 121 + Math.floor(123 * (hash - Math.floor(hash))) + Math.floor((v - 200) * 0.2)),
              )
            }
          }
          material.alphaMode = 'MASK'
          material.alphaCutoff = 0.47
        }
        json.images = [{name: 'Fiber streaks', mimeType: 'image/png', bufferView: view(png(size, texture, !!cards))}]
        json.samplers = [{wrapS: 10497, wrapT: 33071, minFilter: 9987, magFilter: 9729}]
        json.textures = [{source: 0, sampler: 0}]
        pbr.baseColorTexture = {index: 0}
      }
      json.meshes[0].primitives.push({
        attributes: attrs,
        indices: accessor(indices, 1, 34963),
        material: json.materials.push(material) - 1,
      })
    }
  })
}

// The portrait and phone meshes use identical accessor packing and
// skeleton conventions, but different geometry and shading.
export function assembleGameGlb(rig: GameHairRig | null, write: (writer: GameGlbWriter) => void): Uint8Array {
  const json: GameGlbJson = {
    asset: {version: '2.0', generator: 'exhuman Hair Studio'},
    scene: 0,
    scenes: [{name: 'Hair', nodes: [0]}],
    nodes: [{name: 'Hairstyle', mesh: 0}],
    meshes: [{primitives: []}],
    materials: [],
    buffers: [],
    bufferViews: [],
    accessors: [],
  }
  const segments: {offset: number; bytes: Uint8Array}[] = []
  let size = 0
  function view(array: ArrayBufferView, target?: number): number {
    segments.push({offset: size, bytes: new Uint8Array(array.buffer, array.byteOffset, array.byteLength)})
    const index = json.bufferViews.push({buffer: 0, byteOffset: size, byteLength: array.byteLength, target}) - 1
    size = (size + array.byteLength + 3) & ~3
    return index
  }
  function accessor(
    array: Float32Array | Uint16Array | Uint8Array,
    width: number,
    target?: number,
    bounds = false,
  ): number {
    const type = ({1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'} as Record<number, string>)[width]
    const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint16Array ? 5123 : 5121
    if (!array.length || array.length % width || !array.every(Number.isFinite))
      throw Error('Invalid game mesh or animation data')
    const a: GameGlbJson['accessors'][number] = {
      bufferView: view(array, target),
      type,
      componentType,
      count: array.length / width,
    }
    if (bounds) {
      a.min = Array(width).fill(Infinity)
      a.max = Array(width).fill(-Infinity)
      for (let i = 0; i < array.length; i++) {
        const k = i % width
        a.min[k] = Math.min(a.min[k], array[i])
        a.max[k] = Math.max(a.max[k], array[i])
      }
    }
    return json.accessors.push(a) - 1
  }
  function attribute(
    array: Float32Array | Uint16Array | Uint8Array,
    width: number,
    normalized = false,
    bounds = false,
  ): number {
    const id = accessor(array, width, 34962, bounds)
    if (normalized) json.accessors[id].normalized = true
    return id
  }
  write({json, accessor, attribute, view})
  if (rig) {
    const {bones, clip} = rig
    const times = Float32Array.from({length: clip.count}, (_, i) => i / clip.fps)
    const inverse = new Float32Array(16 * bones.length),
      joints: number[] = []
    const input = accessor(times, 1, undefined, true)
    const animation: NonNullable<GameGlbJson['animations']>[number] = {name: clip.name, channels: [], samplers: []}
    for (const bone of bones) {
      const {name, rest, parent, translations, rotations} = bone
      const node: GameGlbJson['nodes'][number] = {name},
        id = json.nodes.push(node) - 1,
        at = joints.length * 16
      joints.push(id)
      inverse[at] = inverse[at + 5] = inverse[at + 10] = inverse[at + 15] = 1
      rest
        .clone()
        .negate()
        .toArray(inverse, at + 12)
      if (parent < 0) {
        json.scenes[0].nodes.push(id)
        continue
      }
      node.translation = rest.clone().sub(bones[parent].rest).toArray()
      ;(json.nodes[joints[parent]].children ??= []).push(id)
      for (const [path, values, n] of [
        ['translation', translations, 3],
        ['rotation', rotations, 4],
      ] as [string, Float32Array, number][]) {
        const sampler = animation.samplers.push({input, output: accessor(values, n), interpolation: 'LINEAR'}) - 1
        animation.channels.push({sampler, target: {node: id, path}})
      }
    }
    json.nodes[0].skin = 0
    json.skins = [{joints, skeleton: joints[0], inverseBindMatrices: accessor(inverse, 16)}]
    json.animations = [animation]
  }
  const bin = new Uint8Array(size)
  for (const {offset, bytes} of segments) bin.set(bytes, offset)
  json.buffers.push({byteLength: size})
  return writeGlb(json, bin)
}
