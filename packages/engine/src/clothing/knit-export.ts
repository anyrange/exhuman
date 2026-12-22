import * as T from 'three'
import {garmentUniforms, shaderOptions, knitCoverage} from './shader.ts'
import {sampleStockingFolds} from './shader-folds.ts'
import {sampleTear, mergedCut} from './tear-pattern.ts'
import {knitAtlas, rasterKnit} from './knit-atlas.ts'
import type {GarmentItem} from '../types/state.ts'
import type {FoldSlopeOut, GarmentMaterialWithDefines, TearSample} from '../types/damage.ts'
import type {
  BakeKnitOptions,
  ExportTexture,
  FittedShell,
  KnitAtlasFace,
  KnitAtlasResult,
  KnitExportRegion,
  PatternedDamageRun,
} from '../types/knit.ts'

declare const Image: unknown

const {smoothstep: smooth, lerp: mix} = T.MathUtils
const saturate = (x: number) => Math.min(1, Math.max(0, x))
const byte = (x: number) => Math.round(255 * saturate(x))
const fract = (x: number) => x - Math.floor(x)
const tau = Math.PI * 2
const color = new T.Color()
const linear = Array.from({length: 256}, (_, i) => color.setHex(i << 16).r)
const srgb = Uint8Array.from({length: 4097}, (_, i) => color.setRGB(i / 4096, 0, 0).getHex() >> 16)
const encode = (x: number) => srgb[Math.round(4096 * saturate(x))]
const red = (tex: ExportTexture, x: number, y: number) => tex.data[tex.offset(x, y)] / 255

function region(
  m: GarmentMaterialWithDefines,
  item: GarmentItem | null | undefined,
  texturePixels: (tex: T.Texture | null) => ExportTexture | null,
): KnitExportRegion {
  const u = garmentUniforms(m)
  if (!u) throw Error('The original fitted materials are required for export.')
  const s = {} as KnitExportRegion
  for (const [key, uniform] of Object.entries(u)) s[key.slice(2)] = uniform.value
  for (const key of ['color', 'opacity', 'roughness', 'metalness'] as const) s[key] = m[key] as never
  s.shader = shaderOptions[s.kind][0]
  s.stocking = !!m.defines!.CLOTH_STOCKING
  s.stockingFolds = !!m.defines!.CLOTH_STOCKING_FOLDS
  if (s.builtinWeave && !s.weaveNormalMapSet && typeof Image !== 'undefined')
    throw Error('The stocking weave texture is unavailable. Let it finish loading and retry.')
  if (s.stockingFolds && s.tensionMode && s.wrinkleStrength && !s.wrinkleMapSet && typeof Image !== 'undefined')
    throw Error('The stocking fold texture is unavailable. Let it finish loading and retry.')
  for (const key of [
    'colorMap',
    'opacityMap',
    'normalMap',
    'roughnessMap',
    'weaveNormalMap',
    'footMask',
    'baseWrinkleMap',
    'wrinkleMap',
    'emissionMap',
    'detailNormal',
    'detailOcclusion',
  ]) {
    if (item?.regions?.[m.name]?.material?.[key] && !s[key + 'Set'])
      throw Error(`The ${m.name} ${key} texture is unavailable. Let it finish loading or replace it and retry.`)
    s[key] = texturePixels(s[key] as T.Texture | null)
  }
  const angle = T.MathUtils.degToRad(s.rotation)
  s.cos = Math.cos(angle)
  s.sin = Math.sin(angle)
  return s
}

function loop(x: number, y: number): number {
  const arch = 0.19 + 0.61 * Math.cos(x)
  return 0.53 * Math.cos(y + arch) + 0.31 * Math.sin(x) * Math.sin(y - arch) + 0.16 * Math.cos(2 * x)
}

function lace(s: KnitExportRegion, u: number, v: number, pixel: number): number {
  const x = fract(u * s.laceScale) - 0.5,
    y = fract(v * s.laceScale) - 0.5
  const petal = Math.abs(Math.hypot(x, y) - (0.282 + 0.1 * Math.cos(6 * Math.atan2(y, x + 0.00001))))
  const edge = Math.min(petal, Math.abs(x + y), Math.abs(x - y))
  const thick = 0.016 + 0.108 * s.laceDensity,
    aa = Math.max(0.002, 0.54 * pixel * s.laceScale)
  return mix(
    0.19 + 0.71 * s.laceDensity,
    1 - smooth(edge, thick - aa, thick + aa),
    1 - smooth(pixel * s.laceScale, 0.23, 0.81),
  )
}

