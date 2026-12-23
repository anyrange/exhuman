import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'fflate'
import {
  checkedPhoto,
  drawPhoto,
  emptyPlanes,
  hasPhoto,
  onPhoto,
  packPhoto,
  photoGLSL,
  photoSize,
  unpackPhoto,
} from '../src/skin/photo-map.ts'
import {readComplexion, together} from '../src/match/skin.ts'

const N = photoSize
const spot = (x, y) => {
  // A point of the resting face in millimetres, on the cylinder the map is wrapped round.
  const angle = x / 82
  return [0.082 * Math.sin(angle), 1.6 + y / 1000, 0.012 + 0.082 * Math.cos(angle)]
}
const texel = (x, y) => {
  const [u, v] = onPhoto(...spot(x, y))
  return Math.floor(v) * N + Math.floor(u)
}

test('a photo skin survives packing within a step, and nothing is kept where the picture says nothing', () => {
  const planes = emptyPlanes()
  for (let i = 0; i < planes.weight.length; i++) {
    const [x, y] = [i % N, Math.floor(i / N)]
    planes.light[i] = 0.5 * Math.sin(x / 9) * Math.cos(y / 11)
    planes.red[i] = 0.1 * Math.sin(x / 80)
    planes.blue[i] = -0.15 * Math.cos(y / 90)
    planes.weight[i] = x < N / 2 ? 1 : 0
  }
  const read = unpackPhoto(packPhoto(planes))
  for (let i = 0; i < planes.weight.length; i += 37) {
    const x = i % N
    if (x < N / 2 - 8) {
      assert.ok(Math.abs(read.light[i] - planes.light[i]) <= 0.5 / 48 + 1e-6)
      assert.ok(Math.abs(read.red[i] - planes.red[i]) < 0.02)
      assert.ok(Math.abs(read.weight[i] - 1) < 0.01)
    } else if (x >= N / 2) assert.equal(read.light[i], 0)
  }
})
test('a damaged photo skin is refused', () => {
  for (const map of [undefined, '', 'not base64!', 'AAAA', btoa('hello'), 'A'.repeat(700_000)])
    assert.throws(() => unpackPhoto(map), /photo skin/)
  // Well packed, but of another size.
  for (const size of [100, 2_000_000]) {
    const bytes = deflateSync(new Uint8Array(size))
    assert.throws(() => unpackPhoto(btoa(String.fromCharCode(...bytes))), /photo skin/)
  }
  assert.throws(() => checkedPhoto({version: 2, map: ''}), /version/)
  assert.equal(checkedPhoto(undefined), undefined)
  const map = packPhoto(emptyPlanes())
  const kept = checkedPhoto({version: 1, map, strength: 400, from: [{picture: 'a.png', sha256: 'ab', more: 1}, 7], x: 1})
  assert.deepEqual(kept, {version: 1, map, strength: 100, from: [{picture: 'a.png', sha256: 'ab'}]})
  assert.equal(hasPhoto({photoSkin: kept}), true)
  assert.equal(hasPhoto({photoSkin: {...kept, strength: 0}}), false)
  assert.equal(hasPhoto({}), false)
})
test('the four layers of the texture join without a seam', () => {
  const planes = emptyPlanes()
  for (let i = 0; i < planes.light.length; i++) planes.light[i] = ((i % N) + Math.floor(i / N)) / (2 * N) - 0.5
  const layer = 384
  const data = new Uint8Array(layer * layer * 4 * 7)
  drawPhoto(planes, data)
  const at = (l, x, y) => data[4 * (((3 + l) * layer + y) * layer + x)]
  for (const y of [40, 200, 340])
    for (let k = -20; k < 20; k++) assert.equal(at(0, 352 + k, y), at(1, 32 + k, y))
  for (const x of [40, 200, 340]) for (let k = -20; k < 20; k++) assert.equal(at(0, x, 352 + k), at(2, x, 32 + k))
  assert.ok(data.subarray(0, 3 * layer * layer * 4).every(v => v === 0))
  assert.match(photoGLSL.trim(), /^#ifdef SKIN_PHOTO[^]*#endif$/)
})

// A face without a person: a half cylinder with the features of a drawing on it.
const eye = (cx, count = 16) => ring(cx, 4, 14, 5, count)
const ring = (cx, cy, rx, ry, count) =>
  Array.from({length: count}, (_, i) => {
    const a = (2 * Math.PI * i) / count
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
  })
function drawing() {
  const mm = Array.from({length: 478}, (_, i) => [((i * 37) % 130) - 65, ((i * 53) % 165) - 95])
  const put = (ids, points) => ids.forEach((id, i) => (mm[id] = points[i]))
  put([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], eye(-31))
  put([263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249], eye(31))
  put([70, 63, 105, 66, 107, 55, 65, 52, 53, 46], ring(-31, 22, 17, 3, 10))
  put([300, 293, 334, 296, 336, 285, 295, 282, 283, 276], ring(31, 22, 17, 3, 10))
  put(
    [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
    ring(0, -62, 24, 8, 20),
  )
  put([98, 97, 2, 94, 19, 125, 44, 220, 115, 48, 64], ring(-7, -38, 6, 3, 11))
  put([327, 326, 354, 274, 440, 344, 278, 294], ring(7, -38, 6, 3, 8))
  mm[168] = [0, 14]
  mm[152] = [0, -98]
  return mm
}
const PX = 5
const [W, H] = [800, 1150]
const inPicture = (x, y) => {
  const [px, py] = spot(x, y)
  return [W / 2 + px * 1000 * PX, H / 2 - (py - 1.6) * 1000 * PX]
}
/** A picture of the drawing: `paint` says what lies at a point, in mm along the skin. */
function portrait(paint) {
  const rest = [],
    triangles = [],
    columns = 81,
    rows = 91
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) rest.push(...spot(-120 + 3 * i, -130 + 2.5 * j))
  for (let j = 0; j + 1 < rows; j++)
    for (let i = 0; i + 1 < columns; i++) {
      const a = j * columns + i
      triangles.push(a, a + 1, a + columns, a + 1, a + columns + 1, a + columns)
    }
  const vertices = rest.length / 3
  const projected = new Float32Array(rest.length),
    facing = new Float32Array(vertices)
  for (let v = 0; v < vertices; v++) {
    projected[3 * v] = W / 2 + rest[3 * v] * 1000 * PX
    projected[3 * v + 1] = H / 2 - (rest[3 * v + 1] - 1.6) * 1000 * PX
    projected[3 * v + 2] = rest[3 * v + 2]
    facing[v] = (rest[3 * v + 2] - 0.012) / 0.082
  }
  const data = new Uint8ClampedArray(4 * W * H)
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const side = (px + 0.5 - W / 2) / PX / 82,
        i = 4 * (py * W + px)
      const color = Math.abs(side) < 1 ? paint(82 * Math.asin(side), (H / 2 - py - 0.5) / PX) : [0.6, 0.6, 0.6]
      for (let c = 0; c < 3; c++) {
        const v = color[c]
        data[i + c] = 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
      }
      data[i + 3] = 255
    }
  const face = {points: drawing().map(([x, y]) => inPicture(x, y)), turn: 0}
  return [
    {pixels: {width: W, height: H, data}, face, drawn: face, projected, facing},
    {rest: Float32Array.from(rest), triangles: Uint32Array.from(triangles), vertices},
  ]
}
const SKIN = [0.5, 0.28, 0.19]
const shaded = (color, by) => color.map(v => v * by)

