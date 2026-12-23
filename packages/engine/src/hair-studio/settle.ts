import {stride, N, children} from './curves.ts'
import type {ContactField, DrapeScratch, GroomSource, HairFibers, HairGroom, StyledGuides} from '../types/strands.ts'
const {abs, min, max, sqrt, sin, cos} = Math
const distance = (p: ArrayLike<number>, i: number): number =>
  sqrt((p[i] - p[i - 3]) ** 2 + (p[i + 1] - p[i - 2]) ** 2 + (p[i + 2] - p[i - 1]) ** 2)

// Measure clearance along the chosen side of the body. Spread the required
// depth change over arc length so a lock can turn before hitting a collar.
// Probing the signed field handles the current garment and body together.
function planDrape(
  p: Float32Array,
  start: number,
  at: number,
  field: ContactField,
  margin: number,
  side: number,
  {arc, depth, offset}: DrapeScratch,
): number {
  const hit = (at - start) / 3
  for (let j = 1; j < N; j++) {
    const k = start + 3 * j
    arc[j] = arc[j - 1] + distance(p, k)
    if (j < hit) continue
    let shift = 0
    for (let pass = 0; pass < 19 && shift <= 0.225; pass++) {
      const gap = field.gap(p[k], p[k + 1], p[k + 2] + side * shift)
      if (gap >= margin - 0.0003) break
      shift += max(0.002, min(0.044, margin - gap))
    }
    depth[j] = min(0.225, shift)
  }
  let first = hit
  while (first > 2 && arc[hit] - arc[first - 1] < 0.15 && p[start + 3 * first + 1] < 1.61) first--
  const pin = arc[first - 1]
  offset[first - 1] = 0
  for (let j = first; j < N; j++) {
    let peak = 0
    for (let k = hit; k < N; k++) {
      if (!depth[k]) continue
      // Interpolate toward each obstacle, then release the bend gradually
      // on the far side. Take the envelope so close ridges never add up.
      const t =
        k >= j
          ? 1 - (arc[k] - arc[j]) / max(0.0001, min(arc[k] - pin, 0.18))
          : 1 - ((arc[j] - arc[k]) * 0.24) / max(0.025, depth[k])
      if (t > 0) peak = max(peak, depth[k] * t * (0.4 + 0.6 * t * (3 - 2 * t)))
    }
    offset[j] = peak
  }
  return start + 3 * first
}

// Smooth new creases after transferring the guide displacement. Retain
// the source curvature, then constrain length and clearance every pass.
function softenDrape(
  p: Float32Array,
  start: number,
  first: number,
  field: ContactField,
  margin: number,
  {arc, source}: DrapeScratch,
): void {
  const end = start + stride - 3
  for (let i = first; i <= end; i += 3) arc[(i - start) / 3] = distance(source, i - start)
  for (let pass = 0; pass < 5; pass++) {
    for (let i = first; i < end; i += 3) {
      const j = i - start,
        a = arc[j / 3],
        b = arc[j / 3 + 1]
      if (min(a, b) < 0.00001) continue
      const t = a / (a + b)
      for (let d = 0; d < 3; d++) {
        const x = i + d,
          y = j + d
        const bend = source[y - 3] * (1 - t) + source[y + 3] * t - source[y]
        p[x] += 0.52 * (p[x - 3] * (1 - t) + p[x + 3] * t - p[x] - 0.55 * bend)
      }
    }
    for (let i = first; i <= end; i += 3) {
      const amount = 1 - arc[(i - start) / 3] / (distance(p, i) || 1e-8)
      const share = i > first ? 0.6 : 0
      for (let d = 0; d < 3; d++) {
        const delta = (p[i + d] - p[i - 3 + d]) * amount
        p[i + d] -= (1 - share) * delta
        p[i - 3 + d] += share * delta
      }
      field.project(p, i, margin)
    }
  }
}