function random(x: number, y: number): number {
  const a = fract(x * 0.1031),
    b = fract(y * 0.103),
    c = fract(x * 0.0973)
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33)
  return fract((a + b + 2 * d) * (c + d))
}

// Static, normal-incidence counterpart of clothRun. Damage is the very
// same field as the editor's, including its connectivity and UV seam copies.
function run(out: {rim: number; alpha: number}, u: number, v: number, damage: number, px: number, py: number) {
  let x = u * 644,
    y = v * 375
  x += 0.23 * Math.sin(0.36 * y) + 0.41 * Math.sin(0.071 * y)
  y += 0.16 * Math.sin(0.47 * x)
  const col = mix(random(Math.floor(x), 17), random(Math.floor(x) + 1, 17), smooth(fract(x), 0.08, 0.92))
  const row = mix(random(29, Math.floor(y)), random(29, Math.floor(y) + 1), smooth(fract(y), 0.08, 0.92))
  const fine = 1 - smooth(Math.max(px * 644, py * 375), 0.23, 0.81)
  const d = damage + fine * ((col - 0.5) * 0.058 + (row - 0.5) * 0.036)
  const thin = smooth(d, 0.2, 0.58),
    open = smooth(d, 0.6, 0.82)
  const rim = (1 - smooth(Math.abs(d - 0.584), 0.016, 0.099)) * thin
  const aa = Math.min(0.4, Math.max(0.04, py * 375 * 0.6))
  const distance = Math.abs(fract(y + 0.067 * Math.sin(1.7 * x)) - 0.5)
  const thread = (1 - smooth(distance, 0.074 - aa, 0.074 + aa)) * smooth(row, 0.52, 0.65) * fine
  const trail = smooth(damage, 0.012, 0.15) * (1 - thin)
  const ladder = mix(0.47, smooth(col, 0.12, 0.74) * (0.48 + 0.52 * row), fine)
  const retain = (1 - thin * (0.22 + (0.5 - col) * fine * 0.28)) * (1 - open) * (1 - 0.4 * trail * ladder)
  out.rim = rim
  out.alpha = saturate(retain + thread * open * (1 - smooth(damage, 0.88, 1)) + 0.24 * rim)
}

