import type {EpicArchive} from '../types/engine.ts'
import type {SkirtFrame, SkirtRow, SkirtStyle} from '../types/survey.ts'
import * as T from 'three'
import {normals} from '../math/mesh.ts'
import {TAU, basis, makeFit, smooth} from './fit.ts'

// A single knife pleat unrolled. The horizontal coordinate passes the next
// pleat, curls around the pressed edge, then folds back under the face.
const fold = [
  [0, 0.052, 0.39],
  [0.028, 0.022, 0.36],
  [0.108, 0.055, 0.41],
  [0.19, 0.119, 0.45],
  [0.248, 0.191, 0.52],
  [0.291, 0.292, 0.71],
  [0.383, 0.407, 0.89],
  [0.547, 0.544, 0.976],
  [0.737, 0.677, 1],
  [0.918, 0.784, 1.031],
  [1.078, 0.878, 1.038],
  [1.176, 0.949, 1.034],
  [1.206, 0.965, 1.061],
  [1.228, 0.957, 1.106],
  [1.243, 0.91, 1.036],
  [1.244, 0.846, 0.82],
  [1.227, 0.742, 0.62],
  [1.159, 0.51, 0.53],
  [1.058, 0.269, 0.43],
  [1.009, 0.144, 0.401],
]
const pleats = 18,
  width = pleats * fold.length + 1
const {sin, cos, min, max} = Math
const defaults = {color: new T.Color('#343441'), trim: new T.Color('#a6a3aa')}
const clay = new T.Color('#b3aba4'),
  wire = new T.Color('#7e7b8a')

// Tangent-space cotton twill with a small diagonal float in every fourth
// pick. The texture is local, mipmapped, and survives a normal glTF export.
function twill(): {map: T.DataTexture; normalMap: T.DataTexture} {
  const size = 256,
    bytes = new Uint8Array(4 * size * size),
    grain = new Uint8Array(bytes.length)
  let seed = 1337
  const fuzz = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296 - 0.5
  const shade = Float32Array.from({length: size / 4}, fuzz)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const k = (x + size * y) * 4
      const float = ((x >> 2) + (y >> 2)) % 4 < 2
      const warp = (x * TAU) / 4 + 0.25 * sin((y * TAU) / 16),
        weft = (y * TAU) / 4 + 0.25 * cos((x * TAU) / 16)
      const a = sin(warp) * (float ? 0.51 : 0.18) + 0.12 * fuzz()
      const b = cos(weft) * (float ? 0.18 : 0.51) + 0.12 * fuzz()
      bytes[k] = 128 + 116 * a
      bytes[k + 1] = 128 + 116 * b
      bytes[k + 2] = 128 + 127 * Math.sqrt(1 - a * a - b * b)
      bytes[k + 3] = 255
      // Thread dye is coherent along each yarn. Random per-fibre brightness
      // gives the pressed lips and the tape the same woven surface.
      const yarn = float ? shade[x >> 2] : shade[y >> 2]
      const light = float ? cos(warp) : sin(weft)
      const fiber = min(255, 235 + 10 * light + 8 * yarn + 22 * fuzz() + (float ? 6 : -6))
      grain[k] = grain[k + 1] = grain[k + 2] = fiber
      grain[k + 3] = 255
    }
  const normalMap = new T.DataTexture(bytes, size, size)
  const map = new T.DataTexture(grain, size, size)
  normalMap.name = 'Twill weave'
  map.name = 'Spun thread'
  map.colorSpace = T.SRGBColorSpace
  for (const tex of [map, normalMap]) {
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.minFilter = T.LinearMipmapLinearFilter
    tex.magFilter = T.LinearFilter
    tex.anisotropy = 4
    tex.generateMipmaps = true
    tex.needsUpdate = true
  }
  return {map, normalMap}
}

