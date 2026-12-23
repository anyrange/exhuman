// Beard and mustache strands. exhuman generates them on the neutral head template: every hair keeps
// its follicle on a skin triangle, so identity, expressions and poses carry it. The styles and their
// values are in the contracts (commands/beard.ts); the zones are those of the stubble under it.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  type Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three'
import {beardOf, type BeardStyle, type BeardZone} from '@exhuman/contracts'
import {fineRibbons} from './brows.ts'
import {lipBounds} from './pigment.ts'
import {facialZones, soulPatch} from './stubble.ts'
import {bell, lerp, random, sat, smooth} from './surface.ts'

type Surface = {anchor: Float32Array; triangles: ArrayLike<number>}
type Rgb = {r: number; g: number; b: number}
type Beard = NonNullable<ReturnType<typeof beardOf>>
/** The look keys the beard reads; hairColor arrives as a linear Color. */
export interface BeardOptions {
  hairColor?: Rgb
  [key: string]: unknown
}

/** Vertices of the head in the welded template; the body follows them. */
const HEAD = 24049
export const beardRows = 7
const segments = beardRows - 1
/** Follicles per square millimetre at full density. */
const follicleDensity = 1.5

/** Smooth value noise, −1..1. */
function noise(x: number, y: number): number {
  const i = Math.floor(x),
    j = Math.floor(y)
  const at = (u: number, v: number): number => {
    let h = Math.imul(u, 73856093) ^ Math.imul(v, 19349663)
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
    return (h ^ (h >>> 15)) / 2147483648
  }
  const t = smooth(0, 1, x - i)
  return lerp(lerp(at(i, j), at(i + 1, j), t), lerp(at(i, j + 1), at(i + 1, j + 1), t), smooth(0, 1, y - j))
}

/** The strip in front of the ear that joins a beard to the scalp hair; the stubble stops below it. */
const sideburns = (x: number, y: number, z: number): number =>
  x > 79 ? 0 : smooth(56, 62, x) * smooth(54, 45, z) * smooth(26, 31, z) * smooth(8, 0, y) * smooth(-70, -48, y)

/** The stubble's zones, carried on over the side of the face to the ear and the angle of the jaw. */
function sideZones(anchor: ArrayLike<number>, x: number, y: number, z: number): number[] | undefined {
  if (x > 79) return
  const zones = facialZones(anchor, Math.min(x, 70), y, x > 58 ? Math.max(z, 35) : z)
  if (!zones || x <= 58) return zones
  // The lobe ends at y -48; below it the beard reaches further back.
  const back = smooth(lerp(16, 26, smooth(-54, -46, y)), 32, z)
  return zones.map(weight => weight * back)
}