// Sample the same projected artwork as the editor, independent of the pose,
// print rotation, UV seam copies and atlas chart boundaries.
function tearSampler({tearRuns, keys, ref}: FittedShell) {
  const patterns = tearRuns?.filter(run => run.pattern) as PatternedDamageRun[] | undefined
  if (!patterns?.length) return
  const slots = keys.map(region => {
    const runs = patterns.filter(run => run.region === region)
    return {l: runs.filter(run => run.side === 'l'), r: runs.filter(run => run.side === 'r')}
  })
  const active: PatternedDamageRun[] = [],
    tap = {} as TearSample,
    out = {} as {x: number; y: number; alpha: number; brightness: number}
  const origin = new T.Vector3(),
    ab = new T.Vector3(),
    ac = new T.Vector3()
  const dx = new T.Vector3(),
    dy = new T.Vector3(),
    point = new T.Vector3()
  let dux: number, duy: number, dvx: number, dvy: number
  function prepare(
    {slot, side, base}: KnitAtlasFace,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    ux: number,
    uy: number,
    vx: number,
    vy: number,
  ) {
    active.length = 0
    const [i, j, k] = base
    for (const run of slots[slot][side ? 'r' : 'l']) {
      const v = run.vertices!
      if (v.has(i) || v.has(j) || v.has(k)) active.push(run)
    }
    if (!active.length) return false
    origin.fromArray(ref, 3 * i)
    ab.fromArray(ref, 3 * j).sub(origin)
    ac.fromArray(ref, 3 * k).sub(origin)
    dx.copy(ab).multiplyScalar(bx).addScaledVector(ac, cx).multiplyScalar(0.25)
    dy.copy(ab).multiplyScalar(by).addScaledVector(ac, cy).multiplyScalar(0.25)
    // Invert the local grain Jacobian for the rim's height gradient.
    const det = ux * vy - uy * vx,
      scale = Math.abs(det) > 1e-10 ? 0.00035 / det : 0
    dux = vy * scale
    duy = -vx * scale
    dvx = -uy * scale
    dvy = ux * scale
    return true
  }
  function shade(b: number, c: number, alpha: number, lift: number) {
    point.copy(origin).addScaledVector(ab, b).addScaledVector(ac, c)
    const close = 1 - smooth(lift, 0.003, 0.02)
    let total = 0,
      tone = 0,
      hx = 0,
      hy = 0
    // Four taps retain fine yarn in the alpha channel. The same samples
    // give the height differences between opposite halves of the texel.
    for (let q = 0; q < 4; q++) {
      const sx = q & 1 ? 1 : -1,
        sy = q & 2 ? 1 : -1
      const x = point.x + sx * dx.x + sy * dy.x,
        y = point.y + sx * dx.y + sy * dy.y,
        z = point.z + sx * dx.z + sy * dy.z
      let first = 0,
        second = 0,
        thin = 0,
        rim = 0,
        edge = 0
      for (const run of active) {
        if (!sampleTear(tap, run, x, y, z)) continue
        second = Math.max(second, Math.min(first, tap.cut))
        first = Math.max(first, tap.cut)
        thin = Math.max(thin, tap.run)
        rim = Math.max(rim, tap.rim)
        edge = Math.max(edge, tap.edge)
      }
      const height = 0.8 * rim - 0.12 * thin
      hx += sx * height
      hy += sy * height
      const cut = mergedCut(first, second)
      if (cut > 0.94) continue
      edge *= close
      const coverage = mix(alpha * (1 - thin), 1, 0.65 * Math.max(edge, rim)) * (1 - cut)
      total += coverage
      tone += coverage * (1 - 0.94 * rim) * (1 - edge)
    }
    const u = dux * hx + duy * hy,
      v = dvx * hx + dvy * hy,
      scale = 1 / Math.sqrt(1 + (u * u + v * v) / 0.09)
    out.x = u * scale
    out.y = v * scale
    out.alpha = 0.25 * total
    out.brightness = total ? tone / total : 1
    return out
  }
  return {prepare, shade}
}

