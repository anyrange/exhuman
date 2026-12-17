// The golden comparison must notice every kind of change it claims to cover. Synthetic
// files only: real goldens come from the licensed character and never enter the checkout.
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {deflateSync} from 'node:zlib'
import {onTestFinished, test} from 'vite-plus/test'
import {compareScenario, differences} from '../golden/compare.ts'
import {diffPixels, encodeNumbers, sha256, summarizeGlb, type Pixels} from '../golden/formats.ts'

type Json = Record<string, any>

/** A one-triangle rigged, animated GLB. `edit` changes the document or the binary data before packing. */
function glb(edit: (json: Json, floats: Float32Array) => void = () => {}) {
  const floats = new Float32Array(9 + 16 + 2 + 6)
  floats.set([0, 0, 0, 1, 0, 0, 0, 1, 0])
  floats.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 9)
  floats.set([0, 1], 25)
  floats.set([0, 1, 0, 0, 2, 0], 27)
  const json: Json = {
    asset: {version: '2.0', generator: 'test'},
    scenes: [{nodes: [0]}],
    nodes: [
      {name: 'root', children: [1], translation: [0, 1, 0]},
      {name: 'body', mesh: 0, skin: 0},
    ],
    meshes: [{primitives: [{attributes: {POSITION: 0}, material: 0}]}],
    skins: [{joints: [0], inverseBindMatrices: 1}],
    materials: [{name: 'skin', pbrMetallicRoughness: {roughnessFactor: 0.5, baseColorTexture: {index: 0}}}],
    textures: [{source: 0, sampler: 0}],
    samplers: [{wrapS: 10497}],
    images: [{uri: 'data:,one'}],
    animations: [
      {
        channels: [{sampler: 0, target: {node: 0, path: 'translation'}}],
        samplers: [{input: 2, output: 3, interpolation: 'LINEAR'}],
      },
    ],
    accessors: [
      {bufferView: 0, componentType: 5126, count: 3, type: 'VEC3'},
      {bufferView: 0, byteOffset: 36, componentType: 5126, count: 1, type: 'MAT4'},
      {bufferView: 0, byteOffset: 100, componentType: 5126, count: 2, type: 'SCALAR'},
      {bufferView: 0, byteOffset: 108, componentType: 5126, count: 2, type: 'VEC3'},
    ],
    bufferViews: [{buffer: 0, byteLength: floats.byteLength}],
    buffers: [{byteLength: floats.byteLength}],
  }
  edit(json, floats)
  const text = Buffer.from(JSON.stringify(json))
  const body = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const bin = Buffer.from(floats.buffer)
  const head = Buffer.alloc(20)
  head.write('glTF')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(28 + body.length + bin.length, 8)
  head.writeUInt32LE(body.length, 12)
  head.write('JSON', 16)
  const chunk = Buffer.alloc(8)
  chunk.writeUInt32LE(bin.length, 0)
  chunk.write('BIN\0', 4)
  return Buffer.concat([head, body, chunk, bin])
}

const changed = (edit: (json: Json, floats: Float32Array) => void) =>
  differences(summarizeGlb(glb()), summarizeGlb(glb(edit)))

test('the same GLB has no differences, and neither has rounding noise', () => {
  assert.deepEqual(
    changed(() => {}),
    [],
  )
  assert.deepEqual(
    changed((json, floats) => {
      json.nodes[0].translation[1] += 1e-9
      floats[3]! += 1e-7
    }),
    [],
  )
})

const breaks: Record<string, (json: Json, floats: Float32Array) => void> = {
  'a node translation': json => (json.nodes[0].translation[0] = 0.01),
  'the node hierarchy': json => {
    json.nodes[0].children = []
    json.scenes[0].nodes = [0, 1]
  },
  'the joint order': json => (json.skins[0].joints = [1]),
  'an inverse bind matrix': (_json, floats) => (floats[21]! += 0.01),
  'a material factor': json => (json.materials[0].pbrMetallicRoughness.roughnessFactor = 0.51),
  'a texture reference': json => delete json.materials[0].pbrMetallicRoughness.baseColorTexture,
  'a sampler setting': json => (json.samplers[0].wrapS = 33071),
  'image data': json => (json.images[0].uri = 'data:,two'),
  'an animation target': json => (json.animations[0].channels[0].target.path = 'scale'),
  'animation key values': (_json, floats) => (floats[31]! += 0.01),
  'a vertex': (_json, floats) => (floats[4]! += 0.01),
  'a NaN vertex': (_json, floats) => (floats[0] = NaN),
  'extras of a node': json => (json.nodes[1].extras = {type: 'hoodie'}),
}
for (const [name, edit] of Object.entries(breaks))
  test(`a GLB golden notices ${name}`, () => assert.notDeepEqual(changed(edit), []))