// Rows in metres from the waist, then fractional body panels, then metres
// from the hem. Close pairs at each edge roll the narrow contrasting bands.
function pattern(): SkirtRow[] {
  const rows: SkirtRow[] = []
  const mm = (s: number, h = 0, value = 1, stripe = 0): number => rows.push({s: s * 0.001, h: h * 0.001, value, stripe})
  mm(0, 0.1, 0.68)
  mm(0.8, 1.4, 0.97)
  mm(2.4, 1.7, 1.13)
  mm(3.1, 1.37, 0.87)
  mm(4.7, 1.22, 0.9)
  mm(5.3, 1.03, 0.74)
  mm(6.2, 1.31, 1.19)
  mm(9, 1.52, 1.01)
  mm(23, 1.66, 0.94)
  mm(35, 1.56, 0.91)
  mm(38, 1.19, 0.8)
  mm(38.6, 1.44, 1.16)
  mm(39.4, 1.15, 0.83)
  mm(42, 1.47, 1.01)
  mm(43.5, 0.74, 0.86)
  mm(44.1, 0.05, 0.62)
  rows.push({s: 0.045, h: 0, value: 0.84, stripe: 0})
  for (let i = 1; i <= 23; i++) rows.push({panel: i / 24, h: 0, value: 1, stripe: 0})
  mm(-40)
  mm(-35)
  mm(-33.8, 0.05, 0.74)
  mm(-33.2, 0.12, 0.9)
  mm(-32.74, 0.23, 0.96, 1)
  mm(-31.9, 0.31, 1.06, 1)
  mm(-25, 0.31, 0.994, 1)
  mm(-24.43, 0.13, 0.91, 1)
  mm(-24, 0.03, 0.77)
  mm(-22.2, 0, 0.907)
  mm(-19.2, 0, 0.92)
  mm(-18.3, 0.02, 0.8)
  mm(-17.89, 0.18, 0.93, 1)
  mm(-17.25, 0.31, 1.042, 1)
  mm(-10.23, 0.26, 1, 1)
  mm(-9.72, 0.12, 0.85, 1)
  mm(-9.28, 0, 0.77)
  mm(-7.4, 0.12, 0.85)
  mm(-5.7, 0.22, 0.97)
  mm(-5.1, 0.11, 0.67)
  mm(-4.5, 0.38, 1.27)
  mm(-2, 0.63, 0.97)
  mm(-0.8, 0.51, 0.85)
  mm(-0.01, 0.03, 0.44)
  return rows
}
const rows = pattern(),
  count = width * rows.length

function build(): T.BufferGeometry {
  const g = new T.BufferGeometry()
  for (const [key, n, kind] of [
    ['position', 3],
    ['normal', 3],
    ['color', 3],
    ['uv', 2],
    ['skinIndex', 4, 1],
    ['skinWeight', 4],
  ] as [name: string, size: number, kind?: number][]) {
    const data = kind ? new Uint16Array(n * count) : new Float32Array(n * count)
    g.setAttribute(key, new T.BufferAttribute(data, n).setUsage(T.DynamicDrawUsage))
  }
  const tri: number[] = []
  for (let y = 0; y < rows.length - 1; y++)
    for (let x = 0; x < width - 1; x++) {
      const a = y * width + x,
        b = a + width
      tri.push(a, b, a + 1, a + 1, b, b + 1)
    }
  g.setIndex(tri)
  return g
}

