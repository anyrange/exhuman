import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three'
import type {GarmentUniforms} from '../types/damage.ts'

interface WeaveTile {
  color: Uint8Array<ArrayBuffer>
  normal: Uint8Array<ArrayBuffer>
}

// Portable approximation of clothPattern from shader-glsl. Preserve physical
// thread spacing in the material's metre UVs without baking camera lighting.
function thread(kind: string, x: number, y: number): number {
  const {cos, sin} = Math
  if (kind === 'rib') return 0.64 * cos(x) + 0.36 * sin(x * 2)
  if (kind === 'denim') return sin(x - 0.5 * y)
  if (kind === 'satin') return 0.8 * sin(y) + 0.2 * cos(0.25 * x)
  if (['jersey', 'hosiery', 'silk'].includes(kind)) {
    const arch = 0.19 + 0.61 * cos(x)
    return 0.53 * cos(y + arch) + 0.31 * sin(x) * sin(y - arch) + 0.16 * cos(2 * x)
  }
  return 0.58 * cos(x) * cos(y) + 0.24 * sin(y)
}

const amount = (u: GarmentUniforms, key: string): number => u[key].value as number

function bake(kind: string, u: GarmentUniforms, source: DataTexture | null, size: number): WeaveTile {
  const color = new Uint8Array(size * size * 4),
    normal = new Uint8Array(color.length)
  const wool = kind === 'wool',
    contrast = amount(u, 'g_weaveContrast'),
    relief = amount(u, 'g_weaveNormalStrength')
  const tile = source?.image.data
  for (let y = 0, k = 0; y < size; y++)
    for (let x = 0; x < size; x++, k += 4) {
      let value: number, dx: number, dy: number
      if (tile) {
        // The studio tiles encode tangent slopes in RG, yarn height in B
        // and mottled dye in A. Convert them to glTF base and normal maps.
        value = wool
          ? 1.59 * (tile[k + 2] / 255 - 0.725)
          : 2.64 * (tile[k + 2] / 255 - 0.5) + 2.23 * (tile[k + 3] / 255 - 0.5)
        const factor = (wool ? 2.24 : 0.86) * relief
        dx = (tile[k] / 255 - 0.5) * factor
        dy = (tile[k + 1] / 255 - 0.5) * factor
      } else {
        const a = ((x + 0.5) * Math.PI) / 8,
          b = ((y + 0.5) * Math.PI) / 8
        value = thread(kind, a, b)
        dx = value * 0.136 * relief
        dy = thread(kind, a + 0.23 * 2 * Math.PI, b + 0.36 * 2 * Math.PI) * 0.136 * relief
      }
      const length = Math.hypot(dx, dy, 1)
      normal[k] = Math.round(127.5 * (1 + dx / length))
      normal[k + 1] = Math.round(127.5 * (1 + dy / length))
      normal[k + 2] = Math.round(127.5 * (1 + 1 / length))
      const dye = MathUtils.clamp(1 + value * contrast, 0, 1)
      color[k] =
        color[k + 1] =
        color[k + 2] =
          Math.round(255 * (dye < 0.0031308 ? 12.92 * dye : 1.055 * dye ** (1 / 2.4) - 0.055))
      color[k + 3] = normal[k + 3] = 255
    }
  return {color, normal}
}

/** The woven color and relief of a fabric without its own maps, as small repeating textures. */
export function weaveMaps(
  kind: string,
  u: GarmentUniforms,
  defines: Record<string, unknown> | undefined,
  tiles: Map<string, WeaveTile>,
  maps: Set<Texture>,
) {
  const wool = u.g_woolLoops.value,
    source = wool || u.g_twill.value
  const size = source?.image.width || 128,
    tiling = amount(u, 'g_weaveTiling')
  const key = [kind, source?.uuid, u.g_weaveContrast.value, u.g_weaveNormalStrength.value].join('/')
  let tile = tiles.get(key)
  if (!tile) tiles.set(key, (tile = bake(kind, u, source, size)))
  const {color, normal} = tile
  const [x, y] = wool
    ? [1000 / (12 * amount(u, 'g_woolRepeat')), 1000 / (96 * amount(u, 'g_woolCourse'))]
    : defines?.CLOTH_TWILL
      ? [2, 2.4]
      : defines?.CLOTH_INTERLOCK
        ? [1.7, 4.4]
        : source
          ? [1.84, 1.52]
          : [50 / 8, 61 / 8]
  function map(data: Uint8Array<ArrayBuffer>): DataTexture {
    const texture = new DataTexture(data, size, size)
    texture.name = kind + (data === color ? ' weave' : ' relief')
    if (data === color) texture.colorSpace = SRGBColorSpace
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.minFilter = LinearMipmapLinearFilter
    texture.magFilter = LinearFilter
    texture.generateMipmaps = true
    texture.repeat.set(x * tiling, y * tiling)
    texture.rotation = -MathUtils.degToRad(u.g_rotation.value)
    texture.needsUpdate = true
    maps.add(texture)
    return texture
  }
  return {color: () => map(color), normal: () => map(normal)}
}
