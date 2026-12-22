import {Vector3, CatmullRomCurve3} from 'three'
import type {MeshStandardMaterial} from 'three'
import type {DefinedMaterial} from '../../types/studio.ts'
import type {GarmentFit} from '../../types/state.ts'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import type {ShaderCompile} from '../../types/night-tops.ts'
import type {NecklaceChain, NecklaceFit, PendantAnchor, PendantCharm} from '../../types/night-dresses.ts'
import {installMetal} from '../metal.ts'
import {neckline, tau} from './choker-fit.ts'
import {wire} from './hipChain-hardware.ts'

const {sin, cos, PI} = Math
const mm = 0.001
const clamp01 = (t: number) => Math.max(0, Math.min(1, t))
const bell = (d: number, width: number) => Math.exp(-((d / width) ** 2))
const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0)
export const clearance = 0.0004
export function silver(name: string, fit?: GarmentFit, color = '#dcd4c8') {
  return {
    name,
    fabric: 'woven',
    color,
    fit,
    material: {metalness: 0.98, roughness: 0.19, weaveContrast: 0, weaveNormalStrength: 0},
  }
}

export function finish(material: MeshStandardMaterial & DefinedMaterial): void {
  const base = material.onBeforeCompile as ShaderCompile
  material.defines.CLOTH_LINKS = 1
  material.customProgramCacheKey = () => 'humanoit-neck-metal'
  material.onBeforeCompile = shader => {
    // Apply cavity attenuation and diagnostics to the reflected light too.
    installMetal(shader)
    base(shader)
  }
}

// Run each strand from its lowest point up the chest, over the collarbones
// and round the nape. The drop follows the wearer's torso, while offset lets
// the wearer put the same chain over a crew neck or on bare skin.
export function necklace(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): NecklaceChain {
  const {neck, ring, tree} = neckline(body, frame)
  const {length, offset} = item.regions.whole.fit as NecklaceFit
  const unit = (neck.y - b.waist) / 329
  // The lock necklace spans the loose printed tee at offset 40. Finer
  // chains follow the body and bridge the smaller seam of the fitted tee.
  const thick = item.type === 'lockChain' ? offset / 40 : 0
  function support(x: number, y: number) {
    const skin = 0.35 - tree.sweep(x, y, 0.35, 0, 0, -0.4, 0) * 0.4
    const across = (x - neck.x) / unit,
      h = (neck.y - y) / unit
    if (thick) {
      const jersey = neck.z + unit * (102 + 0.892 * (h - 42) - 0.25 * Math.max(0, h - 77) - 0.0046 * across * across)
      return skin + thick * Math.max(0, jersey - skin)
    }
    return skin + offset * mm * clamp01((h - 26) / 24) * (0.8 + 0.2 * clamp01((h - 84) / 25))
  }

  // Drop and pendant length are measured in millimetres. Tilt the charm
  // along the local chest profile so its lower edge rests on the fabric.
  function chain(
    key: string,
    drop: number,
    count: number,
    radius: number,
    roundness = 1,
    pendantLength = 0,
  ): PendantAnchor {
    const d = drop * unit * (1 + (length - 100) * 0.004)
    const front = neck.y - d
    const gap = clearance + radius * 3.65 * mm
    const hang = pendantLength * mm
    const slope = hang
      ? Math.max(0.12, Math.min(1, (support(neck.x, front - hang) - support(neck.x, front)) / hang))
      : 0
    const rest = hang ? Math.max(gap, 0.00235) : gap
    const mid = support(neck.x, front) + rest * Math.hypot(1, slope)
    const sides: Vector3[][] = []
    for (const sign of [1, -1]) {
      const path: Vector3[] = []
      const level = 0.0076 - Math.max(0, drop - 36) * 0.00016 - (key === 'middle' ? 0.00045 : 0)
      const side = ring((sign * PI) / 2, level, gap + 0.0007 + 0.003 * thick)
      const span = Math.abs(side.x - neck.x)
      for (let j = 0; j <= 9; j++) {
        const f = j / 10,
          x = neck.x + sign * span * f,
          y = front + Math.pow(f, roundness) * (d - 0.013)
        const z = Math.max(support(x, y) + gap, mid - (mid - neck.z) * (0.41 * f + 0.33 * f * f))
        path.push(new Vector3(x, y, z))
      }
      path.push(new Vector3(side.x, neck.y - 0.008, side.z + 0.024 + 0.014 * thick), side)
      for (let j = 1; j <= 12; j++) path.push(ring(sign * PI * (0.5 + j / 24), level + (0.0052 * j) / 12, gap + 0.001))
      // Relax the two changes in direction, keeping the pendant still.
      for (let k = 0; k < 8; k++) {
        const old = path.slice()
        for (let i = 1; i < path.length - 1; i++) {
          const p = old[i - 1]
            .clone()
            .lerp(old[i + 1], 0.5)
            .lerp(old[i], 0.52)
          if (tree.closest(p.x, p.y, p.z, 0.022, null)) {
            const lift = gap - tree.dx * tree.nx - tree.dy * tree.ny - tree.dz * tree.nz
            if (lift > 0) p.addScaledVector(new Vector3(tree.nx, tree.ny, tree.nz), lift)
          }
          path[i] = p
        }
      }
      // Leave clearance for the outside face of the angled crew-neck seam.
      for (const p of path) {
        const h = (neck.y - p.y) / unit
        const seam = thick ? 31 : 52
        if (p.z <= neck.z) continue
        const center = bell(p.x - neck.x, 15 * unit)
        p.z += (1 - 0.84 * center) * (thick ? 0.0068 : 0.0062) * Math.min(1, offset / 6) * bell(h - seam, 15)
        p.y += 0.007 * thick * bell(h - 19, 10)
        p.z -= 0.00135 * thick * center * bell(h - 50, 12)
      }
      sides.push(path)
    }
    const curve = new CatmullRomCurve3([...sides[0], ...sides[1].slice(1, -1).reverse()], true)
    curve.arcLengthDivisions = count * 4
    // Let alternating link planes roll slightly with the turn of the chain.
    // The oval ends face their neighbours and catch less light than the flanks.
    const points = curve.getSpacedPoints(count)
    if (hang) {
      // The bail rests in a single rounded link, softening the point of the V.
      points[0].lerp(points[1].clone().lerp(points[count - 1], 0.5), 0.72)
      points[count].copy(points[0])
    }
    for (let i = 0; i < count; i++) {
      const p = points[i]
      const next = points[i + 1],
        previous = points[(i + count - 1) % count]
      const axis = next.clone().sub(previous).normalize()
      const up = Y.clone().addScaledVector(axis, -axis.y).normalize()
      const phase = (tau * i) / count
      const turn = 0.32 * sin(4 * phase) + 0.045 * sin(12 * phase)
      const bail = hang ? (PI / 2 - 0.62) * Math.exp(-0.06 * Math.min(i, count - i) ** 2) : 0
      up.applyAxisAngle(axis, (i % 2 ? 0.62 : 0.62 - PI / 2) + turn + bail)
      const pitch = 0.5 * (p.distanceTo(next) + p.distanceTo(previous))
      const wireRadius = radius * mm
      const half = pitch * 0.5 + wireRadius * 1.2 + 0.00005
      // End caps follow the turn in the strand, leaving the wire room
      // to pass through the next opening at the nape and the bail.
      const bend = next
        .clone()
        .lerp(previous, 0.5)
        .sub(p)
        .multiplyScalar(half / pitch)
      oval(b, key, p, axis, up, half, Math.max(pitch * 0.387, wireRadius * 2.68), wireRadius, 12, 6, bend)
    }
    return {p: points[0], down: new Vector3(0, -1, slope).normalize(), normal: new Vector3(0, slope, 1).normalize()}
  }
  return chain
}

