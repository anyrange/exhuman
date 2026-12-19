import {Vector3} from 'three'
import {clamp, smooth} from '../math/mesh.ts'
import type {DigitField, DigitLine, FingerSection} from '../types/B09.ts'
import type {Topology} from '../types/geometry.ts'

// The first web spans skin weighted to both digits. In the resting hand
// frame, pull its palm-side margin toward the wrist and carry the dorsal
// fold toward the thumb. Leave the bone pivots and distal phalanx alone.
export function thumbWeb(
  index: Vector3,
  thumb: Vector3,
  ip: Vector3,
  axis: Vector3,
  across: Vector3,
  pad: Vector3,
  depth: number,
): ((p: Vector3, delta: Vector3) => void) | null {
  if (!depth) return null
  const d = new Vector3().subVectors(thumb, index)
  const finger = ip.clone().sub(thumb)
  const length = -d.dot(axis),
    width = d.dot(across),
    height = d.dot(pad)
  const span = Math.min(length, width, height, finger.length())
  if (!(span > 0)) return null
  finger.divideScalar(finger.lengthSq())
  const amount = clamp(depth * 0.001, -0.1 * span, 0.18 * span)
  const band = (x: number, a: number, b: number, c: number, e: number) => smooth(a, b, x) * smooth(e, c, x)
  return (p: Vector3, delta: Vector3) => {
    d.subVectors(p, index)
    const t = 1 + d.dot(axis) / length
    if (t <= -0.65 || t >= 1.2) return
    const s = d.dot(across) / width
    if (s <= -0.1 || s >= 1.15) return
    const h = d.dot(pad) / height
    const shift = amount * smooth(0.65, 0.3, d.subVectors(p, thumb).dot(finger))
    if (!shift) return
    const margin = band(t, -0.6, 0, 0.4, 1) * band(s, -0.1, 0.35, 0.5, 1.1) * band(h, -0.2, 0.9, 1.1, 1.8)
    const fold = band(t, -0.65, -0.08, 0.25, 1.2) * band(s, 0, 0.45, 0.72, 1.15) * band(h, -0.45, 0.1, 0.42, 1)
    delta.addScaledVector(axis, -shift * margin)
    delta.addScaledVector(across, shift * (0.45 * margin + 0.5 * fold))
  }
}

// Redistribute the existing chain length. For a finger, moving the PIP
// distally lengthens the proximal phalanx and shortens the middle one.
// A thumb has only the MCP–IP and IP–tip spans. Carry the helper joints,
// skin and nail bed with the same field, before articulation.
export function fingerProportions(
  lines: DigitLine[],
  reach: number,
  lengthChange: number,
  first: number,
  last = 0,
): DigitField | null {
  if (!(first || last)) return null
  const shifts = lines.length === 2 ? [first, -first] : [first, last - first, -last]
  // Opposed requests can otherwise consume much of a short middle bone.
  // Scale them together, preserving the sum and their relative weights.
  let factor = 0.001
  const spans = lines.map((line, i) => (i === lines.length - 1 ? reach : line.length))
  for (const [i, amount] of shifts.entries()) {
    if (!amount) continue
    const room = spans[i] * (1 + lengthChange) * (amount < 0 ? 0.3 : 0.45)
    factor = Math.min(factor, room / Math.abs(amount))
  }
  if (!(factor > 0)) return null
  const v = new Vector3()
  return (point: Vector3, delta: Vector3, weight: number) => {
    for (let i = 0; i < lines.length; i++) {
      if (!shifts[i]) continue
      const {origin, v: axis} = lines[i]
      const t = v.subVectors(point, origin).dot(axis) / spans[i]
      // Keep a short rigid region at each hinge, blending into the shaft.
      const u = smooth(i ? 0.07 : 0.17, i === lines.length - 1 ? 1 : 0.93, t)
      delta.addScaledVector(axis, weight * factor * shifts[i] * u)
    }
  }
}

