// Smoothing of values that are only known in places.

/** Three box blurs in a row, each `radius` wide on either side: close to a Gaussian of 1.0 to 1.1 radii. */
export function blur(values: Float32Array, width: number, height: number, sigma: number): Float32Array {
  const radius = Math.max(1, Math.round(sigma * 0.95))
  let from = Float32Array.from(values),
    to = new Float32Array(values.length)
  const pass = (count: number, length: number, step: number, next: number) => {
    const size = 2 * radius + 1
    for (let line = 0; line < count; line++) {
      const start = line * next
      const at = (i: number) => from[start + Math.max(0, Math.min(length - 1, i)) * step]!
      let sum = 0
      for (let i = -radius; i <= radius; i++) sum += at(i)
      for (let i = 0; i < length; i++) {
        to[start + i * step] = sum / size
        sum += at(i + radius + 1) - at(i - radius)
      }
    }
    ;[from, to] = [to, from]
  }
  for (let k = 0; k < 3; k++) {
    pass(height, width, 1, width)
    pass(width, height, width, 1)
  }
  return from
}

/** The blur of the known values alone; where nothing is known nearby it takes what is known further off. */
export function smoothKnown(
  values: Float32Array,
  known: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  const held = blur(
    values.map((v, i) => v * known[i]!),
    width,
    height,
    sigma,
  )
  const share = blur(known, width, height, sigma)
  const out = new Float32Array(values.length)
  let holes = false
  for (let i = 0; i < out.length; i++) {
    if (share[i]! > 0.02) out[i] = held[i]! / share[i]!
    else holes = true
  }
  if (!holes || sigma > width / 3) return out
  const wider = smoothKnown(values, known, width, height, 2 * sigma)
  for (let i = 0; i < out.length; i++) {
    const t = Math.min(1, share[i]! / 0.1)
    out[i] = share[i]! > 0.02 ? out[i]! * t + wider[i]! * (1 - t) : wider[i]!
  }
  return out
}

/** The middle value of those that `keep` accepts, or 0. */
export function medianOf(values: Float32Array, keep: (i: number) => boolean): number {
  const some: number[] = []
  for (let i = 0; i < values.length; i += 3) if (keep(i)) some.push(values[i]!)
  some.sort((a, b) => a - b)
  return some[some.length >> 1] ?? 0
}

export const ramp = (from: number, to: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