type Place = Record<BeardZone, number>
/** Zone weights of a style at one place (template millimetres, x from the midline). */
export function beardPlace(
  anchor: ArrayLike<number>,
  style: BeardStyle,
  x: number,
  y: number,
  z: number,
): Place | undefined {
  const zones = sideZones(anchor, x, y, z),
    sideburn = sideburns(x, y, z)
  if (!zones && !sideburn) return
  let [mustache, chin, jaw, cheeks, neck] = (zones ?? [0, 0, 0, 0, 0]) as [number, number, number, number, number]
  const patch = soulPatch(anchor, x, y, z)
  // A mustache is dense down to its edge.
  mustache = smooth(0.12, 0.6, mustache)
  const soul = patch
  chin *= 1 - patch
  const border = y + 66 + 0.37 * z
  if (style === 'short' || style === 'full' || style === 'long' || style === 'muttonchops' || style === 'chinstrap')
    cheeks = Math.max(cheeks, sideburn)
  // The hair past the corners of the mouth, which joins the mustache to the chin.
  const corner = smooth(20, 25, x) * smooth(36, 31, x) * smooth(-104, -90, y) * smooth(-50, -57, y) * smooth(84, 94, z)
  switch (style) {
    case 'short':
    case 'full':
    case 'long': {
      const [, lip] = x < 31 ? lipBounds(anchor, x) : [0, 0]
      // Beside the soul patch the skin under the lip stays bare, but only a narrow strip of it.
      const under = x < 31 ? smooth(2, 9, lip - y) * smooth(60, 85, z) : 0
      chin = Math.max(chin, corner, 0.85 * under * (1 - patch) * smooth(-8, 6, border))
      break
    }
    case 'goatee':
      // Close the ring around the mouth.
      chin = Math.max(smooth(0.1, 0.5, chin) * smooth(36, 30, x), corner)
      break
    case 'vandyke':
      chin = smooth(0.1, 0.5, chin) * smooth(25, 17, x)
      break
    case 'chinstrap': {
      const band = smooth(-9, -4, border) * smooth(17, 10, border)
      const front = smooth(-84, -92, y)
      chin *= Math.max(band, front)
      // It runs up in front of the ear as a sideburn.
      const back = smooth(50, 57, x) * smooth(50, 43, z)
      jaw = Math.max(jaw * Math.max(band, back), cheeks * back)
      break
    }
    case 'muttonchops':
      jaw = smooth(0.1, 0.6, jaw) * smooth(27, 36, x)
      cheeks *= smooth(27, 36, x)
      neck *= smooth(20, 30, x)
      break
    default:
  }
  return {mustache, soul, chin, jaw, cheeks, neck}
}

interface Candidate {
  /** Corners of the skin triangle, times 3. */
  ids: [number, number, number]
  v: number
  w: number
  position: Vector3
  rank: number
  seed: number
}

/** Follicle sites over the whole beard area, spread by surface area and the same for every style. */
export function plantBeard({anchor, triangles}: Surface): Candidate[] {
  const rand = random(90217)
  const sites: Candidate[] = []
  const a = new Vector3(),
    e = new Vector3(),
    f = new Vector3(),
    n = new Vector3()
  const end = Math.min(anchor.length, HEAD * 3)
  for (let t = 0; t < triangles.length; t += 3) {
    const i = 3 * triangles[t],
      j = 3 * triangles[t + 1],
      k = 3 * triangles[t + 2]
    if (i >= end || j >= end || k >= end) continue
    a.fromArray(anchor, i)
    if (a.y > 1.615 || a.y < 1.41 || a.z < 0) continue
    e.fromArray(anchor, j).sub(a)
    f.fromArray(anchor, k).sub(a)
    const area = n.crossVectors(e, f).length() * 0.5
    if (!(area > 1e-12)) continue
    const count = Math.floor(area * 1e6 * follicleDensity + rand())
    for (let s = 0; s < count; s++) {
      let v = rand(),
        w = rand()
      if (v + w > 1) {
        v = 1 - v
        w = 1 - w
      }
      const position = new Vector3().copy(a).addScaledVector(e, v).addScaledVector(f, w)
      const rank = rand(),
        seed = Math.floor(rand() * 4294967296)
      const x = Math.abs(position.x) * 1000,
        y = position.y * 1000 - 1600,
        z = position.z * 1000
      if (!sideZones(anchor, x, y, z) && !sideburns(x, y, z)) continue
      sites.push({ids: [i, j, k], v, w, position, rank, seed})
    }
  }
  return sites
}