// Width belongs to the skin, not the skeleton. Measure the shaft and
// hinge centers on the fitted mesh: a bone is often off-center by a mm.
// Project along one continuous coordinate through the resting bend so
// the two sides of a crease never switch abruptly between bone frames.
export function fingerSections(
  positions: ArrayLike<number>,
  piece: number[],
  adjacency: Topology,
  lines: DigitLine[],
  lateral: Vector3,
  reach: number,
  shaft: number,
  joint: number,
  distal = 0,
  bias = 0,
  definition = 0,
): DigitField | null {
  const relief = lines.length === 3 ? 0.18 * clamp(definition * 0.01, 0, 1) : 0
  if (!(shaft || joint || distal || bias || relief) || !piece.length) return null
  const base = lines[0].origin,
    last = lines.at(-1)!,
    thumb = lines.length === 2
  const axis = last.origin
    .clone()
    .sub(base)
    .addScaledVector(last.v, 0.3 * reach)
    .normalize()
  const side = lateral.clone().addScaledVector(axis, -axis.dot(lateral)).normalize()
  const dorsal = (relief && axis.clone().cross(side)) as Vector3 | 0
  const a = new Vector3(),
    b = new Vector3()
  const pip = a.subVectors(lines[1].origin, base).dot(axis)
  const dip = a.subVectors(last.origin, base).dot(axis)
  const end = dip + 0.3 * reach * last.v.dot(axis)
  if (!(pip > 0.001 && (thumb || dip > pip + 0.001) && end > dip + 0.001)) return null
  const sections: FingerSection[] = []
  function add(z: number, width: number, skew = 0) {
    sections.push({z, width, skew, lo: Infinity, hi: -Infinity, bottom: Infinity, top: -Infinity} as FingerSection)
  }
  add(pip * (thumb ? 0.5 : 0.62), shaft)
  add(pip, joint, bias)
  if (!thumb) {
    add(pip + 0.55 * (dip - pip), shaft)
    add(dip, distal, bias)
  }
  // Edge intersections are insensitive to unequal vertex ring spacing.
  const {neighbors, offsets} = adjacency
  for (const k of piece) {
    const z = a.fromArray(positions, k).sub(base).dot(axis)
    if (z > dip) continue
    for (let j = offsets[k / 3]; j < offsets[k / 3 + 1]; j++) {
      const w = b
        .fromArray(positions, 3 * neighbors[j])
        .sub(base)
        .dot(axis)
      if (w <= z || w < sections[0].z) continue
      for (const s of sections) {
        if (z > s.z || w < s.z) continue
        const t = (s.z - z) / (w - z),
          x = (1 - t) * a.dot(side) + t * b.dot(side)
        s.lo = Math.min(s.lo, x)
        s.hi = Math.max(s.hi, x)
        if (dorsal) {
          const y = (1 - t) * a.dot(dorsal) + t * b.dot(dorsal)
          s.bottom = Math.min(s.bottom, y)
          s.top = Math.max(s.top, y)
        }
      }
    }
  }
  for (const s of sections) {
    if (!(s.hi > s.lo)) return null
    s.center = (s.hi + s.lo) * 0.5
    s.radius = (s.hi - s.lo) * 0.5
    if (dorsal) {
      s.mid = (s.top + s.bottom) * 0.5
      s.height = (s.top - s.bottom) * 0.5
    }
  }
  // Leave the palm, web roots and distal nail surface untouched.
  const start = pip * (thumb ? 0.12 : 0.25)
  sections.unshift({...sections[0], z: start, width: 0, skew: 0})
  sections.push({...sections.at(-1)!, z: end, width: 0, skew: 0})
  return (point: Vector3, delta: Vector3, weight: number) => {
    const z = a.subVectors(point, base).dot(axis)
    if (z <= start || z >= end) return
    let i = 1
    while (z > sections[i].z) i++
    const lo = sections[i - 1],
      hi = sections[i]
    const t = smooth(lo.z, hi.z, z)
    const x = a.dot(side) - (lo.center + t * (hi.center - lo.center))
    const width = lo.width + t * (hi.width - lo.width)
    const skew = lo.skew + t * (hi.skew - lo.skew)
    const radius = lo.radius + t * (hi.radius - lo.radius)
    const u = clamp(x / radius, -1, 1)
    const scale = width + skew * u
    delta.addScaledVector(side, 0.01 * weight * x * scale)
    if (!dorsal || z >= dip) return
    // Narrow the diagonal surfaces around the PIP while keeping the
    // dorsal crown. Carry the side bulge just past the bend so the
    // middle phalanx tapers smoothly from the joint to its shaft.
    const height = lo.height + t * (hi.height - lo.height)
    if (!(height > 0)) return
    const y = a.dot(dorsal) - (lo.mid + t * (hi.mid - lo.mid))
    const v = clamp(y / height, -1, 1)
    const q = (z - pip) / (dip - pip)
    const f = weight * relief * smooth(0.25 * pip, 0.75 * pip, z) * smooth(0.9, 0.18, q)
    const shoulder = 0.32 * Math.exp(-(((q - 0.25) / 0.25) ** 2))
    delta.addScaledVector(side, f * x * (shoulder - v * v))
    delta.addScaledVector(dorsal, -f * y * u * u)
  }
}