function pixels(
  size: number,
  atlas: KnitAtlasResult,
  attrs: Record<string, T.BufferAttribute | T.InterleavedBufferAttribute>,
  regions: KnitExportRegion[],
  shell: FittedShell,
) {
  const plane = () => new Uint8Array(size * size * 4)
  const base = plane(),
    normal = plane(),
    orm = plane(),
    glow = regions.some(s => s.emissionMap) ? plane() : null
  const uv = attrs.uv.array,
    wear = {} as {rim: number; alpha: number},
    folds = {} as FoldSlopeOut,
    rest = attrs.ankleRest?.array
  const tears = tearSampler(shell)
  // The combined field also drives contact. Only legacy marks should go
  // through the procedural run shader when projected artwork is present.
  const damageField = tears ? shell.legacyDamage && {array: shell.legacyDamage} : attrs.damage
  const origin = new T.Vector3(),
    ab = new T.Vector3(),
    ac = new T.Vector3(),
    t = new T.Vector3(),
    n = new T.Vector3()
  let i: number,
    j: number,
    k: number,
    s: KnitExportRegion,
    px: number,
    py: number,
    tx: number,
    ty: number,
    hand: number,
    visible: number,
    course: number,
    loopWeight: number,
    hasTears: boolean | undefined
  let a: number, b: number, c: number
  const sample = (attr?: {array: ArrayLike<number>} | null, fallback = 0) =>
    attr ? a * attr.array[i] + b * attr.array[j] + c * attr.array[k] : fallback
  const restAt = (d: number) => a * rest[3 * i + d] + b * rest[3 * j + d] + c * rest[3 * k + d]
  function prepare(f: KnitAtlasFace, bx: number, by: number, cx: number, cy: number) {
    i = f.ids[0]
    j = f.ids[1]
    k = f.ids[2]
    s = regions[f.slot]
    const du1 = uv[j * 2] - uv[i * 2],
      dv1 = uv[j * 2 + 1] - uv[i * 2 + 1]
    const du2 = uv[k * 2] - uv[i * 2],
      dv2 = uv[k * 2 + 1] - uv[i * 2 + 1]
    const ux = du1 * bx + du2 * cx,
      uy = du1 * by + du2 * cy,
      vx = dv1 * bx + dv2 * cx,
      vy = dv1 * by + dv2 * cy
    const rx = s.cos * ux - s.sin * vx,
      ry = s.cos * uy - s.sin * vy
    const sx = s.sin * ux + s.cos * vx,
      sy = s.sin * uy + s.cos * vy
    hasTears = tears?.prepare(f, bx, by, cx, cy, rx, ry, sx, sy)
    px = Math.abs(rx) + Math.abs(ry)
    py = Math.abs(sx) + Math.abs(sy)
    if (s.stocking) {
      visible = 1 - smooth(Math.max(106 * px, 84 * py) * s.weaveTiling, 0.38, 1.2)
      course = 1 - smooth(61 * py * s.weaveTiling, 0.26, 0.72)
      loopWeight = 1 - smooth((50 * px + 0.5 * 61 * py) * s.weaveTiling, 0.26, 0.72)
    } else visible = 1 - smooth(Math.max(50 * px, 61 * py) * s.weaveTiling, 0.23, 0.81)
    // Express the yarn tangent in the exported surface's orthonormal
    // frame. The axis projection can skew the two texture axes.
    hand = rx * sy < ry * sx ? -1 : 1
    origin.fromBufferAttribute(attrs.position, i)
    ab.fromBufferAttribute(attrs.position, j).sub(origin)
    ac.fromBufferAttribute(attrs.position, k).sub(origin)
    t.copy(ab).multiplyScalar(bx).addScaledVector(ac, cx)
    n.copy(ab).multiplyScalar(by).addScaledVector(ac, cy)
    const len = t.length(),
      skew = n.dot(t.normalize())
    const dx = sy * len - sx * skew,
      dy = -sx * n.addScaledVector(t, -skew).length()
    const norm = Math.hypot(dx, dy)
    tx = norm ? (hand * dx) / norm : 1
    ty = norm ? (hand * dy) / norm : 0
  }
  function shade(offset: number, wa: number, wb: number, wc: number) {
    a = wa
    b = wb
    c = wc
    const x = a * uv[2 * i] + b * uv[2 * j] + c * uv[2 * k],
      y = a * uv[2 * i + 1] + b * uv[2 * j + 1] + c * uv[2 * k + 1]
    const u = x * s.cos - y * s.sin,
      v = x * s.sin + y * s.cos
    const mu = u * s.mapScale,
      mv = v * s.mapScale,
      wu = u * s.weaveTiling,
      wv = v * s.weaveTiling
    const strain = s.tensionMode ? sample(attrs.strain) : 0
    const mag = s.tensionMode ? Math.max(Math.abs(strain), sample(attrs.knitMagnitude)) : 0
    const v2 = s.shader === 'hosiery' && s.knitVersion === 2
    const extension = v2 ? (mag + strain) * 0.5 : Math.max(0, strain),
      compression = v2 ? (mag - strain) * 0.5 : Math.max(0, -strain)
    const draw = smooth(extension, 0.005, 0.7),
      relief = s.weaveNormalStrength * (1 + draw * s.tensionNormalBoost)
    let yarn: number, nx: number, ny: number
    if (s.builtinWeave && s.weaveNormalMap) {
      const tex = s.weaveNormalMap,
        index = tex.offset(wu * 1.04, wv * 0.72)
      const fx = ((tex.data[index] * 2) / 255 - 1) * visible,
        fy = ((tex.data[index + 1] * 2) / 255 - 1) * visible
      yarn = 0.63 * fx + 1.12 * fy
      nx = fx * s.weaveNormalStrength
      ny = fy * s.weaveNormalStrength
    } else if (s.stocking && !course && !loopWeight) yarn = nx = ny = 0
    else if (s.stocking) {
      const angle = tau * (50 * wu - 0.5 * 61 * wv),
        bend = Math.sin(angle) * loopWeight,
        crest = Math.cos(angle) * loopWeight
      const row = tau * 61 * wv + 0.58 * bend,
        flank = Math.sin(row) * course
      yarn = (0.58 + 0.25 * crest) * Math.cos(row) * course + 0.27 * crest
      nx = (0.11 * bend + 0.075 * crest * flank) * relief
      ny = ((0.145 + 0.052 * crest) * flank - 0.044 * bend) * relief
    } else {
      yarn = visible ? visible * loop(50 * tau * wu, 61 * tau * wv) : 0
      nx = yarn * 0.136 * relief
      ny = visible ? visible * loop((50 * wu + 0.23) * tau, (61 * wv + 0.36) * tau) * 0.136 * relief : 0
    }
    let brightness = 1 + yarn * s.weaveContrast,
      alpha = s.opacity
    let rough = s.roughness * (s.roughnessMap ? red(s.roughnessMap, mu, mv) : 1)
    if (s.regionBand && attrs.edgeDistance) {
      const edge = sample(attrs.edgeDistance),
        aa = Math.max(0.00004, 0.6 * py)
      const lip = 1 - smooth(edge, 0.00078 - aa, 0.00078 + aa),
        stitch = 1 - smooth(Math.abs(edge - 0.0021), 0.00023 - aa, 0.00023 + aa)
      brightness *= 1 - 0.37 * lip + 0.26 * stitch
      ny += 0.13 * lip - 0.075 * stitch
    }
    if (s.shader === 'lace') alpha *= lace(s, u, v, Math.max(px, py))
    if (s.shader === 'silk' || s.shader === 'hosiery') {
      const ankle = sample(attrs.foot),
        blend = sample(attrs.footBlend, -1)
      const foot = s.footMask ? red(s.footMask, mu, mv) : Math.max(ankle, s.regionFoot)
      let density = 1,
        clear = 1
      if (s.shader === 'hosiery') {
        const bridge = smooth(sample(attrs.toeClearance), 0.0006, 0.006)
        density = v2
          ? knitCoverage(s.frostBodyCoverage, foot, s.thinningStretch, extension, compression, s.frostFootCoverage)
          : mix(s.frostBodyCoverage, s.frostFootCoverage, foot)
        density *= 1 + 0.09 * bridge
        brightness *= 1 - 0.11 * bridge
        const matte = s.stocking ? Math.max(density, (1 - foot) * Math.sqrt(s.frostBodyCoverage) * draw) : density
        rough = mix(rough, 1 - s.frostMatteSmoothness, 0.21 * matte)
        clear = s.frostClearAtStretch
      }
      if (s.regionFoot && s.legOpacity >= 0 && blend >= 0 && alpha > 0)
        alpha = mix(s.legOpacity, alpha, smooth(blend, 0, 1))
      rough = mix(rough, Math.max(0.67, rough), ankle)
      if (!v2) density *= (1 + 0.32 * smooth(compression, 0.023, 0.21)) / (1 + 1.6 * clear * extension)
      const contrast = s.stocking ? mix(0.075, 0.056, ankle) + 0.32 * draw : mix(0.12, 0.07, ankle)
      alpha *= saturate(density * (1 + contrast * yarn))
    }
    const lift = sample(attrs.lift)
    if (s.stockingFolds && rest && s.wrinkleMap && s.tensionMode && s.wrinkleStrength) {
      sampleStockingFolds(
        folds,
        s,
        restAt(0),
        restAt(1),
        restAt(2),
        compression,
        extension,
        sample(attrs.waleStrain),
        lift,
      )
      nx += s.cos * folds.x - s.sin * folds.y
      ny += s.sin * folds.x + s.cos * folds.y
      const tuck = Math.min(1, 0.7 * Math.hypot(folds.x, folds.y))
      brightness *= 1 - 0.13 * tuck
      alpha *= 1 + 0.099 * tuck
    }
    const damage = sample(damageField)
    if (damage > 0) {
      run(wear, u, v, damage, px, py)
      alpha *= wear.alpha
      brightness *= 1 - 0.56 * wear.rim
      nx += 0.35 * wear.rim
    }
    if (s.opacityMap) alpha *= red(s.opacityMap, mu, mv)
    if (hasTears) {
      const tear = tears!.shade(b, c, alpha, lift)
      alpha = tear.alpha
      brightness *= tear.brightness
      nx -= tear.x
      ny -= tear.y
    }
    if (s.detailOcclusion)
      brightness *= mix(1, red(s.detailOcclusion, u * s.detailTiling, v * s.detailTiling), s.detailOcclusionPower)
    const tex = s.colorMap,
      p = tex?.offset(mu, mv)
    base[offset] = encode(s.color.r * brightness * (tex ? linear[tex.data[p!]] : 1))
    base[offset + 1] = encode(s.color.g * brightness * (tex ? linear[tex.data[p! + 1]] : 1))
    base[offset + 2] = encode(s.color.b * brightness * (tex ? linear[tex.data[p! + 2]] : 1))
    base[offset + 3] = byte(alpha)
    if (s.emissionMap) {
      const map = s.emissionMap,
        q = map.offset(u * s.emissionTiling, v * s.emissionTiling)
      glow![offset] = map.data[q]
      glow![offset + 1] = map.data[q + 1]
      glow![offset + 2] = map.data[q + 2]
      glow![offset + 3] = 255
    }
    orm[offset] = 255
    orm[offset + 1] = byte(Math.max(0.06, rough))
    orm[offset + 2] = byte(s.metalness)
    orm[offset + 3] = 255
    function slope(map: ExportTexture, x: number, y: number, factor: number) {
      const n = map.offset(x, y)
      nx += factor * (map.data[n] / 127.5 - 1)
      ny += factor * (map.data[n + 1] / 127.5 - 1)
    }
    if (s.normalMap) slope(s.normalMap, mu, mv, 1)
    if (s.weaveNormalMap && !s.builtinWeave) slope(s.weaveNormalMap, wu, wv, relief)
    if (s.detailNormal) slope(s.detailNormal, u * s.detailTiling, v * s.detailTiling, s.detailNormalPower)
    if (s.baseWrinkleMap)
      slope(
        s.baseWrinkleMap,
        mu,
        mv,
        0.017 * s.wrinkleStrength * (1 - draw) * (s.stockingFolds ? 1 - smooth(lift, 0.001, 0.014) : 1),
      )
    if (s.wrinkleMap && !s.stockingFolds)
      slope(s.wrinkleMap, mu, mv, 0.017 * s.wrinkleStrength * smooth(compression, 0.023, 0.21))
    nx *= s.normalStrength
    ny *= s.normalStrength
    const scale = 0.5 / Math.sqrt(1 + nx * nx + ny * ny)
    normal[offset] = byte(0.5 + scale * (tx * nx - hand * ty * ny))
    normal[offset + 1] = byte(0.5 + scale * (ty * nx + hand * tx * ny))
    normal[offset + 2] = byte(0.5 + scale)
    normal[offset + 3] = 255
  }
  rasterKnit(atlas, size, [base, normal, orm, glow].filter(Boolean) as Uint8Array[], prepare, shade)
  return {base, normal, orm, glow}
}