/** The nearest skin vertex of the lower face, for keeping the hairs outside the skin. */
function skinIndex({anchor, triangles}: Surface) {
  const cell = 0.008,
    cells = new Map<number, number[]>()
  const key = (x: number, y: number, z: number) =>
    Math.floor(x / cell) + 512 + 1024 * (Math.floor(y / cell) + 512) + 1048576 * (Math.floor(z / cell) + 512)
  const normals = vertexNormals(anchor, triangles)
  for (let i = 0; i < normals.length; i += 3) {
    const y = anchor[i + 1]
    if (y < 1.38 || y > 1.64 || !(normals[i] || normals[i + 1] || normals[i + 2])) continue
    const id = key(anchor[i], y, anchor[i + 2])
    const bucket = cells.get(id)
    if (bucket) bucket.push(i)
    else cells.set(id, [i])
  }
  return {
    normals,
    /** The closest vertex (times 3) within about 8 mm that faces the point, or −1. */
    nearest(p: Vector3, facing: Vector3): number {
      let best = Infinity,
        found = -1
      for (let dx = -cell; dx <= cell; dx += cell)
        for (let dy = -cell; dy <= cell; dy += cell)
          for (let dz = -cell; dz <= cell; dz += cell)
            for (const i of cells.get(key(p.x + dx, p.y + dy, p.z + dz)) ?? []) {
              // Folded skin inside the mouth and the nose looks the other way.
              if (normals[i] * facing.x + normals[i + 1] * facing.y + normals[i + 2] * facing.z < -0.1) continue
              const d = (anchor[i] - p.x) ** 2 + (anchor[i + 1] - p.y) ** 2 + (anchor[i + 2] - p.z) ** 2
              if (d < best) {
                best = d
                found = i
              }
            }
      return found
    },
  }
}

function vertexNormals(positions: ArrayLike<number>, triangles: ArrayLike<number>, out?: Float32Array): Float32Array {
  const end = Math.min(positions.length, HEAD * 3)
  const normals = out ?? new Float32Array(end)
  normals.fill(0)
  for (let t = 0; t < triangles.length; t += 3) {
    const i = 3 * triangles[t],
      j = 3 * triangles[t + 1],
      k = 3 * triangles[t + 2]
    if (i >= end || j >= end || k >= end) continue
    const ax = positions[j] - positions[i],
      ay = positions[j + 1] - positions[i + 1],
      az = positions[j + 2] - positions[i + 2]
    const bx = positions[k] - positions[i],
      by = positions[k + 1] - positions[i + 1],
      bz = positions[k + 2] - positions[i + 2]
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx
    for (const c of [i, j, k]) {
      normals[c] += x
      normals[c + 1] += y
      normals[c + 2] += z
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2])
    if (!l) continue
    normals[i] /= l
    normals[i + 1] /= l
    normals[i + 2] /= l
  }
  return normals
}

/** An orthonormal frame on a triangle, the same way for the template and the posed face. */
function triangleFrame(
  skin: ArrayLike<number>,
  [i, j, k]: readonly [number, number, number],
  a: Vector3,
  e: Vector3,
  f: Vector3,
  n: Vector3,
  side: Vector3,
): void {
  a.fromArray(skin, i)
  e.fromArray(skin, j).sub(a)
  f.fromArray(skin, k).sub(a)
  n.crossVectors(e, f).normalize()
  side.crossVectors(n, e).normalize()
}

export interface Strand {
  ids: [number, number, number]
  v: number
  w: number
  /** Offsets of every row from the follicle in the triangle's frame (along e, across, outward), metres. */
  path: Float32Array
  /** Per row, the skin vertex (times 3) under it, or −1, and the least height over it, metres. */
  under: Int32Array
  clear: Float32Array
  /** The half width at the root, metres, and the turn of the ribbon around the hair. */
  radius: number
  roll: number
  seed: number
  /** 0 next to the skin, 1 at the outside of the beard. */
  layer: number
  /** Short hairs catch more light; this keeps them the colour of the longer ones. */
  depth: number
}

/** Where a hair wants to go, in template axes: `sweep` is away from the midline. */
function comb(style: BeardStyle, zone: BeardZone, p: Vector3, reach: number, target: Vector3): Vector3 {
  const side = p.x < 0 ? -1 : 1,
    x = Math.abs(p.x) * 1000,
    y = p.y * 1000 - 1600
  if (zone === 'mustache') {
    if (style === 'handlebar') {
      // Combed flat to the sides, then the points turn up past the corners of the mouth.
      const turn = smooth(24, 36, x)
      return target.set(side * (1.25 - 0.35 * turn), lerp(-0.42, 1.15, turn), -0.35 * (1 - turn)).normalize()
    }
    return target.set(side * (0.12 + 1.05 * smooth(0, 17, x)), -1, 0).normalize()
  }
  const cheek = smooth(18, 43, x),
    jaw = smooth(-56, -99, y),
    hang = smooth(8, 30, reach)
  let sweep = 0.17 * (1 - cheek) * (1 - hang) - cheek * (0.12 + 0.3 * jaw)
  // Long hair gathers toward the middle; a pointed beard more so.
  sweep -= hang * (style === 'vandyke' ? 1.1 : 0.42) * smooth(2, 32, x)
  if (style === 'muttonchops') sweep = -0.45 * (1 - 0.5 * jaw)
  return target.set(side * sweep, -1, 0.1 + 0.16 * hang).normalize()
}

