import {DataTexture, LinearMipmapLinearFilter, LinearFilter, RepeatWrapping} from 'three'
import type {IUniform} from 'three'
import type {GarmentMaterialWithDefines} from '../types/damage.ts'

// One seamless repeat of three knit and three purl columns, eight courses.
// Rasterize the upper envelope of round strands once. Unlike a screen-space
// bump function the recessed parts of each loop occlude the row below, and
// hardware filtering can integrate the small loops as the camera pulls back.
const n = 384
function rasterize(): Uint8Array {
  const step = n / 6,
    row = n / 8
  const height = new Float32Array(n * n).fill(-0.36)
  const ply = new Float32Array(n * n),
    fiber = new Float32Array(n * n)
  let seed = 0x75a4ad
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 - 0.5
  const index = (x: number, y: number) => ((y + n) % n) * n + ((x + n) % n)
  function strand(x: number, y: number, z: number, r: number, directionX: number, directionY: number, phase: number) {
    const radius = r * step,
      lo = Math.ceil(x - radius),
      end = Math.floor(x + radius)
    for (let j = Math.ceil(y - radius); j <= y + radius; j++) {
      const dy = (j - y) / radius
      for (let i = lo; i <= end; i++) {
        const dx = (i - x) / radius
        const h = 1 - dx * dx - dy * dy
        if (h <= 0) continue
        const k = index(i, j),
          top = z + r * Math.sqrt(h)
        if (top <= height[k]) continue
        height[k] = top
        ply[k] = phase + 4.6 * (dy * directionX - dx * directionY)
      }
    }
  }
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 8; j++) {
      const x = (i + 0.075 * random()) * step,
        y = (j + 0.128 * random()) * row
      // Forward stitches return as paired legs that dive under the next row.
      // The reverse face shows staggered heads and sinker loops instead.
      const knit = i < 2 || i === 5
      for (const side of [-1, 1]) {
        const radius = 0.208 + 0.031 * random(),
          angle = random() * 6.28
        for (let k = 0; k <= 36; k++) {
          const t = k / 36,
            a = Math.PI * t
          if (knit) {
            const offset = 0.044 + 0.363 * t + 0.04 * Math.sin(a)
            strand(
              x + side * offset * step,
              y + row * (1.46 * t - 0.73),
              0.05 - 0.2 * Math.cos(2 * a),
              radius,
              side * 0.22,
              1,
              angle + 7.4 * t,
            )
          } else {
            const u = t - 0.5
            strand(
              x + step * (side * 0.24 + u * 0.92),
              y + row * (side * 0.24 + 0.23 * Math.cos(Math.PI * u)),
              -0.038 - 0.19 * Math.cos(2 * a),
              radius,
              1,
              -u,
              angle + 7.4 * t,
            )
          }
        }
      }
    }
  // Loose filaments traverse multiple plies. Keep them in a separate channel
  // so the user can adjust the nap without changing the stitch relief.
  for (let i = 0; i < 4900; i++) {
    const x = random() * n,
      y = random() * n,
      a = random() * Math.PI * 2
    const len = 6 + 28 * (random() + 0.5),
      curvature = random() * 3
    for (let j = 0; j < len; j++) {
      const theta = a + (curvature * j) / len
      const u = Math.round(x + j * Math.cos(theta)),
        v = Math.round(y + j * Math.sin(theta))
      fiber[index(u, v)] += Math.sin((Math.PI * j) / len)
    }
  }
  const data = new Uint8ClampedArray(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      const dx = (height[index(x - 1, y)] - height[index(x + 1, y)]) * step * 0.5
      const dy = (height[index(x, y - 1)] - height[index(x, y + 1)]) * step * 0.5
      const twist = Math.cos(3 * ply[i]),
        noise = random(),
        inv = 1 / Math.sqrt(1 + dx * dx + dy * dy)
      data[4 * i] = 127.5 + 117 * dx * inv + 13 * twist + noise * 26
      data[4 * i + 1] = 127.5 + 117 * dy * inv + 13 * Math.sin(3 * ply[i]) + noise * 26
      data[4 * i + 2] = 91 + height[i] * 257 + 38 * inv + twist * 8 + noise * 31
      data[4 * i + 3] = fiber[i] * 142 + noise * 60 + 38
    }
  return new Uint8Array(data.buffer)
}

let pixels: Uint8Array | undefined
export function woolPixels(prepared?: Uint8Array): Uint8Array {
  return (pixels ??= prepared ?? rasterize())
}
function yarnTile(): DataTexture {
  const texture = new DataTexture(woolPixels(), n, n)
  texture.name = 'Wool loops'
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.anisotropy = 4
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

let thread: DataTexture | null = null,
  users = 0
export function bindWool(
  material: GarmentMaterialWithDefines,
  uniform: IUniform<DataTexture | null>,
  enabled: boolean,
): void {
  if (Boolean(uniform.value) === enabled) return
  if (enabled) {
    uniform.value = thread ??= yarnTile()
    users++
    material.defines!.CLOTH_WOOL = 1
  } else {
    uniform.value = null
    delete material.defines!.CLOTH_WOOL
    users--
    if (users === 0) {
      thread!.dispose()
      thread = null
    }
  }
  material.needsUpdate = true
}