function oval(
  b: NightBuilder,
  key: string,
  center: Vector3,
  axis: Vector3,
  side: Vector3,
  a: number,
  c: number,
  tube: number,
  n = 20,
  m = 8,
  bend?: Vector3,
): void {
  const line = Array.from({length: n}, (_, i) => {
    const angle = (tau * i) / n
    const p = center
      .clone()
      .addScaledVector(axis, a * cos(angle))
      .addScaledVector(side, c * sin(angle))
    return bend ? p.addScaledVector(bend, cos(angle) ** 2) : p
  })
  wire(b, key, line, new Vector3().crossVectors(axis, side), tube, m, true, (i, angle) => {
    const inside = Math.max(0, -sin(angle))
    const contact = cos((tau * i) / n) ** 6
    return 0.11 + 0.58 * inside + 0.3 * contact
  })
}

// The bail, trim and pendant share the same slanted plane as the upper chest.
export function charm(b: NightBuilder, {p, down, normal}: PendantAnchor, key = 'charm'): PendantCharm {
  const at = (x: number, y: number, z = 0) =>
    p
      .clone()
      .addScaledVector(X, x * mm)
      .addScaledVector(down, y * mm)
      .addScaledVector(normal, z * mm)
  const loop = (y: number, r: number, w: number, edge = false, h = r) =>
    oval(b, key, at(0, y), down, edge ? normal : X, h * mm, r * mm, w * mm)
  function bar(x: number, y: number, w: number, h: number, t: number, depth = 0, region = key): void {
    // A narrow flat land before the bevel keeps the long faces planar.
    const corners = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ]
    const inset = Math.min(w, h, t) * 0.15
    const profile = [
      [inset * 1.3, 1],
      [inset, 1],
      [0, 0.66],
      [0, -0.66],
      [inset, -1],
      [inset * 1.3, -1],
    ]
    const first = b.regions.length
    for (const [j, [r, z]] of profile.entries()) {
      for (const [dx, dy] of corners) {
        const u = dx * (w * 0.5 - r),
          v = dy * (h * 0.5 - r)
        b.vertex(region, at(x + u, y + v, depth + z * t * 0.5), u * mm, v * mm)
      }
      if (j)
        for (let i = 0; i < 4; i++) {
          const a = first + j * 4 + i,
            c = first + j * 4 + ((i + 1) % 4)
          b.quad(a - 4, a, c, c - 4)
        }
    }
    b.quad(first, first + 1, first + 2, first + 3)
    const last = b.regions.length - 1
    b.quad(last, last - 1, last - 2, last - 3)
  }
  function stone(y: number, w: number, h: number, x = 0, z = 0, region = key, taper = 0): void {
    const n = 14,
      rows = 10
    const bottom = b.vertex(region, at(x, y + h, z)),
      tip = b.vertex(region, at(x, y - h, z))
    for (let j = 1; j < rows; j++) {
      const v = (PI * j) / rows,
        first = b.regions.length
      const width = w * sin(v) * (1 + taper * cos(v))
      for (let i = 0; i < n; i++) {
        const u = (i * tau) / n
        b.vertex(region, at(x + width * cos(u), y + h * cos(v), z + width * sin(u)), u * w * mm, v * h * mm)
        const a = first + i,
          c = first + ((i + 1) % n)
        if (j === 1) b.tri(bottom, a, c)
        else b.quad(a - n, a, c, c - n)
        if (j === rows - 1) b.tri(a, tip, c)
      }
    }
  }
  return {at, bar, loop, stone}
}