test('a mole is found where it is, and the light of the room is not taken for skin', () => {
  const planes = readComplexion(
    ...portrait((x, y) => {
      const mole = Math.hypot(x + 38, y + 30) < 1.6
      // Light from the left, which leaves the right cheek at half.
      return shaded(mole ? [0.16, 0.06, 0.04] : SKIN, 0.75 - 0.25 * Math.sin(x / 60))
    }),
  )
  assert.ok(planes)
  assert.ok(planes.weight[texel(-38, -30)] > 0.9)
  assert.ok(planes.light[texel(-38, -30)] < -0.6, `${planes.light[texel(-38, -30)]}`)
  assert.ok(planes.red[texel(-38, -30)] > 0.1)
  for (const [x, y] of [
    [38, -30],
    [-45, -10],
    [45, -10],
    [0, 45],
    [-30, -60],
    [30, -60],
  ])
    assert.ok(Math.abs(planes.light[texel(x, y)]) < 0.06, `${x},${y}: ${planes.light[texel(x, y)]}`)
})
test('lips stay the own ones, lids take the skin around them, and hair is not painted on the forehead', () => {
  const planes = readComplexion(
    ...portrait((x, y) => {
      if (y > 48 && x > 0) return [0.02, 0.015, 0.012]
      // One strand that hangs into the face, and a brow.
      if (y > 30 && Math.abs(x + 20) < 0.6) return [0.02, 0.015, 0.012]
      if (Math.hypot((Math.abs(x) - 31) / 14, (y - 4) / 5) < 1.1) return [0.1, 0.1, 0.1]
      if (Math.abs(y - 22) < 3 && Math.abs(Math.abs(x) - 31) < 17) return [0.03, 0.02, 0.015]
      return SKIN
    }),
  )
  assert.ok(planes)
  for (const [x, y] of [
    [0, -62],
    [25, 70],
  ])
    assert.ok(planes.weight[texel(x, y)] < 0.05, `${x},${y}`)
  // The skin under a brow and beside the hair goes on as it is around them.
  for (const [x, y] of [
    [31, 22],
    [31, 11],
    [-20, 40],
    [20, 40],
  ])
    assert.ok(Math.abs(planes.light[texel(x, y)]) < 0.08, `${x},${y}: ${planes.light[texel(x, y)]}`)
})
test('a face that is turned away gives no skin', () => {
  const [seen, mesh] = portrait(() => SKIN)
  assert.equal(readComplexion({...seen, facing: seen.facing.map(() => 0.1)}, mesh), null)
})
test('of two portraits each spot comes from the one that sees it better', () => {
  const [a, b] = [emptyPlanes(), emptyPlanes()]
  a.light.fill(-0.4)
  b.light.fill(0.4)
  a.weight.fill(1)
  b.weight.fill(0.3)
  a.weight[7] = 0
  const both = together([
    {planes: a, share: 1},
    {planes: b, share: 1},
  ])
  assert.ok(both.light[0] < -0.38)
  assert.ok(Math.abs(both.light[7] - 0.4) < 1e-6)
  assert.equal(both.weight[0], 1)
})
