import {mkdir, symlink, truncate, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {gunzipSync, gzipSync} from 'node:zlib'
import {describe, expect, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import {bodyInput} from '../character-body/dna.ts'
import {masks, surface} from '../character-body/geometry.ts'
import {convertBody} from '../character-body/index.ts'
import {rig} from '../character-body/rig.ts'
import {compressHead} from '../character-head/archive.ts'
import {packHead} from '../character-head/index.ts'
import {probes} from '../character-maps/bake.ts'
import {characterPackages} from '../character-catalog.ts'
import {materials} from '../character-materials/index.ts'
import {motionParts} from '../character-motion/index.ts'
import {surfaces} from '../character-surfaces/index.ts'
import {expectedHash} from '../package-catalog.ts'
import {packFile} from '../pack-files.ts'
import {pinnedInputs} from '../python-converter.ts'
import {packArchive, repackArchive} from '../repack.ts'
import {OutputMismatch, verifiedOutput, verifiedOutputs} from '../results.ts'
import {sourcePin} from '../source-pins.ts'
import {temporaryFolder} from './support.ts'

const rejects = (work: () => Promise<unknown>, message: RegExp) =>
  Effect.promise(() => expect(work()).rejects.toThrow(message))

describe('the body model', () => {
  it('is made only from the pinned file', async () => {
    const steps: string[] = []
    const convert = (source: Buffer) => convertBody(source, async step => void steps.push(step))
    await expect(convert(Buffer.from('other revision'))).rejects.toThrow(/verified UE/)
    await expect(convert(Buffer.alloc(bodyInput.bytes))).rejects.toThrow(/verified UE/)
    expect(new Set(steps)).toEqual(new Set(['Verifying the body model']))
  })

  it('keeps UV seams, mirrored masks and quad winding', () => {
    const model = {
      base: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
      positions: [0, 1, 2, 3, 0],
      texcoords: [0, 1, 2, 3, 4],
      faces: [0, 1, 2, 3, 4, 1, 2, 3],
      u: [0, 1, 1, 0, 0.5],
      v: [0, 0, 1, 1, 0],
    }
    const {baseIndex, quads, diagonal} = surface(model)
    expect([...baseIndex]).toEqual([0, 0, 1, 2, 3])
    expect([...quads]).toEqual([0, 2, 3, 4, 1, 2, 3, 4])
    expect([...diagonal]).toEqual([0, 0])
    const weights: Record<string, [number, number][]> = {
      arm_l: [
        [0, 1],
        [3, 0.2],
      ],
      arm_r: [
        [1, 1],
        [3, 0.2],
      ],
      neck: [[2, 0.5]],
    }
    const fields = masks({vertexCount: 4, meta: {part_weights: weights}})
    expect(fields.regionNames).toEqual(['arm', 'neck'])
    expect([...fields.masks]).toEqual([255, 255, 0, 102, 0, 0, 128, 0])
  })

  it('puts morph channels before inherited skin translations', () => {
    const result = rig({
      globalBasis: [],
      vertexCount: 1,
      rawNames: ['shape', 'move'],
      parents: [-1, 0],
      translation: [0, 0, 0, 2, 1, 0],
      rotation: [0, 0, 0, 0, 0, 0],
      targetIds: new Map([[1, 0]]),
      shapes: [{channel: 1, vertices: [0], delta: [1, 2, 3]}],
      groups: [{cols: [1], rows: [0, 10], values: [1, 4]}],
      skin: {offsets: [0, 2], jointIds: [0, 1], weights: [0.75, 0.25]},
    })
    expect([...result.basisIds]).toEqual([0, 1])
    expect([...result.basis]).toEqual([1, 2, 3, 1, 1, 0])
    expect([...result.basisOffsets]).toEqual([0, 2])
    expect([...result.jointBase]).toEqual([0, 0, 0, 2, 1, 0])
  })
})

describe('the shading bake', () => {
  // Triangles span the entire sampling cone. The closest surface is 1 mm above the origin for occlusion
  // and 3 mm below it for skin thickness.
  const points = [0, 0, 0]
  const indices: number[] = []
  for (const y of [0.002, -0.003, 0.001, -0.004, 0.008, 0.013, 0.017, 0.025, 0.009, -0.018]) {
    const i = points.length / 3
    points.push(-1, y, -1, 1, y, -1, 0, y, 1)
    indices.push(i, i + 1, i + 2)
  }
  const positions = Float32Array.from(points)
  const normals = Float32Array.from(points, (_, i) => (i % 3 === 1 ? 1 : 0))
  const triangles = Uint32Array.from(indices)

  it('finds the nearest surfaces on both sides of a vertex', async () => {
    const occlusion = await probes(positions, normals, triangles, false)
    const skin = await probes(positions, normals, triangles, true)
    expect([...occlusion.subarray(0, 2)]).toEqual([1, 13])
    expect(skin[1]).toBe(Math.round((255 * 3) / 32))
  })

  it('stops its workers when it is cancelled', async () => {
    const controller = new AbortController()
    const baking = probes(positions, normals, triangles, false, controller.signal)
    controller.abort()
    await expect(baking).rejects.toMatchObject({name: 'AbortError'})
  })
})

describe('results', () => {
  it('repacking changes the container only and never accepts a substitute', () => {
    const raw = Buffer.from('synthetic channel'.repeat(500))
    const other = gzipSync(raw, {level: 1})
    for (const [key, level] of [
      ['Runtime/posing/skin-v1.bin', 6],
      ['Runtime/head/conform-v1.bin', 2],
      ['Runtime/dna/assembly-v1.bin', 7],
      ['Runtime/epic/eyes/picker.bin', 4],
      ['Runtime/epic/makeup/CatEye.bin', 6],
    ] as const) {
      const canonical = repackArchive(key, other)
      expect(canonical?.[9]).toBe(19)
      expect(canonical).toEqual(packArchive(raw, level))
      expect(gunzipSync(canonical ?? '')).toEqual(raw)
      expect(() => verifiedOutput(key, other)).toThrow(OutputMismatch)
      expect(() => verifiedOutput(key, other.subarray(0, 14))).toThrow(OutputMismatch)
    }
    const table = (blob: Buffer) =>
      Buffer.from('export const count=2\nexport const packed="' + blob.toString('base64') + '"\n')
    const solver = 'Tables/posing/solver-data.js'
    expect(repackArchive(solver, table(other))).toEqual(table(packArchive(raw, 9)))
    expect(() => verifiedOutput(solver, table(other))).toThrow(OutputMismatch)
    expect(repackArchive('Runtime/motion/Idle.fmo', other)).toBeUndefined()
  })

  it('a missing result file is an error', () => {
    expect(() => verifiedOutputs(['Runtime/studio/epic.ao'], [])).toThrow(/did not make/)
  })

  it('the head is checked before and after compression', () => {
    const record = packFile('Runtime/head/model-v1.bin')
    expect(expectedHash(record, record.bytes)).toBe(record.sha256)
    expect(expectedHash(record, record.legacy?.bytes ?? 0)).toBe(record.legacy?.sha256)
    expect(expectedHash(record, (record.legacy?.bytes ?? 0) + 11)).toBeUndefined()
    const payload = Buffer.alloc(36161748)
    payload.write('FACE')
    expect(() => packHead(payload)).toThrow(/face model data.*36161748 bytes.*SHA-256 [a-f0-9]{64}/)
    const sample = Buffer.from('synthetic face payload')
    expect(compressHead(sample)).toEqual(compressHead(sample))
    expect(gunzipSync(compressHead(sample))).toEqual(sample)
  })

  it('the motion must have the exact length and content', () => {
    expect(() => motionParts(Buffer.alloc(10))).toThrow(/returned 10 bytes/)
    expect(() => motionParts(Buffer.alloc(2371387))).toThrow(/standing motion data.*SHA-256 [a-f0-9]{64}/)
  })
})

describe('the inputs of a Python converter', () => {
  it.effect('are regular files of the pinned size', () =>
    Effect.gen(function* () {
      const folder = yield* temporaryFolder
      const name = 'SKM_Face.dna'
      const file = join(folder, 'file')
      const link = join(folder, 'link')
      const inputs = (path?: string) => () => pinnedInputs([name], path === undefined ? {} : {[name]: path})
      yield* rejects(inputs(), /Missing converter input SKM_Face.dna/)
      yield* Effect.promise(() => writeFile(file, 'short'))
      yield* rejects(inputs(file), /Invalid converter input/)
      yield* Effect.promise(() => truncate(file, sourcePin(name).bytes))
      yield* Effect.promise(() => symlink(file, link, 'file'))
      yield* rejects(inputs(link), /Invalid converter input/)
      yield* Effect.promise(() => mkdir(join(folder, 'folder')))
      yield* rejects(inputs(join(folder, 'folder')), /Invalid converter input/)
      const {bytes, sha256} = sourcePin(name)
      expect(yield* Effect.promise(inputs(file))).toEqual({[name]: {path: file, bytes, sha256}})
    }),
  )

  it.effect('a substituted material of the pinned size is refused', () =>
    Effect.gen(function* () {
      const folder = yield* temporaryFolder
      const sources: Record<string, string> = {}
      for (const name of characterPackages.materials?.sources.map(source => source.name) ?? []) {
        const path = join(folder, name)
        yield* Effect.promise(async () => {
          await writeFile(path, '')
          await truncate(path, sourcePin(name).bytes)
        })
        sources[name] = path
      }
      yield* rejects(() => materials.runs({sources, body: undefined}), /checksum/)
    }),
  )

  it('are checked before anything runs', async () => {
    await expect(surfaces.runs({sources: {}, body: undefined})).rejects.toThrow(/Missing converter input/)
  })
})