const zoneReach: Record<Exclude<BeardZone, 'mustache'>, number> = {
  soul: 0.75,
  chin: 1,
  jaw: 0.72,
  cheeks: 0.5,
  neck: 0.6,
}

/** The hairs of a beard on the neutral template. */
export function growBeard(
  surface: Surface,
  sites: readonly Candidate[],
  skin: ReturnType<typeof skinIndex>,
  beard: Beard,
  fade = 0,
): Strand[] {
  const {anchor} = surface
  const zones = Object.keys(beard.zones) as BeardZone[]
  const grown: {strand: Strand; points: Vector3[]; normal: Vector3; shell: number}[] = []
  const a = new Vector3(),
    e = new Vector3(),
    f = new Vector3(),
    n = new Vector3(),
    across = new Vector3(),
    target = new Vector3(),
    direction = new Vector3(),
    bend = new Vector3(),
    normal = new Vector3()
  const density = beard.density * 0.01,
    curl = beard.curl * 0.01,
    edge = beard.edge * 0.01,
    coarse = 2 ** ((beard.thickness - 50) / 40)
  for (const site of sites) {
    const {position: p} = site
    const x = Math.abs(p.x) * 1000,
      y = p.y * 1000 - 1600,
      z = p.z * 1000
    const place = beardPlace(anchor, beard.style, x, y, z)
    if (!place) continue
    // Uneven patches: hair never grows as an even carpet.
    const s = Math.sign(p.x) * 76 * Math.atan2(x, z - 24)
    const patchy = 0.62 * noise(s * 0.067, y * 0.071) + 0.45 * noise(s * 0.2 + 3.7, y * 0.18)
    let heaviest = 0,
      sum = 0,
      reach = 0,
      zone: BeardZone = 'chin'
    for (const k of zones) {
      const weight = place[k] * beard.zones[k] * 0.01
      if (weight > heaviest) {
        heaviest = weight
        zone = k
      }
      sum += weight
      reach += weight * (k === 'mustache' ? beard.mustacheLength : beard.length * zoneReach[k])
    }
    if (!sum) continue
    reach /= sum
    // Zones fade into each other: two halves cover the skin like one whole.
    let cover = Math.min(1, sum)
    if (edge) cover = lerp(cover, smooth(0.3, 0.5, cover), edge)
    // The sideburn runs out toward faded hair.
    if (fade) {
      const burn = 1 - fade * smooth(-48, -8, y) * smooth(50, 58, x)
      cover *= burn
      reach *= 0.3 + 0.7 * burn
    }
    const amount = cover * (0.2 + 0.8 * density) * (density > 0 ? 1 : 0) * (1 + 0.3 * patchy * (1 - 0.6 * density))
    if (site.rank >= amount) continue
    const rand = random(site.seed),
      wild = () => 2 * rand() - 1
    // The border is cut shorter than the inside, and some hairs outgrow the rest.
    reach *= (0.55 + 0.45 * smooth(0.15, 0.8, cover)) * (0.74 + 0.4 * rand()) * (rand() < 0.04 ? 1.18 : 1)
    if (reach < 0.4) continue
    triangleFrame(anchor, site.ids, a, e, f, n, across)
    const [i, j, k] = site.ids,
      u = 1 - site.v - site.w
    normal.set(0, 0, 0)
    for (const [id, weight] of [
      [i, u],
      [j, site.v],
      [k, site.w],
    ] as const)
      for (const [c, axis] of (['x', 'y', 'z'] as const).entries()) normal[axis] += weight * skin.normals[id + c]
    normal.normalize()
    const layer = rand()
    // Short hair stands off the skin; long hair leaves it and hangs.
    const stand = (zone === 'mustache' ? 0.34 : 0.5 + 0.55 * smooth(9, 24, reach)) + 0.15 * wild()
    comb(beard.style, zone, p, reach, target)
    direction.copy(target).addScaledVector(normal, -target.dot(normal))
    if (direction.lengthSq() < 0.02) direction.set(0, -0.3, 1).addScaledVector(normal, -normal.z + 0.3 * normal.y)
    direction.normalize()
    // Neighbours share a lay, so that the beard falls in locks.
    const lay = 0.32 * noise(s * 0.12, y * 0.14) + 0.26 * noise(s * 0.33, y * 0.3)
    bend.crossVectors(normal, direction)
    const tidy = beard.style === 'handlebar' || zone === 'mustache' ? 0.45 : 1
    direction
      .addScaledVector(bend, tidy * (lay + 0.22 * wild()))
      .addScaledVector(normal, stand)
      .normalize()
    const step = (reach * 0.001) / segments
    const wave = curl * (0.35 + 0.9 * rand()),
      phase = 2 * Math.PI * (rand() * 0.35 + 0.5 * noise(s * 0.11 + 9, y * 0.1))
    const turns = (0.6 + reach / 14) * Math.PI
    const points = [p.clone()]
    const under = new Int32Array(beardRows).fill(-1),
      clear = new Float32Array(beardRows)
    const pull = zone === 'mustache' ? 0.42 : 0.2 + 0.1 * smooth(6, 26, reach)
    for (let r = 1; r < beardRows; r++) {
      const t = r / segments,
        last = points[r - 1]!
      comb(beard.style, zone, last, reach, target)
      direction.lerp(target, pull).normalize()
      const point = last.clone().addScaledVector(direction, step)
      const angle = phase + t * turns
      point
        .addScaledVector(bend, step * wave * Math.cos(angle))
        .addScaledVector(normal, step * wave * 0.5 * Math.sin(angle))
      points.push(point)
    }
    grown.push({
      strand: {
        ids: site.ids,
        v: site.v,
        w: site.w,
        path: new Float32Array(beardRows * 3),
        under,
        clear,
        radius: coarse * (0.00006 + 0.00003 * rand()) * lerp(0.85, 1.35, smooth(3, 24, reach)),
        roll: wild() * 0.9,
        seed: rand(),
        layer,
        depth: zone === 'mustache' ? 0.68 : lerp(0.68, 1, smooth(4, 18, reach)),
      },
      points,
      normal: normal.clone(),
      shell: Math.hypot(p.x, p.z - 0.024) + 0.24 * (p.y - 1.5),
    })
  }
  gather(grown, beard)
  for (const {strand, points, normal: up} of grown) {
    settle(anchor, skin, strand, points, up)
    triangleFrame(anchor, strand.ids, a, e, f, n, across)
    e.normalize()
    for (const [r, point] of points.entries()) {
      f.copy(point).sub(points[0]!)
      strand.path.set([f.dot(e), f.dot(across), f.dot(n)], 3 * r)
    }
  }
  // Without depth writes the later hairs cover the earlier ones: under the jaw first, outside last.
  return grown
    .sort((one, two) => one.shell + 0.004 * one.strand.layer - two.shell - 0.004 * two.strand.layer)
    .map(g => g.strand)
}