// Follow the original lock until it approaches an obstacle. Swing the
// remaining length over one side of the shoulder, beginning the turn a
// few segments early. Never independently eject the buried endpoints.
function route(
  p: Float32Array,
  start: number,
  field: ContactField,
  margin: number,
  drape: DrapeScratch | null,
  lead: number,
): number {
  const end = start + stride
  let at = start + 6
  for (; at < end; at += 3) {
    if (p[at + 1] > 1.53) continue
    if (
      field.gap(p[at], p[at + 1], p[at + 2]) < margin ||
      field.gap((p[at] + p[at - 3]) / 2, (p[at + 1] + p[at - 2]) / 2, (p[at + 2] + p[at - 1]) / 2) < margin
    )
      break
  }
  if (at === end) return -1
  // A long tip can wrap around the opposite shoulder. Let the first
  // contact choose the side so a forward tip cannot flip the nape.
  const side = p[at + 2] > 0 ? 1 : -1
  const first = drape ? planDrape(p, start, at, field, margin, side, drape) : max(start + 6, at - lead)
  let px = p[first - 3],
    py = p[first - 2],
    pz = p[first - 1]
  for (let i = first; i < end; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2]
    const dx = x - px,
      dy = y - py,
      dz = z - pz,
      r = sqrt(dy * dy + dz * dz)
    const prevZ = pz
    px = x
    py = y
    pz = z
    const X = p[i - 3] + dx,
      Y = p[i - 2],
      Z = p[i - 1]
    let angle = Math.atan2(side * dz, -dy)
    if (drape) {
      const j = (i - start) / 3,
        offset = drape.offset
      const correction = offset[j] - offset[j - 1] + 0.3 * (offset[j - 1] - side * (Z - prevZ))
      angle = Math.atan2(side * dz + correction, -dy)
    } else if (i <= at && dy < 0) angle = max(angle, min(1, (i - first + 3) / 15) * 0.76)
    let yy = Y + dy,
      zz = Z + dz
    for (let pass = 0; pass < (drape ? 26 : 38); pass++) {
      yy = Y - r * cos(angle)
      zz = Z + side * r * sin(angle)
      if (
        field.gap(X, yy, zz) >= margin &&
        field.gap((X + p[i - 3]) * 0.5, (Y + yy) * 0.5, (Z + zz) * 0.5) >= margin - 0.001
      )
        break
      if (drape && angle >= Math.PI * 0.53) break
      angle += drape ? 0.08 : 0.09
    }
    p[i] = X
    p[i + 1] = yy
    p[i + 2] = zz
    field.project(p, i, margin)
  }
  return first
}