export function bakeKnit(
  src: T.MeshStandardMaterial[],
  g: T.BufferGeometry,
  {name, shell, item, resolution}: BakeKnitOptions,
  texturePixels: (tex: T.Texture | null) => ExportTexture | null,
  maps: Set<T.DataTexture>,
): T.MeshStandardMaterial[] {
  const size = Math.max(128, Math.min(4096, Math.round(resolution || 2048)))
  // Leg, heel and toe share a single image. Read it back only once per bake.
  const images = new Map<T.Texture, ExportTexture | null>()
  function pixelsFor(tex: T.Texture | null): ExportTexture | null {
    if (!tex) return null
    if (!images.has(tex)) images.set(tex, texturePixels(tex))
    return images.get(tex)!
  }
  const regions = src.map(m => region(m, item, pixelsFor))
  const attrs = {...g.attributes},
    atlas = knitAtlas(g, shell, size)
  const data = pixels(size, atlas, attrs, regions, shell)
  function texture(label: string, rgba: Uint8Array, srgb = false): T.DataTexture {
    const t = new T.DataTexture(rgba, size, size)
    t.name = name + ' · ' + label
    if (srgb) t.colorSpace = T.SRGBColorSpace
    t.magFilter = T.LinearFilter
    t.minFilter = T.LinearMipMapLinearFilter
    t.generateMipmaps = true
    t.needsUpdate = true
    maps.add(t)
    return t
  }
  const map = texture('Color and coverage', data.base, true),
    normalMap = texture('Normal', data.normal)
  const roughnessMap = texture('Roughness and metallic', data.orm),
    emissiveMap = data.glow && texture('Emission', data.glow, true)
  return src.map((m, i) => {
    const out = new T.MeshStandardMaterial({
      name: m.name,
      side: m.side,
      transparent: true,
      depthWrite: false,
      map,
      normalMap,
      roughnessMap,
      metalnessMap: roughnessMap,
      metalness: 1,
      roughness: 1,
    })
    const s = regions[i]
    if (s.emissionMap) {
      out.emissiveMap = emissiveMap
      out.emissive.copy(s.emissionColor)
      out.emissiveIntensity = s.emissionPower
    }
    return out
  })
}