/** Draw neighbouring hairs together toward their tips. Longer hair falls in larger, tighter locks. */
function gather(grown: {strand: Strand; points: Vector3[]}[], beard: Beard): void {
  const leaders = new Map<string, Vector3[]>()
  const delta = new Vector3()
  for (const {points, strand} of grown) {
    const root = points[0]!,
      reach = root.distanceTo(points[segments]!) * 1000
    const size = 0.0022 + 0.0024 * smooth(6, 40, reach)
    const cell = [root.x, root.y, root.z].map(c => Math.round(c / size + 0.4 * noise(c * 700, reach))).join('/')
    const leader = leaders.get(cell)
    if (!leader) {
      leaders.set(
        cell,
        points.map(p => p.clone()),
      )
      continue
    }
    const hold =
      (beard.style === 'handlebar' ? 0.8 : 0.28 + 0.36 * smooth(5, 30, reach)) * (strand.seed < 0.12 ? 0.25 : 1)
    for (let r = 1; r < beardRows; r++) {
      const t = r / segments
      delta.copy(leader[r]!).sub(points[r]!)
      points[r]!.addScaledVector(delta, hold * t ** 1.3)
    }
  }
}

/** Keep every row outside the skin, and note the vertex under it for the posed face. */
function settle(
  anchor: ArrayLike<number>,
  skin: ReturnType<typeof skinIndex>,
  strand: Strand,
  points: Vector3[],
  up: Vector3,
): void {
  const facing = up.clone()
  for (let r = 1; r < beardRows; r++) {
    const point = points[r]!
    const room = (0.00025 + 0.0011 * strand.layer) * smooth(0, 3, r)
    const v = skin.nearest(point, facing)
    if (v < 0) continue
    const nx = skin.normals[v],
      ny = skin.normals[v + 1],
      nz = skin.normals[v + 2]
    const height = (point.x - anchor[v]) * nx + (point.y - anchor[v + 1]) * ny + (point.z - anchor[v + 2]) * nz
    if (height < room) {
      point.x += (room - height) * nx
      point.y += (room - height) * ny
      point.z += (room - height) * nz
    }
    facing.set(nx, ny, nz)
    strand.under[r] = v
    strand.clear[r] = room
  }
}