// The extra guides exist only during the rest fit. Keep the authored IDs
// for painting, editing and the much smaller animation texture.
export function settle(
  styled: StyledGuides,
  fibers: HairFibers,
  field: ContactField,
  follow: {base: GroomSource; groom: HairGroom} | null = null,
  /** How far above the first contact a lock starts to turn, in array places (3 a station). */
  lead = 12,
): {guides: number; fitGuides: number; steps: number; touched: number} {
  const drape = follow
    ? {
        arc: new Float64Array(N),
        depth: new Float64Array(N),
        offset: new Float64Array(N),
        source: new Float32Array(stride),
      }
    : null
  const n = styled.holds.length,
    count = fibers.ids.length
  // Always choose the same temporary guides from the original solve.
  // A density edit only changes which strands are drawn. Evaluate the
  // small contact sample directly if the preview omits some of them.
  const original = follow ? follow.base.links!.length : count
  const extra = min(original, 3 * n),
    total = n + extra
  const probes = count === original ? fibers : children(follow!.base, styled, follow!.groom, extra)
  const source = new Float32Array(total * stride),
    groups = Array.from({length: n}, (_, i) => [i])
  source.set(styled.out)
  for (let i = 0; i < extra; i++) {
    const id = Math.floor((i * probes.ids.length) / extra)
    source.set(probes.out.subarray(id * stride, id * stride + stride), (n + i) * stride)
    groups[probes.ids[id]].push(n + i)
  }
  const p = source.slice(),
    active: {i: number; margin: number; free: boolean; tip: boolean}[] = [],
    len = new Float32Array(p.length / 3)
  for (let id = 0; id < total; id++) {
    const start = id * stride,
      margin = 0.007 + 0.004 * ((id * 0.618034) % 1)
    const first = route(p, start, field, margin, drape, lead)
    if (first < 0) continue
    for (let i = first; i < start + stride; i += 3) {
      const l = (len[i / 3] = distance(source, i))
      if (l > 1e-7) active.push({i, margin, free: i > first, tip: i === start + stride - 3})
    }
  }
  const lifted = p.slice(),
    prev = p.slice()
  // Damped Verlet relaxation. One nearby particle per 5 mm cell supplies
  // short-range pressure without an all-pairs fiber simulation.
  const grid = new Int32Array(1 << 17)
  let steps = 0
  for (; steps < 28 && active.length; steps++) {
    grid.fill(0)
    let movement = 0
    for (const {i, tip} of active) {
      for (let d = 0; d < 3; d++) {
        const k = i + d,
          x = p[k]
        const bend = tip ? 0 : (p[k - 3] + p[k + 3] - 2 * x) * 0.19
        p[k] += 0.57 * (x - prev[k]) + bend + (lifted[k] - x) * 0.028 - (d === 1 ? 0.00042 : 0)
        prev[k] = x
      }
      const slot =
        ((((p[i] * 200) | 0) * 73856093) ^ (((p[i + 1] * 200) | 0) * 19349663) ^ (((p[i + 2] * 200) | 0) * 83492791)) &
        (grid.length - 1)
      const j = grid[slot]
      grid[slot] = i
      if (!j || i - j < stride / 2) continue
      const x = p[i] - p[j],
        y = p[i + 1] - p[j + 1],
        z = p[i + 2] - p[j + 2],
        r = sqrt(x * x + y * y + z * z)
      if (r > 1e-7 && r < 0.004) {
        const a = (0.1 * (0.004 - r)) / r
        p[i] += x * a
        p[i + 1] += y * a
        p[i + 2] += z * a
        p[j] -= x * a
        p[j + 1] -= y * a
        p[j + 2] -= z * a
      }
    }
    for (let pass = 0; pass < 4; pass++)
      for (const {i, free, margin} of active) {
        const a = (1 - len[i / 3] / (distance(p, i) || 1e-8)) * (free ? 0.5 : 1)
        for (let k = i; k < i + 3; k++) {
          const dx = (p[k] - p[k - 3]) * a
          p[k] -= dx
          if (free) p[k - 3] += dx
        }
        if (field.project(p, i, margin)) for (let k = i; k < i + 3; k++) prev[k] += (p[k] - prev[k]) * 0.45
      }
    for (const {i} of active) for (let k = i; k < i + 3; k++) movement = max(movement, abs(p[k] - prev[k]))
    if (steps > 7 && movement < 0.00015) break
  }
  // Preserve each follower's length and parting. Transfer only the small
  // relaxation of its closest fitted neighbor, never its full offset.
  const f = fibers.out
  let touched = 0
  for (let id = 0; id < count; id++) {
    const start = id * stride,
      end = start + stride,
      group = groups[fibers.ids[id]]
    const key = Math.floor((id * original) / count)
    const margin = 0.006 + 0.004 * ((key * 0.618034) % 1)
    if (drape) drape.source.set(f.subarray(start, end))
    const first = route(f, start, field, margin, drape, lead)
    if (first < 0) continue
    touched++
    let best = Infinity,
      offset = 0
    for (const g of group) {
      const off = g * stride - start
      let score = 0
      for (const k of [first, end - 3]) for (let j = k; j < k + 3; j++) score += (f[j] - lifted[j + off]) ** 2
      if (score < best) {
        best = score
        offset = off
      }
    }
    const weight = 0.85 / (1 + best * 700)
    for (let i = first; i < end; i += 3) {
      for (let k = i; k < i + 3; k++) f[k] += (p[k + offset] - lifted[k + offset]) * weight
      field.project(f, i, margin)
    }
    if (drape) softenDrape(f, start, first, field, margin, drape)
  }
  // An edge can cross a collar even with both endpoints clear.
  for (const paths of [p, f]) {
    const mid = new Float32Array(3)
    for (let i = 6; i < paths.length; i += 3) {
      if (i % stride < 6 || paths[i + 1] > 1.53) continue
      for (const t of [0.25, 0.5, 0.75]) {
        for (let d = 0; d < 3; d++) mid[d] = paths[i + d - 3] * (1 - t) + paths[i + d] * t
        if (!field.project(mid, 0, 0.006)) continue
        for (let d = 0; d < 3; d++) {
          const push = mid[d] - paths[i + d - 3] * (1 - t) - paths[i + d] * t
          paths[i + d - 3] += push
          paths[i + d] += push
        }
      }
    }
  }
  styled.out.set(p.subarray(0, styled.out.length))
  return {guides: n, fitGuides: total, steps, touched}
}
