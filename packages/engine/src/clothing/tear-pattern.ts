import {tearMasksLow, stockingDetail} from './stocking-pack.ts'
import {smooth} from '../math/mesh.ts'
import type {DamagePattern, PatternedTearFields, TearRunFrame, TearSample, TearSampleMark} from '../types/damage.ts'

// The hit lands in a clear part of the opening, even for the designs
// which leave a bridge of yarn across the centre. UVs use bottom-left origin.
const anchors: readonly [number, number][] = [
  [0.502, 0.549],
  [0.478, 0.609],
  [0.506, 0.449],
  [0.457, 0.567],
  [0.443, 0.513],
  [0.506, 0.44],
  [0.521, 0.602],
]
let pixels: Uint8Array | null | undefined
export function setTearPixels(data: Uint8Array | null): void {
  pixels = data
}

export function mergedCut(first: number, second: number): number {
  const blend = Math.max(0, 0.24 - (first - second))
  return Math.min(1, first + ((blend * blend) / 0.96) * Math.min(1, second * 8))
}

// The draw pass consumes this very same rest-space frame. A signed depth
// window stops a stamp on the shin from reappearing on the back of the leg.
export function preparePattern<T extends TearRunFrame>(run: T, pattern: DamagePattern): T & PatternedTearFields {
  if (!stockingDetail) throw Error('This tear pattern needs the Stocking detail package. See Settings → Packages.')
  const {hole, stretch} = pattern
  run.pattern = pattern
  const [u, v] = anchors[hole]
  const sign = hole >= 5 ? 1 : -1
  run.uAxis = run.cross.clone().multiplyScalar(sign / run.width)
  run.vAxis = run.tangent.clone().multiplyScalar(1 / run.length)
  run.u = u - ((pattern.dx ?? 0) * sign) / run.width
  run.v = v - (pattern.dy ?? 0) / run.length
  run.depth =
    run.region === 'toe'
      ? 0.014
      : run.region === 'heel'
        ? 0.022
        : 0.022 + 0.021 * smooth(0.13, 0.35, run.center.y) + 0.018 * smooth(0.53, 0.78, run.center.y)
  run.runScale = stretch * (hole >= 5 ? 1 / 0.78 : 1)
  return run as T & PatternedTearFields
}

function sample(layer: number, u: number, v: number, channel: number, data: Uint8Array, size: number): number {
  if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0
  const x = Math.max(0, Math.min(size - 1.001, u * size - 0.5)),
    y = Math.max(0, Math.min(size - 1.001, v * size - 0.5))
  const i = x | 0,
    j = y | 0,
    dx = x - i,
    dy = y - j
  const a = ((layer * size + j) * size + i) * 4 + channel,
    b = a + size * 4
  return ((1 - dy) * (data[a] * (1 - dx) + data[a + 4] * dx) + dy * (data[b] * (1 - dx) + data[b + 4] * dx)) / 255
}

// Contact, fit workers and placement always use the same fixed resolution.
// Pixels for the portable normal and colour maps can use the full atlas.
export function sampleTear(
  out: TearSample,
  mark: TearSampleMark,
  x: number,
  y: number,
  z: number,
  coarse = false,
): boolean {
  const {center, normal: n, uAxis: a, vAxis: b, pattern: p} = mark
  if (x < 0 !== center.x < 0) return false
  x -= center.x
  y -= center.y
  z -= center.z
  const depth = Math.abs(x * n.x + y * n.y + z * n.z)
  if (depth >= mark.depth) return false
  const du = x * a.x + y * a.y + z * a.z,
    dv = x * b.x + y * b.y + z * b.z
  const u = mark.u + du,
    v = mark.v + dv
  const partial = mark.kind === 'run'
  const ru = partial ? 0.5 + (du * mark.width) / (mark.length * 0.45) : u
  const rv = partial ? 0.67 + dv : 0.5 + (v - 0.5) / mark.runScale
  const inside = !partial && u > 0 && u < 1 && v > 0 && v < 1
  if (!inside && (ru <= 0 || ru >= 1 || rv <= 0 || rv >= 1)) return false
  const full = !coarse && pixels,
    data = full || tearMasksLow,
    size = full ? 1024 : 128
  const fade = 1 - smooth(0.7, 1, depth / mark.depth)
  const cut = inside ? sample(p.hole, u, v, 0, data, size) * fade : 0
  const rim = 0.25 * smooth(0.45, 0.85, cut) * (1 - smooth(0.85, 0.94, cut))
  const edge = inside && cut < 0.94 ? sample(p.hole, u, v, 3, data, size) * fade : 0
  const amount = (partial ? 0.25 + 0.5 * mark.progress : 1) * fade
  let trail = sample(p.run, ru, rv, 1, data, size)
  if (full && trail > 0 && p.stretch > 1) {
    const detail = sample(7, ru, 1 - Math.abs(v - 2 * Math.floor(v * 0.5) - 1), 0, data, size)
    trail *= 1 - 0.8 * detail * Math.min(1, 0.25 + smooth(1, 2, p.stretch))
  }
  const thread = Math.min(1, 1.64 * sample(p.run, ru, rv, 2, data, size) * amount)
  out.cut = cut
  out.run = amount * Math.min(0.72, trail) * (1 - cut)
  out.edge = 1 - (1 - edge) * (1 - thread)
  out.rim = rim
  return true
}