/** How far the scalp hair is faded at the sides, 0..1. */
const fadeOf = ({hair, groom}: BeardOptions): number =>
  hair === 'studio' ? ((groom as {fade?: number} | undefined)?.fade ?? 0) / 100 : 0

export const beardColor = (beard: Beard, options: BeardOptions): Rgb =>
  beard.color === 'hair' ? (options.hairColor ?? new Color('#3a2a20')) : new Color(beard.color)

const grayHair = new Color('#bdb8b0')

function beardGeometry(strands: readonly Strand[]): BufferGeometry {
  const count = strands.length * beardRows * 2
  const geometry = new BufferGeometry()
  const uv = new Float32Array(count * 2),
    index = new Uint32Array(strands.length * segments * 6)
  for (let s = 0, v = 0, i = 0; s < strands.length; s++)
    for (let r = 0; r < beardRows; r++, v += 2) {
      uv.set([0, r / segments, 1, r / segments], 2 * v)
      if (!r) continue
      const a = v - 2
      index.set([a, a + 1, v, a + 1, v + 1, v], i)
      i += 6
    }
  for (const [name, size] of [
    ['position', 3],
    ['normal', 3],
    ['browOffset', 3],
    ['color', 4],
  ] as const)
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(count * size), size))
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setIndex(new BufferAttribute(index, 1))
  return geometry
}

function paint(geometry: BufferGeometry, strands: readonly Strand[], beard: Beard, color: Rgb): void {
  const colors = geometry.getAttribute('color') as BufferAttribute
  let v = 0
  for (const {seed, layer, depth} of strands) {
    const other = (seed * 7919) % 1,
      gray = (seed * 104729) % 1 < beard.gray * 0.01
    const base = gray ? grayHair : color
    // Hairs differ in tone; the ones next to the skin sit in the shade of the others.
    const tone = depth * (0.42 + 0.34 * other + (other > 0.86 ? 0.9 : 0)) * (0.6 + 0.4 * layer),
      warm = gray ? 0 : 0.1 * (((seed * 1299709) % 1) - 0.4)
    for (let r = 0; r < beardRows; r++) {
      const t = r / segments
      const shade = tone * lerp(0.62, 1.08, smooth(0, 0.8, t))
      const alpha = 0.94 * (1 - 0.7 * smooth(0.72, 1, t))
      for (let edge = 0; edge < 2; edge++)
        colors.setXYZW(
          v++,
          sat(base.r * shade * (1 + warm)),
          sat(base.g * shade),
          sat(base.b * shade * (1 - warm)),
          alpha,
        )
    }
  }
  colors.needsUpdate = true
}

