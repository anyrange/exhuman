// The hair as one closed surface without textures, for stylised looks and game exports with few draw calls.
// The opaque core under the cards is no help here: it stays inside the hair and leaves out thin hairlines
// and ends, which the cards draw. This surface has to hold every strand by itself.
import {BufferAttribute, BufferGeometry} from 'three'
import {N} from '../curves.ts'
import type {ExportFibers} from '../../types/hair-locks.ts'

/** Hair density on a grid of `w` × `b` × `d` points, `h` metres apart. */
interface Field {
  w: number
  b: number
  d: number
  h: number
  data: Float32Array
  origin: number[]
  threshold: number
}

/** Grid points along the longest side, and the finest spacing in metres. */
const cells = 130,
  finest = 0.0025
/** The hair starts where the density is this share of its median: low enough for one layer on the scalp. */
const edge = 0.3

const thin = 'This hairstyle is too thin for a closed shell. Export it as cards instead.'

function density({out}: Pick<ExportFibers, 'out'>): Field {
  if (!out.length) throw Error(thin)
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < out.length; i++) {
    low[i % 3] = Math.min(low[i % 3], out[i])
    high[i % 3] = Math.max(high[i % 3], out[i])
  }
  const extent = low.map((v, k) => high[k] - v),
    h = Math.max(finest, Math.max(...extent) / cells),
    origin = low.map(v => v - 4 * h),
    [w, b, d] = extent.map(v => Math.ceil(v / h) + 9)
  let data = new Float32Array(w * b * d),
    next = new Float32Array(data.length)
  for (let i = 0; i < out.length; i += 3) {
    if ((i / 3) % N === 0) continue
    const [x, y, z] = [0, 1, 2].map(k => (out[i - 3 + k] - origin[k]) / h),
      [u, v, s] = [0, 1, 2].map(k => (out[i + k] - out[i - 3 + k]) / h),
      steps = Math.max(1, Math.ceil(2 * Math.hypot(u, v, s)))
    for (let j = 0; j < steps; j++) {
      const t = (j + 0.5) / steps
      data[Math.round(x + u * t) + w * (Math.round(y + v * t) + b * Math.round(z + s * t))]++
    }
  }
  // Two passes close the gaps between neighbouring strands before the surface is drawn.
  for (let pass = 0; pass < 2; pass++)
    for (const stride of [1, w, w * b]) {
      for (let i = stride; i < data.length - stride; i++)
        next[i] = 0.25 * (data[i - stride] + 2 * data[i] + data[i + stride])
      ;[data, next] = [next, data]
    }
  const filled = data.filter(v => v > 0.02).sort()
  return {w, b, d, h, data, origin, threshold: Math.max(0.02, edge * (filled[filled.length >> 1] ?? 0))}
}

/** The corners of a grid cell around its body diagonal: every pair in a row is one of its six tetrahedra. */
const around = [1, 3, 2, 6, 4, 5, 1]
/** Smoothing steps. The negative ones push back out, so locks keep their size. */
const smoothing = [0.45, 0.42, -0.32, 0.4, -0.25]

/**
 * The surface where the density passes its threshold. Tetrahedra have no ambiguous faces and every cut edge
 * owns one vertex, so two tufts that meet in a cell still close.
 */
function closedSurface({w, b, d, h, data, origin, threshold}: Field): BufferGeometry {
  const plane = w * b,
    offsets = [0, 1, w, w + 1, plane, plane + 1, plane + w, plane + w + 1]
  const at = (i: number) => [i % w, Math.floor(i / w) % b, Math.floor(i / plane)] as const
  const points: number[] = [],
    indices: number[] = [],
    cut = new Map<number, number>()

  function crossing(inside: number, outside: number): number {
    const key = Math.min(inside, outside) * data.length + Math.max(inside, outside),
      known = cut.get(key)
    if (known !== undefined) return known
    const share = (threshold - data[inside]) / (data[outside] - data[inside]),
      t = Math.max(0.02, Math.min(0.98, share))
    const p = at(inside),
      q = at(outside),
      id = points.length / 3
    for (let k = 0; k < 3; k++) points.push(p[k] * (1 - t) + q[k] * t)
    cut.set(key, id)
    return id
  }
  // Wind each triangle so that it faces from the hair to the air.
  function face(i: number, j: number, k: number, out: readonly number[]): void {
    const [ax, ay, az] = [3 * i, 3 * i + 1, 3 * i + 2],
      [ux, uy, uz] = [points[3 * j] - points[ax], points[3 * j + 1] - points[ay], points[3 * j + 2] - points[az]],
      [vx, vy, vz] = [points[3 * k] - points[ax], points[3 * k + 1] - points[ay], points[3 * k + 2] - points[az]]
    const facing = (uy * vz - uz * vy) * out[0] + (uz * vx - ux * vz) * out[1] + (ux * vy - uy * vx) * out[2]
    if (facing < 0) indices.push(i, k, j)
    else indices.push(i, j, k)
  }
  function tetrahedron(corners: readonly number[]): void {
    const hair = corners.filter(i => data[i] >= threshold),
      air = corners.filter(i => data[i] < threshold)
    if (!hair.length || !air.length) return
    const from = at(hair[0]),
      out = at(air[0]).map((v, k) => v - from[k])
    if (hair.length === 2) {
      const i = crossing(hair[0], air[0]),
        j = crossing(hair[0], air[1]),
        k = crossing(hair[1], air[0]),
        l = crossing(hair[1], air[1])
      face(i, j, k, out)
      face(k, j, l, out)
    } else {
      const cuts = hair.length === 1 ? air.map(a => crossing(hair[0], a)) : hair.map(a => crossing(a, air[0]))
      face(cuts[0], cuts[1], cuts[2], out)
    }
  }

  for (let z = 0; z < d - 1; z++)
    for (let y = 0; y < b - 1; y++)
      for (let x = 0; x < w - 1; x++) {
        const cell = x + y * w + z * plane,
          hair = data[cell] >= threshold
        if (offsets.every(o => data[cell + o] >= threshold === hair)) continue
        for (let m = 0; m < 6; m++)
          tetrahedron([cell, cell + offsets[around[m]], cell + offsets[around[m + 1]], cell + offsets[7]])
      }
  if (!indices.length) throw Error(thin)

  const degree = new Uint16Array(points.length / 3),
    sum = new Float64Array(points.length)
  for (const i of indices) degree[i]++
  for (const gain of smoothing) {
    sum.fill(0)
    for (let k = 0; k < indices.length; k++) {
      const i = 3 * indices[k],
        j = 3 * indices[k % 3 === 2 ? k - 2 : k + 1]
      for (let c = 0; c < 3; c++) sum[i + c] += points[j + c]
    }
    for (let i = 0; i < points.length; i++) points[i] += gain * (sum[i] / degree[Math.floor(i / 3)] - points[i])
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(
      Float32Array.from(points, (v, i) => origin[i % 3] + h * v),
      3,
    ),
  )
  geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1))
  geometry.computeVertexNormals()
  return geometry
}

export const groomShell = (fibers: Pick<ExportFibers, 'out'>): BufferGeometry => closedSurface(density(fibers))
