// Orbit camera math and viewport frame sizes.
import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {LIMITS, fromCamera, metresPerPixel, pan, rotate, toCamera, zoom} from '../src/lib/orbit.ts'
import {MAX_SIDE, frameSizes} from '../src/features/viewport/sizes.ts'

const close = (a: number[], b: number[], eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]!) < eps)

test('camera → orbit → camera round-trips', () => {
  const camera = {
    position: [4.27, 1.31, 5.62] as [number, number, number],
    target: [0, 0.8, 0] as [number, number, number],
  }
  const back = toCamera(fromCamera(camera))
  assert.ok(close(back.position, camera.position), JSON.stringify(back))
  assert.ok(close(back.target, camera.target))
})

test('a front camera has zero yaw; dragging right turns around the character', () => {
  const o = fromCamera({position: [0, 1, 5], target: [0, 1, 0]})
  assert.ok(Math.abs(o.yaw) < 1e-12)
  assert.equal(o.distance, 5)
  const turned = rotate(o, 100, 0)
  assert.ok(turned.yaw < 0)
  assert.equal(turned.distance, 5)
  assert.ok(
    Math.abs(Math.hypot(...toCamera(turned).position.map((v, i) => v - turned.target[i]!)) - 5) < 1e-9,
    'distance kept',
  )
})

test('pitch and distance are clamped', () => {
  const o = fromCamera({position: [0, 1, 5], target: [0, 1, 0]})
  assert.equal(rotate(o, 0, 1e6).pitch, LIMITS.maxPitch)
  assert.equal(rotate(o, 0, -1e6).pitch, -LIMITS.maxPitch)
  assert.equal(zoom(o, 1e-6).distance, LIMITS.minDistance)
  assert.equal(zoom(o, 1e6).distance, LIMITS.maxDistance)
})

test('panning moves the target in the camera plane', () => {
  const o = fromCamera({position: [0, 1, 5], target: [0, 1, 0]})
  const mpp = metresPerPixel(o, 800)
  const right = pan(o, -100, 0, mpp) // drag left → look further right
  assert.ok(right.target[0] > 0 && Math.abs(right.target[1] - 1) < 1e-12 && Math.abs(right.target[2]) < 1e-12)
  const up = pan(o, 0, 100, mpp) // drag down → look further up
  assert.ok(up.target[1] > 1)
  assert.equal(up.distance, o.distance)
})

test('draft and full frames share one exact aspect ratio', () => {
  for (const [w, h, dpr] of [
    [784, 856, 1],
    [1093, 1001, 2],
    [1500, 1200, 2],
    [65, 64, 1],
  ] as const) {
    const s = frameSizes(w, h, dpr)
    assert.equal(s.draft.width * s.full.height, s.draft.height * s.full.width, `${w}x${h}`)
    assert.ok(s.css.width >= w && s.css.height >= h && s.css.width - w < 8 && s.css.height - h < 8)
    assert.ok(Math.max(s.full.width, s.full.height) <= MAX_SIDE)
    assert.ok(s.draft.width < s.full.width)
  }
  assert.ok(frameSizes(800, 800, 2).full.width > frameSizes(800, 800, 1).full.width, 'hi-dpi gets more pixels')
})