/** Skin under the beard darkens with it, so that thin places do not show bare skin between hairs. */
export function createBeardShadow(anchor: ArrayLike<number>) {
  const rows = new Map<BeardStyle, {i: number; place: Place}[]>()
  function key(options: BeardOptions): string {
    const beard = beardOf(options)
    if (!beard) return ''
    const c = beardColor(beard, options)
    return [
      beard.style,
      beard.density,
      beard.thickness,
      beard.edge,
      fadeOf(options),
      ...Object.values(beard.zones),
      c.r,
      c.g,
      c.b,
    ].join('/')
  }
  function apply(tint: Float32Array, options: BeardOptions & {skin?: Rgb}): void {
    const beard = beardOf(options)
    if (!beard) return
    let list = rows.get(beard.style)
    if (!list) {
      list = []
      for (let i = 0; i < Math.min(HEAD * 3, anchor.length); i += 3) {
        const place = beardPlace(
          anchor,
          beard.style,
          Math.abs(anchor[i]) * 1000,
          anchor[i + 1] * 1000 - 1600,
          anchor[i + 2] * 1000,
        )
        if (place) list.push({i, place})
      }
      rows.set(beard.style, list)
    }
    const skin = options.skin ?? {r: 0.5, g: 0.35, b: 0.28},
      c = beardColor(beard, options)
    const ratio = [c.r / Math.max(skin.r, 1e-3), c.g / Math.max(skin.g, 1e-3), c.b / Math.max(skin.b, 1e-3)]
    const fade = fadeOf(options)
    const dense = Math.min(0.97, 1.2 * beard.density * 0.01 * lerp(0.9, 1.1, beard.thickness * 0.01))
    for (const {i, place} of list) {
      let cover = 0
      for (const [zone, weight] of Object.entries(place) as [BeardZone, number][])
        cover += weight * beard.zones[zone] * 0.01
      if (beard.edge) cover = lerp(cover, smooth(0.3, 0.55, cover), beard.edge * 0.01)
      if (fade)
        cover *= 1 - fade * smooth(-48, -8, anchor[i + 1] * 1000 - 1600) * smooth(50, 58, Math.abs(anchor[i]) * 1000)
      // Light that gets between the hairs is lost there: under a dense beard hardly any skin is seen.
      const w = smooth(0.05, 0.85, cover) * dense
      if (w) for (let d = 0; d < 3; d++) tint[i + d] *= 1 - w + w * Math.min(1, ratio[d]!)
    }
  }
  return {key, apply}
}

