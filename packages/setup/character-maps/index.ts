// Skin shading: two vertex maps, baked here from the installed body model.
import {endianness} from 'node:os'
import {gunzipSync} from 'node:zlib'
import {packFile} from '../pack-files.ts'
import {verifiedBytes} from '../results.ts'
import {probes} from './bake.ts'
import {type BodyMesh, curvature, triangulate} from './geometry.ts'
import recipe from './recipe.json' with {type: 'json'}

const [occlusionKey, skinKey] = recipe.outputs as [occlusion: string, skin: string]

/** Reads the surface out of a verified body archive (character-body/archive.ts writes it). */
export function bodyMesh(archive: Buffer): BodyMesh {
  const raw = gunzipSync(archive, {maxOutputLength: 23428560})
  const size = raw.readUInt32LE(4)
  const header = JSON.parse(raw.toString('utf8', 8, 8 + size)) as {
    version: number
    arrays: Record<string, [type: string, offset: number, length: number]>
  }
  if (raw.toString('ascii', 0, 4) !== 'FRMA' || header.version !== 1) throw Error('Unsupported body archive.')
  const start = raw.byteOffset + 8 + ((size + 3) & ~3)
  const at = (key: string): [ArrayBufferLike, number, number] => {
    const entry = header.arrays[key]
    if (!entry) throw Error('Incomplete body archive.')
    return [raw.buffer, start + entry[1], entry[2]]
  }
  return {
    base: new Float32Array(...at('base')),
    index: new Uint32Array(...at('baseIndex')),
    quads: new Uint32Array(...at('quads')),
    diagonal: new Uint8Array(...at('diagonal')),
  }
}

export async function convertMaps(
  body: Buffer,
  step: (message: string) => Promise<void>,
  signal: AbortSignal,
): Promise<ReadonlyMap<string, Buffer>> {
  if (endianness() !== 'LE') throw Error('The shading bake requires a little-endian machine.')
  await step('Checking body geometry for skin shading')
  const mesh = bodyMesh(body)
  const bake = (surface: ReturnType<typeof triangulate>, skin: boolean) =>
    probes(surface.positions, surface.normals, surface.triangles, skin, signal)

  await step('Baking ambient occlusion and cavities')
  const occlusion = await bake(triangulate(mesh, false), false)
  await step('Baking skin thickness and curvature')
  const surface = triangulate(mesh, true)
  const skin = await bake(surface, true)
  curvature(surface).forEach((value, i) => (skin[2 * i] = Math.round(value * 255)))

  await step('Writing verified skin shading maps')
  return new Map(
    (
      [
        [occlusionKey, occlusion],
        [skinKey, skin],
      ] as const
    ).map(([key, bytes]) => [key, verifiedBytes(key, bytes, packFile(key))]),
  )
}