test('sparse accessors are hashed with their overrides', () => {
  const sparse = (value: number) => (json: Json, floats: Float32Array) => {
    new Uint8Array(floats.buffer)[100] = 1 // the index of the replaced element
    floats[27] = value
    json.accessors[0].sparse = {
      count: 1,
      indices: {bufferView: 0, byteOffset: 100, componentType: 5121},
      values: {bufferView: 0, byteOffset: 108},
    }
  }
  const of = (value: number) => (summarizeGlb(glb(sparse(value))).accessors as Json[])[0]!.hash
  assert.notEqual(of(5), of(6))
  assert.notEqual(of(5), (summarizeGlb(glb()).accessors as Json[])[0]!.hash)
})

test('a compressed bufferView is refused, not skipped', () => {
  assert.throws(
    () => summarizeGlb(glb(json => (json.bufferViews[0].extensions = {EXT_meshopt_compression: {}}))),
    /compressed/,
  )
})

test('NaN, the infinities, null and 0 stay distinct when stored', () => {
  const stored = (value: unknown) => JSON.stringify(encodeNumbers({value}))
  assert.equal(new Set([NaN, Infinity, -Infinity, null, 0].map(stored)).size, 5)
})

const flat = (size: number, value: number, red = value): Pixels => ({
  width: size,
  height: size,
  data: new Uint8Array(size * size * 4).fill(value).map((v, i) => (i % 4 ? v : red)),
})

function png({width, height, data}: Pixels) {
  const chunk = (type: string, body: Buffer) => {
    const out = Buffer.alloc(12 + body.length)
    out.writeUInt32BE(body.length, 0)
    out.write(type, 4)
    body.copy(out, 8)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 6], 8)
  const rows = Buffer.concat(
    Array.from({length: height}, (_, y) =>
      Buffer.concat([Buffer.of(0), data.subarray(y * width * 4, (y + 1) * width * 4)]),
    ),
  )
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('renders: identical on the same GPU, tolerance with a tile gate across GPUs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'exh-golden-test-'))
  onTestFinished(() => rmSync(dir, {recursive: true}))
  const check = (image: Pixels, exact: boolean) => {
    const file = (name: string, pixels: Pixels) => {
      writeFileSync(join(dir, name), png(pixels))
      return {file: name, sha256: sha256(png(pixels))}
    }
    return compareScenario({
      name: 's',
      checks: ['render:front'],
      golden: {checks: {'render:front': file('golden.png', flat(512, 100))}},
      current: {checks: {'render:front': file('run.png', image)}},
      goldenDir: dir,
      runDir: dir,
      exact,
    })[0]!.ok
  }
  assert.equal(check(flat(512, 100), true), true)
  assert.equal(check(flat(512, 100, 101), true), false, 'one level off fails on the same GPU')
  assert.equal(check(flat(512, 100, 101), false), true, 'one level off is fine on another GPU')
  // 225 of 262144 pixels (0.09 %) and a mean of 0.13: under both global limits, but a visible hole.
  const hole = flat(512, 100)
  for (let y = 32; y < 47; y++)
    for (let x = 32; x < 47; x++) hole.data.fill(250, (y * 512 + x) * 4, (y * 512 + x) * 4 + 4)
  const d = diffPixels(flat(512, 100), hole)
  assert.ok(d.over <= 0.001 && d.mean <= 0.5 && d.tile.x === 32 && d.tile.y === 32)
  assert.equal(check(hole, false), false, 'a local hole fails the tile gate')
})

test('state, missing checks and missing goldens fail', () => {
  const run = (golden: Json | undefined, current: Json) =>
    compareScenario({
      name: 's',
      checks: ['state'],
      golden: golden && {checks: golden},
      current: {checks: current},
      goldenDir: '',
      runDir: '',
      exact: true,
    })[0]!.ok
  assert.equal(run({state: {waist: 64}}, {state: {waist: 64}}), true)
  assert.equal(run({state: {waist: 64}}, {state: {waist: 64.00001}}), false)
  assert.equal(run({state: {waist: 64}}, {state: {}}), false)
  assert.equal(run({}, {state: {waist: 64}}), false)
  assert.equal(run(undefined, {state: {waist: 64}}), false)
})