export function beardStrands(data: Surface, group: Group) {
  const material = new MeshStandardMaterial({
    name: 'Beard',
    roughness: 0.92,
    envMapIntensity: 0.35,
    vertexColors: true,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  material.forceSinglePass = true
  const mesh = new Mesh(new BufferGeometry(), material)
  mesh.name = 'Beard hairs'
  mesh.visible = false
  mesh.receiveShadow = true
  fineRibbons(mesh, material)
  group.add(mesh)
  let sites: Candidate[] | undefined, skin: ReturnType<typeof skinIndex> | undefined
  let strands: Strand[] = [],
    shape = '',
    dye = '',
    posed: ArrayLike<number> | undefined,
    normals: Float32Array | undefined
  return (face: Float32Array, options: BeardOptions): void => {
    const beard = beardOf(options)
    mesh.visible = false
    if (!beard) return
    const {gray, color: _, ...cut} = beard
    const fade = fadeOf(options)
    const nextShape = JSON.stringify([cut, fade])
    if (nextShape !== shape) {
      shape = nextShape
      sites ??= plantBeard(data)
      skin ??= skinIndex(data)
      strands = growBeard(data, sites, skin, beard, fade)
      mesh.geometry.dispose()
      mesh.geometry = beardGeometry(strands)
      dye = ''
      posed = undefined
    }
    if (!strands.length) return
    const color = beardColor(beard, options),
      nextDye = [gray, color.r, color.g, color.b].join('/')
    if (nextDye !== dye) {
      dye = nextDye
      paint(mesh.geometry, strands, beard, color)
    }
    mesh.visible = true
    if (posed === face) return
    posed = face
    normals = vertexNormals(face, data.triangles, normals)
    pose(mesh.geometry, strands, face, normals)
  }
}

/** Put the hairs on the current face. */
function pose(geometry: BufferGeometry, strands: readonly Strand[], face: Float32Array, normals: Float32Array): void {
  const position = geometry.getAttribute('position') as BufferAttribute,
    normal = geometry.getAttribute('normal') as BufferAttribute,
    offset = geometry.getAttribute('browOffset') as BufferAttribute
  const a = new Vector3(),
    e = new Vector3(),
    f = new Vector3(),
    n = new Vector3(),
    side = new Vector3(),
    along = new Vector3(),
    across = new Vector3(),
    out = new Vector3()
  const rows = Array.from({length: beardRows}, () => new Vector3())
  let v = 0
  for (const strand of strands) {
    const {path, under, clear} = strand
    triangleFrame(face, strand.ids, a, e, f, n, side)
    a.addScaledVector(e, strand.v).addScaledVector(f, strand.w)
    e.normalize()
    for (let r = 0; r < beardRows; r++) {
      const point = rows[r]!.copy(a)
        .addScaledVector(e, path[3 * r]!)
        .addScaledVector(side, path[3 * r + 1]!)
        .addScaledVector(n, path[3 * r + 2]!)
      const id = under[r]!
      if (id < 0) continue
      const x = normals[id]!,
        y = normals[id + 1]!,
        z = normals[id + 2]!
      const height = (point.x - face[id]!) * x + (point.y - face[id + 1]!) * y + (point.z - face[id + 2]!) * z
      const lift = Math.min(0.006, clear[r]! - height)
      if (lift > 0) {
        point.x += lift * x
        point.y += lift * y
        point.z += lift * z
      }
    }
    for (let r = 0; r < beardRows; r++) {
      const t = r / segments,
        point = rows[r]!
      along
        .copy(rows[Math.min(segments, r + 1)]!)
        .sub(rows[Math.max(0, r - 1)]!)
        .normalize()
      across.crossVectors(along, n)
      if (across.lengthSq() < 1e-6) across.copy(side)
      across.normalize()
      out.crossVectors(across, along)
      // Turned hairs keep the beard full from every side.
      const width = strand.radius * (1 - 0.85 * smooth(0.45, 1, t))
      const turned = across.multiplyScalar(Math.cos(strand.roll)).addScaledVector(out, Math.sin(strand.roll))
      // Light them as a soft mass rather than as flat ribbons.
      const nx = 0.75 * n.x + out.x + 0.5 * turned.x,
        ny = 0.75 * n.y + out.y + 0.5 * turned.y,
        nz = 0.75 * n.z + out.z + 0.5 * turned.z,
        length = Math.hypot(nx, ny, nz) || 1
      for (const edge of [-1, 1]) {
        position.setXYZ(
          v,
          point.x + edge * width * turned.x,
          point.y + edge * width * turned.y,
          point.z + edge * width * turned.z,
        )
        offset.setXYZ(v, edge * width * turned.x, edge * width * turned.y, edge * width * turned.z)
        normal.setXYZ(v++, nx / length, ny / length, nz / length)
      }
    }
  }
  position.needsUpdate = normal.needsUpdate = offset.needsUpdate = true
  geometry.computeBoundingSphere()
}
