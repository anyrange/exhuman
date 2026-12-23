// Binary masks on a pixel grid, and the signed distance to their outline.

export interface Mask {
  readonly width: number
  readonly height: number
  /** 1 inside the figure, row by row. */
  readonly data: Uint8Array
}

export interface Box {
  readonly left: number
  readonly top: number
  /** One past the last column and row. */
  readonly right: number
  readonly bottom: number
}

export interface Piece extends Box {
  readonly id: number
  readonly area: number
}

export const emptyMask = (width: number, height: number): Mask => ({
  width,
  height,
  data: new Uint8Array(width * height),
})

/** The connected pieces of `mask` with this value, and for every pixel the id of its piece (0: none). */
export function piecesOf({width, height, data}: Mask, value = 1): {ids: Int32Array; pieces: Piece[]} {
  const ids = new Int32Array(data.length),
    stack = new Int32Array(data.length),
    pieces: Piece[] = []
  for (let start = 0; start < data.length; start++) {
    if (data[start] !== value || ids[start]) continue
    const id = pieces.length + 1
    let size = 1,
      area = 0,
      left = width,
      right = 0,
      top = height,
      bottom = 0
    ids[start] = id
    stack[0] = start
    const visit = (j: number) => {
      if (data[j] !== value || ids[j]) return
      ids[j] = id
      stack[size++] = j
    }
    while (size) {
      const i = stack[--size]!
      const x = i % width,
        y = (i - x) / width
      area++
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
      if (x > 0) visit(i - 1)
      if (x < width - 1) visit(i + 1)
      if (y > 0) visit(i - width)
      if (y < height - 1) visit(i + width)
    }
    pieces.push({id, area, left, right, top, bottom})
  }
  return {ids, pieces}
}

export function boxOf({width, height, data}: Mask): Box | null {
  let left = width,
    right = 0,
    top = height,
    bottom = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[y * width + x]) {
        left = Math.min(left, x)
        right = Math.max(right, x + 1)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y + 1)
      }
  return right > left ? {left, right, top, bottom} : null
}

/**
 * The mask on another grid: `scale` source pixels per target pixel, from the source point (left, top).
 * A target pixel is filled when at least half of what it covers is.
 */
export function resample(source: Mask, left: number, top: number, scale: number, width: number, height: number): Mask {
  const out = emptyMask(width, height),
    n = Math.max(1, Math.min(4, Math.round(scale)))
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let filled = 0
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const sx = Math.floor(left + (x + (i + 0.5) / n) * scale),
            sy = Math.floor(top + (y + (j + 0.5) / n) * scale)
          if (sx >= 0 && sy >= 0 && sx < source.width && sy < source.height && source.data[sy * source.width + sx])
            filled++
        }
      out.data[y * width + x] = 2 * filled >= n * n ? 1 : 0
    }
  return out
}

const FAR = 1e9

/** Exact squared distances along one line (Felzenszwalb and Huttenlocher), in place. */
function sweep(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0
  v[0] = 0
  z[0] = -Infinity
  z[1] = Infinity
  for (let q = 1; q < n; q++) {
    let s: number
    for (;;) {
      const p = v[k]!
      s = (f[q]! + q * q - (f[p]! + p * p)) / (2 * q - 2 * p)
      if (s > z[k]! || k === 0) break
      k--
    }
    if (s <= z[k]!) s = -Infinity
    else k++
    v[k] = q
    z[k] = s
    z[k + 1] = Infinity
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++
    const p = v[k]!
    d[q] = (q - p) ** 2 + f[p]!
  }
  for (let q = 0; q < n; q++) f[q] = d[q]!
}

function distanceTo({width, height, data}: Mask, value: number): Float64Array {
  const out = new Float64Array(data.length),
    n = Math.max(width, height)
  const line = new Float64Array(n),
    d = new Float64Array(n),
    v = new Int32Array(n),
    z = new Float64Array(n + 1)
  for (let i = 0; i < data.length; i++) out[i] = data[i] === value ? 0 : FAR
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) line[y] = out[y * width + x]!
    sweep(line, height, d, v, z)
    for (let y = 0; y < height; y++) out[y * width + x] = line[y]!
  }
  for (let y = 0; y < height; y++) {
    const at = y * width
    for (let x = 0; x < width; x++) line[x] = out[at + x]!
    sweep(line, width, d, v, z)
    for (let x = 0; x < width; x++) out[at + x] = Math.sqrt(line[x]!)
  }
  return out
}

/** The distance of every pixel to the outline in pixels, positive inside, no larger than `limit`. */
export function signedDistance(mask: Mask, limit: number): Float32Array {
  const inside = distanceTo(mask, 0),
    outside = distanceTo(mask, 1),
    out = new Float32Array(inside.length)
  for (let i = 0; i < out.length; i++) {
    const d = mask.data[i] ? inside[i]! - 0.5 : 0.5 - outside[i]!
    out[i] = Math.max(-limit, Math.min(limit, d))
  }
  return out
}