export function createSkirt(body: Pick<EpicArchive, 'anchor' | 'triangles' | 'jointNames'>) {
  const group = new T.Group()
  group.name = 'Pleated dance skirt'
  const bones = Object.fromEntries(body.jointNames.map((name, i) => [name, i]))
  const fit = makeFit(body, bones),
    axes = basis()
  const geometry = build(),
    surface = twill()
  const mat = new T.MeshPhysicalMaterial({
    name: 'Graphite twill and twin woven stripes',
    vertexColors: true,
    roughness: 0.713,
    metalness: 0.007,
    side: T.DoubleSide,
    sheen: 0.26,
    sheenRoughness: 0.69,
    sheenColor: new T.Color('#797888'),
    ...surface,
    normalScale: new T.Vector2(0.39, 0.39),
  })
  const mesh = new T.Mesh(geometry, mat)
  mesh.name = 'Knife pleats'
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh)
  const {position, normal, color: colors, uv, skinIndex, skinWeight} = geometry.attributes
  const p = position.array
  const tone = new T.Color(),
    normalVec = new T.Vector3()

  function update(m: SkirtFrame, style: SkirtStyle = {}): void {
    const {mode = 'studio', color = defaults.color, trim = defaults.trim} = style
    const length = max(-1, min(1, style.length ?? 0))
    const profile = fit.update(m, length)
    const {span, scale} = profile
    mat.wireframe = mode === 'wire'
    mat.normalScale.setScalar(mode === 'studio' ? 0.39 : 0)
    mat.sheen = mode === 'studio' ? 0.26 : 0.1
    const cloth = mode === 'studio' ? color : mode === 'wire' ? wire : clay
    const band = mode === 'studio' ? trim : cloth
    for (let j = 0; j < rows.length; j++) {
      const {s, h, panel, value, stripe} = rows[j]
      const t = panel
        ? (0.045 * scale + panel * (span - 0.085 * scale)) / span
        : s! < 0
          ? 1 + (s! * scale) / span
          : (s! * scale) / span
      const drop = max(0, (t * span - 0.045 * scale) / (span - 0.045 * scale))
      const ease = smooth(0, 0.28, drop)
      const spread = ease * (0.312 + 0.679 * smooth(0.08, 1, drop))
      const loose = smooth(0.31, 1, drop)
      const under = smooth(0.2, 0.96, t) * 0.858
      const spine = 0.89 * (1 - smooth(0.021, 0.456, t))
      tone.copy(cloth).lerp(band, stripe).multiplyScalar(1.2)
      for (let i = 0; i < width; i++) {
        const k = j * width + i,
          panelId = Math.floor(i / fold.length),
          f = i % fold.length
        const [across, depth, ao] = fold[f]
        const flat = f / fold.length
        const phase = panelId + flat + (across - flat) * ease - 0.706
        const a = (phase * TAU) / pleats
        const drift = sin(3 * a + 0.51) + 0.53 * sin(5 * a - 1.39) + 0.35 * cos(8 * a + 0.74)
        // Each tucked face and its neighbour share the same broad waves.
        // Interleave a little diagonal bias near the lips of the pleats.
        const ripple =
          0.54 * sin(6 * a + 0.91 + 1.6 * t) + 0.32 * cos(8 * a - 1.33 * t + 0.5) + 0.22 * sin(11 * a + 2.57 * t)
        const sway = 0.52 * sin(4 * a - 3.5 * t + 0.75) + 0.35 * cos(6 * a + 2.04 * t) + 0.13 * cos(9 * a + 1.3 * t)
        const lift =
          scale *
          ((0.0076 * drift + 0.0041 * cos(2 * a + 0.74) + 0.005 * (depth - 0.51)) * drop * drop +
            (0.006 * ripple + 0.0042 * sin(3 * a + 1.42 * t) + 0.007 * (depth - 0.51) * cos(6 * a - 1.1)) * loose)
        const level = t + lift / span
        const twist =
          (0.028 * sin(2 * a + 2.34 * t) - 0.022 * cos(3 * a - 0.6)) * drop +
          (0.052 * sway + 0.023 * sin(3 * a + 1.12 * t)) * loose
        const angle = a + twist
        const depthFactor =
          spread * (0.901 + 0.112 * sin(5 * a + 0.6) + 0.095 * cos(3 * a - 0.66) + 0.098 * sway * loose)
        const r = fit.radial(level, angle, depth * depthFactor) + scale * h
        const {o, x, z} = profile.frame(level, axes)
        const right = r * sin(angle),
          front = r * cos(angle)
        p[3 * k] = o.x + right * x.x + front * z.x
        p[3 * k + 1] = o.y + right * x.y + front * z.y
        p[3 * k + 2] = o.z + right * x.z + front * z.z
        const shadow = (1 + (ao - 1) * ease) * value
        colors.setXYZ(k, min(1, tone.r * shadow), min(1, tone.g * shadow), min(1, tone.b * shadow))
        uv.setXY(k, (18 * i) / (width - 1), (-t * span) / 0.082)
        const left = smooth(-0.45, 0.45, sin(angle))
        skinIndex.setXYZW(k, bones.pelvis, bones.spine_03, bones.thigh_l, bones.thigh_r)
        skinWeight.setXYZW(k, 1 - spine - under, spine, under * left, under * (1 - left))
      }
    }
    normals(p, geometry.index!.array, normal.array as Float32Array)
    for (let j = 0; j < rows.length; j++) {
      const a = j * width,
        b = a + width - 1
      normalVec
        .set(normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), normal.getZ(a) + normal.getZ(b))
        .normalize()
      normal.setXYZ(a, normalVec.x, normalVec.y, normalVec.z)
      normal.setXYZ(b, normalVec.x, normalVec.y, normalVec.z)
    }
    for (const attr of Object.values(geometry.attributes)) attr.needsUpdate = true
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  }
  function dispose(): void {
    group.remove(mesh)
    geometry.dispose()
    surface.map.dispose()
    surface.normalMap.dispose()
    mat.dispose()
  }
  return {group, update, dispose}
}
