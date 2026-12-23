// Smooth curves through the keys of a made clip. A curve never leaves the range of the two keys around
// it: it slows down where the motion turns around and flows through the keys on the way.

export interface Curve {
  (time: number, out: Float64Array): Float64Array
}

/** A monotone cubic through `values` at rising `times`. Rows are vectors of one length. */
export function curve(times: readonly number[], values: readonly ArrayLike<number>[]): Curve {
  const n = times.length,
    size = values[0].length
  const slopes = values.map(() => new Float64Array(size))
  for (let i = 1; i < n - 1; i++) {
    const before = times[i] - times[i - 1],
      after = times[i + 1] - times[i]
    for (let k = 0; k < size; k++) {
      const a = (values[i][k] - values[i - 1][k]) / before,
        b = (values[i + 1][k] - values[i][k]) / after
      if (a * b <= 0) continue
      const u = 2 * after + before,
        v = after + 2 * before
      slopes[i][k] = (u + v) / (u / a + v / b)
    }
  }
  return (time, out) => {
    let i = 0
    while (i < n - 2 && time >= times[i + 1]) i++
    if (n === 1) {
      for (let k = 0; k < size; k++) out[k] = values[0][k]
      return out
    }
    const span = times[i + 1] - times[i],
      t = Math.max(0, Math.min(1, (time - times[i]) / span)),
      s = t * t * (3 - 2 * t),
      a = span * t * (1 - t) * (1 - t),
      b = span * t * t * (t - 1)
    for (let k = 0; k < size; k++)
      out[k] = values[i][k] + s * (values[i + 1][k] - values[i][k]) + a * slopes[i][k] + b * slopes[i + 1][k]
    return out
  }
}

/** The keys of a clip with their neighbours around a loop, so that a curve has no seam. */
export function looped<T>(
  times: readonly number[],
  values: readonly T[],
  length: number | null,
  shift: (value: T, turns: number) => T = value => value,
): {times: number[]; values: T[]} {
  if (length === null) return {times: [...times], values: [...values]}
  const all = {times: [] as number[], values: [] as T[]}
  for (const turn of [-1, 0, 1])
    for (const [i, t] of times.entries()) {
      all.times.push(t + turn * length)
      all.values.push(turn ? shift(values[i], turn) : values[i])
    }
  return all
}

/** Unit quaternions through the keys. Rows are x, y, z, w. */
export function turns(times: readonly number[], values: readonly ArrayLike<number>[]): Curve {
  const rows = values.map(v => Float64Array.from(v))
  for (let i = 1; i < rows.length; i++) {
    let dot = 0
    for (let k = 0; k < 4; k++) dot += rows[i][k] * rows[i - 1][k]
    if (dot < 0) for (let k = 0; k < 4; k++) rows[i][k] *= -1
  }
  const at = curve(times, rows)
  return (time, out) => {
    at(time, out)
    const length = Math.hypot(out[0], out[1], out[2], out[3])
    for (let k = 0; k < 4; k++) out[k] /= length
    return out
  }
}
