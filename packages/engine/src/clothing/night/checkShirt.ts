import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  Quaternion,
  Vector3,
} from 'three'
import type {MeshStandardMaterial} from 'three'
import type {
  CheckShirtRegions,
  GridCell,
  GridPanel,
  NightBody,
  NightBuilder,
  NightCut,
  NightFrame,
  NightItem,
  SleeveBend,
  SurfacePoint,
} from '../../types/B17.ts'
import {grid, mix, smooth, bell, crease, settle, tape} from '../sand-finish.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {shoulderHeight} from '../jacket-builder.ts'
import {waistHeight} from '../pattern-fit.ts'

const {sin, cos, PI, abs} = Math
const flannel = (name: string, fit: Record<string, number> = {}) => ({
  name,
  fabric: 'woven',
  color: '#845e6a',
  fit,
  material: {roughness: 0.88, weaveTiling: 15, weaveContrast: 0.15, weaveNormalStrength: 0.62},
})
export const regions = {
  whole: flannel('Whole', {length: 100, ease: 0}),
  body: flannel('Shirttails'),
  sleeves: flannel('Sleeves', {length: 100, ease: 0}),
  cuffs: flannel('Barrel cuffs'),
  facing: flannel('Folded placket'),
  pocket: flannel('Bias pocket'),
  seams: {name: 'Topstitching', fabric: 'woven', color: '#402f38'},
  snaps: {
    name: 'Buttons',
    fabric: 'woven',
    color: '#282429',
    material: {roughness: 0.29, metalness: 0.31, weaveNormalStrength: 0.05, weaveContrast: 0},
  },
}

// Two repeats of a brushed 2/2 twill. The checks, nap and loose end fibres
// stay attached to pattern space including on the bias-cut breast pocket.
let cloth: DataTexture | null,
  nap: DataTexture | null,
  users = 0
const repeat = 71
function tile(n: number, data: Uint8Array, period: number): DataTexture {
  const tex = new DataTexture(data, n, n)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.magFilter = LinearFilter
  tex.minFilter = LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.repeat.setScalar(1000 / period)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function plaid() {
  const n = 512,
    data = new Uint8ClampedArray(n * n * 4)
  const grain = new Uint8ClampedArray(n * n * 4)
  const fibre = new Float32Array(n * n)
  let seed = 11431
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2147483648 - 1
  }
  const random = Float32Array.from(fibre, rand)
  const sample = (i: number, j: number) => random[(i & (n - 1)) + (j & (n - 1)) * n]
  function pile(i: number, j: number, k: number): number {
    const x = i / k,
      y = j / k,
      a = Math.floor(x),
      b = Math.floor(y),
      s = smooth(x - a)
    return mix(
      mix(sample(a * k, b * k), sample((a + 1) * k, b * k), s),
      mix(sample(a * k, (b + 1) * k), sample((a + 1) * k, (b + 1) * k), s),
      smooth(y - b),
    )
  }
  function yarn(i: number): number {
    const d = abs(((i + 256) % 256) - 128)
    if (d < 7) return 0.86
    if (d < 16) return 0.16
    if (d < 43) return 0.96
    if (d < 50) return 0.18
    if (d < 56) return 0.61
    return 0
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const index = n * j + i
      const cloud = pile(i, j, 32),
        slub = pile(i, j, 8),
        stray = sample(i, j)
      const hair = sample(i + 1, j - 1) * 0.5 + stray + 0.55 * sample(i - 1, j + 1)
      const x = i + cloud * 2 + hair * 0.62,
        y = j + slub * 0.9 + stray
      const dx = Math.floor(x * 0.5),
        dy = Math.floor(y * 0.5)
      const warp = yarn(x) + 0.055 * sample(dx, 1)
      const weft = yarn(y) + 0.055 * sample(dy, 5)
      const across = ((dx + dy) & 3) < 2
      const k = mix(warp, weft, across ? 0.25 : 0.75)
      const thread = cos(PI * (across ? x : y))
      const tint = 11 * cloud + 21 * slub + 19 * hair + 8 * thread + 15 * pile(i, j, 4)
      data[4 * index] = mix(63, 238, k) + tint
      data[4 * index + 1] = mix(83, 240, k) + tint + 3 * cloud
      data[4 * index + 2] = mix(75, 238, k) + tint - 3 * slub
      data[4 * index + 3] = 255
      fibre[index] = 0.32 * thread + 0.42 * stray + 0.58 * hair + 2.6 * slub + 2.9 * cloud + 1.2 * pile(i, j, 4)
    }
  const h = (x: number, y: number) => fibre[(x & (n - 1)) + n * (y & (n - 1))]
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const index = 4 * (i + j * n)
      grain[index] = 128 + 31 * (h(i - 1, j) - h(i + 1, j))
      grain[index + 1] = 128 + 31 * (h(i, j - 1) - h(i, j + 1))
      grain[index + 2] = 128 + 18 * h(i, j)
      grain[index + 3] = 128 + 59 * sample(i, j) + 34 * pile(i, j, 8)
    }
  cloth = tile(n, new Uint8Array(data.buffer), repeat * 2)
  cloth.colorSpace = SRGBColorSpace
  nap = tile(n, new Uint8Array(grain.buffer), repeat * 2)
}

export function finish(material: MeshStandardMaterial, region: string): void {
  if (region === 'seams' || region === 'snaps') return
  if (!cloth) plaid()
  material.map = cloth
  const standard = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '-brushed-flannel'
  material.onBeforeCompile = (shader, renderer) => {
    standard.call(material, shader, renderer)
    shader.uniforms.flannelGrain = {value: nap}
    shader.fragmentShader =
      'uniform sampler2D flannelGrain;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `if(!g_colorMapSet){
        #include <map_fragment>
      }`,
        )
        .replace(
          'normal=clothUnit(yarnBasis',
          `if(g_kind==FAB_WOVEN){
        vec4 nap=texture2D(flannelGrain,clothUV*${1000 / (repeat * 2)});
        if(!g_normalMapSet&&!g_weaveNormalMapSet)slope+=.67*relieved*(nap.rg-.5);
        if(!g_roughnessMapSet)roughnessFactor+=.22*(nap.b-.5);
        float fuzz=.69+.35*nap.a+.54*nap.b;
        diffuseColor.rgb+=fuzz*(.005+.084*sqrt(diffuseColor.rgb))*pow(grazing,2.4);
      }
      normal=clothUnit(yarnBasis`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
        if(g_kind==FAB_WOVEN)material.specularColor*=.47;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `// The inside of a heavy shirt sees less of the surrounding sky.
        if(!gl_FrontFacing&&g_diagnostic==0)outgoingLight*=.17;
        #include <opaque_fragment>`,
        )
  }
  users++
  const release = () => {
    material.removeEventListener('dispose', release)
    if (!--users) {
      cloth!.dispose()
      nap!.dispose()
      cloth = nap = null
    }
  }
  material.addEventListener('dispose', release)
}

// Tension runs diagonally up from the underarm. The displaced fold
// and the shaded hollow immediately inside it follow the same curve.
function armpit(u: number, v: number, front: boolean, sign: number): number {
  const a = u * PI
  return (
    v * 300 + sign * 4 - (34 + 5 * sign) * (1 - cos(a)) + 4 * sin(2 * a + v * 16) + sign * 4 * sin(a) * (front ? 1 : -1)
  )
}

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const joint = (name: string) => new Vector3().fromArray(frame.joints, body.jointNames.indexOf(name) * 3)
  const mm = (joint('neck_01').y - b.waist) / 329
  const {whole, sleeves} = item.regions as unknown as CheckShirtRegions
  const extra = whole.fit.ease * 0.36,
    drop = 2.4 * (whole.fit.length - 100)
  const crown = shoulderHeight(body, frame, b.waist, mm) + 0.4
  // A fitted rig can have asymmetric shoulder pivots. The centre-back
  // course belongs to both halves and needs a single waist-relative origin.
  const mid = joint('upperarm_l').lerp(joint('upperarm_r'), 0.5)
  const panels: GridPanel[] = [],
    details: (() => void)[] = []
  const low = 60,
    cap = 32,
    frontCols = 24,
    backCols = 60
  const at = (x: number, h: number, z: number) => new Vector3(x * mm, b.waist + h * mm, z * mm)
  const shade = (v: GridCell, d: number) => {
    b.occlusion[v.id] = Math.min(0.8, b.occlusion[v.id] + d)
  }
  const uv = (v: GridCell, u: number, w: number) => {
    b.uv[2 * v.id] = u * 0.001
    b.uv[2 * v.id + 1] = w * 0.001
  }
  for (const sign of [-1, 1]) {
    const suffix = sign > 0 ? '_l' : '_r'
    const arm = joint('upperarm' + suffix),
      elbow = joint('lowerarm' + suffix),
      wrist = joint('hand' + suffix)
    const neck = (sign * arm.x) / mm + 11,
      ah = (arm.y - b.waist) / mm - 111
    const width = neck + 96 + extra * 0.4,
      baseZ = arm.z / mm - 20
    const tip = Math.max(width + 100, (sign * wrist.x) / mm + 24 + (sleeves.fit.length - 100) * 1.85)
    const join = tip - 58
    for (const front of [true, false]) {
      const side = front ? sign : -sign,
        n = front ? frontCols : backCols
      // The two fronts hang away from the torso. Only the last part of the
      // back yoke meets the fronts. Its free centre edge falls below the neck.
      const torso = grid(
        b,
        'body',
        n,
        low + cap,
        (u: number, v: number, i: number, j: number) => {
          const a = u * PI * 0.5,
            r = sin(a),
            edge = cos(a)
          const blend = front ? 1 : smooth(u * 2)
          const under = mix((mid.y - b.waist) / mm - 111, ah, blend)
          const rear = mix(mid.z / mm - 20, baseZ, blend)
          const h0 = -211 - drop - (front ? 50 * edge ** 1.21 : 91 * (1 - bell(edge / 0.84)))
          const lower = 1 - Math.min(j / low, 1),
            t = Math.max(0, (j - low) / cap)
          const h = mix(h0, under, 1 - lower) + lower * edge * 3 * sin(u * 9 + sign) * (front ? 1 : smooth(u * 6))
          // A cotton shirt hanging from two shoulders clears the ribcage and
          // turns around the seat. The sides taper just above the arched vent.
          const seat = bell((h + 190) / 122),
            waist = bell((h - 9) / 95)
          const span = width + extra * 0.6 * lower + 11 * seat - 8 * waist + 10 * lower + sign * 2 * lower
          // A lengthened front has to pass around a wider arc of the slip.
          const release = smooth(drop / 34) * smooth((-h - 187) / 107)
          const opening =
            neck + 14 + 4 * smooth((-h - 60) / 150) + 2 * sin(h * 0.014 + sign * 0.38) + extra * 0.33 + 16 * release
          const arch = smooth((-h - 158) / 67) * bell(edge / 0.38)
          // As the lapel unrolls it turns away from the opening, towards the
          // armpit. Keep the fold shallow at the hem where it rests on the slip.
          const bias = front ? bell((h - 10) / 130) : 0
          const draw = sin(PI * Math.min(1, u / 0.52))
          const x =
            (front ? mix(opening, span, r - 0.226 * bias * draw) : span * r - 36 * smooth(lower) * r * edge) -
            5.5 * arch * r
          const z =
            rear +
            (26 * bell(u / 0.43) * edge - 24 * draw) * bias +
            edge *
              (front
                ? 59 + 32 * seat + 5 * smooth((-h - 170) / 90) + extra + 18 * release
                : -83 - 43 * seat + 10 * waist - extra - 20 * smooth((-h - 207) / 87))
          if (!t) return at(sign * x, h, z)
          const p = front ? u : (i - (backCols - frontCols)) / frontCols
          const turn = Math.max(0, p)
          const back = Math.min(1, i / (backCols - frontCols))
          const up = front ? 1 : smooth(back)
          const tx = (front ? neck : neck * back) + turn * (width - neck - 24) + 10 * up * (1 - turn)
          const ty = mix(under + 58, crown, up) - 26 * turn
          const arc = 94 * (1 - back ** 3) - 11 * (1 - smooth((back - 0.19) / 0.19))
          const tz = rear + 13 * up - (front ? 0 : arc)
          const rim = front ? 1 : smooth((back - 0.65) / 0.35)
          // The straight front continues past the underarm. Ease into the
          // sleeve head only at the outside so the pocket stays on grain.
          const armhole = front ? smooth((turn - 0.49) / 0.51) : rim
          const lift = mix(front ? t + t * t * (1 - t) : t, 0.5 - 0.5 * cos(PI * t), armhole)
          const puff = (front ? 1 : -1) * (62 + extra * 0.42) * sin(PI * t) * rim * (front ? 0.52 + 0.48 * turn : 1)
          const relaxed = mix(z, tz, smooth(t)) + (29 + 3 * turn) * sin(PI * t) ** 2
          const depth = mix(z, tz, t) + puff
          return at(sign * mix(x, tx, t), mix(h, ty, lift), front ? mix(relaxed, depth, armhole) : depth)
        },
        side < 0,
      ) as unknown as GridPanel
      torso.fold = (u, v, p) => {
        const h = (p.y - b.waist) / mm
        const shift = sin(h * 0.013 + sign + u * 3) * 4 + sign * 3
        const fall = front ? u * 143 : 347 * (u - 1)
        const s = front ? 1 : -1
        const grain = fall * s + shift + 3.5 * sin(h * 0.017 + u * 8 - sign)
        const gather = bell((h - 164) / 109)
        // Deep channels start where the sleeve and yoke pull on the bias.
        // Preserve the outer fold in profile. Let its depth ebb at the waist.
        const shoulder = crease((grain - 41 + 0.11 * (h - 153)) / 13)
        const sideFold = crease((grain - 101 + 0.08 * h) / 24)
        const channel = crease((grain - 66 - 0.025 * h) / 20)
        const tails = crease((grain - 27 - 0.06 * h) / 14)
        const pinch = sin(u * 27 + sign + h * 0.051 + cos(12 * u))
        const rear = front
          ? 0
          : 5.4 * cos(fall * 0.064 + shift * 0.07 + sin(h * 0.016)) + 4 * crease((grain - 175 - 0.18 * h) / 25)
        const breast = front ? 0.65 * bell((h - 150) / 75) * smooth(u * 4) : 0
        const edgeDrape =
          smooth((1 - u) * 6) *
          (1 - 0.56 * gather * smooth((u - 0.55) / 0.32)) *
          (front ? smooth((u - 0.18) / 0.25) : 1)
        const hang = 0.45 + 0.55 * smooth(v / 0.21)
        return (
          smooth((1 - v) * 13) *
          edgeDrape *
          hang *
          (front ? 1 - breast : smooth(u * 7)) *
          ((5 + 12 * gather) * shoulder +
            (6 + 5 * gather) * sideFold +
            (7 + 9 * bell((h + 6) / 156)) * channel +
            (front ? 3 : 4) * tails +
            rear +
            0.72 * pinch +
            gather * 4.3 * crease((h + sign * 5 + u * 82 - 210) / 19))
        )
      }
      panels.push(torso)
      const rows = 90
      const sleeve = grid(
        b,
        'sleeves',
        cap,
        rows,
        (u: number, v: number, i: number, j: number) => {
          const root = torso[low + i][n].p
          if (!j) return root.clone()
          const a = u * PI,
            c = -cos(a),
            s = sin(a)
          const x = mix((sign * root.x) / mm, join, v)
          const progress = (x - (sign * arm.x) / mm) / ((sign * (wrist.x - arm.x)) / mm)
          const center = arm
            .clone()
            .lerp(elbow, Math.min(1, 2 * progress))
            .lerp(wrist, Math.max(0, 2 * progress - 1))
          const slack = extra * 0.3 + sleeves.fit.ease * 0.32
          const end = smooth((v - 0.8) / 0.2)
          const radius = mix(65 - 16 * v + slack + (9 + sign) * bell((v - 0.83 + 0.016 * sign) / 0.12), 36, end)
          const drape = 29 - 20 * v + 3 * bell((v - 0.62) / 0.25)
          const y = center.y + mm * (radius * c - mix(drape, 10, end))
          const z = center.z + (front ? 1 : -1) * mm * (radius - 8 + 7 * end) * s
          const t = smooth(v / 0.27)
          return new Vector3(sign * x * mm, mix(root.y, y, t), mix(root.z, z, t))
        },
        side > 0,
      ) as unknown as GridPanel
      sleeve.fold = (u, v) => {
        const a = u * PI,
          c = cos(a),
          s = sin(a) * (front ? 1 : -1)
        const x = v * 300 + sign * 4
        const pull = armpit(u, v, front, sign)
        const elbow = x + (26 + 9 * sign) * c + 11 * sin(a * 2 + v * 5) + s * sign * 11
        const gathers = x - (11 - 7 * sign) * c + 7 * sin(2 * a + v * 11) + 10 * sign * s
        const channel = 22 * crease((pull + 5) / 12) + 10 * crease((pull - 21) / 10)
        const crimp = 8 * crease((elbow - 114) / 14) + 4 * crease((elbow - 134) / 10)
        const pleat =
          3 * crease((gathers - 219) / 17) +
          6 * crease((gathers - 249) / 13) +
          5.5 * crease((gathers - 269) / 10) +
          4 * sin(6 * a + v * 5) * bell((v - 0.8) / 0.25)
        const dart = 6 * crease((x - 34 * c + 6 * s + 4 * sin(5 * a + sign) - 68) / 11) * bell((x - 53) / 56)
        const ease = 4 * crease((x - 27 * c + 8 * sin(5 * a) - 167) / 18)
        return (
          smooth(v * 19) *
          smooth((1 - v) * 17) *
          (0.24 + 0.76 * smooth(u / 0.51)) *
          ((channel + crimp + dart + ease) * (0.47 + 0.53 * abs(s)) + pleat + 1.35 * sin(9 * a + sin(5 * a + v * 30)))
        )
      }
      panels.push(sleeve)
      const cuff = grid(
        b,
        'cuffs',
        cap,
        10,
        (u: number, v: number, i: number) => {
          const root = sleeve[rows][i].p
          const c = cos(u * PI),
            s = sin(u * PI) * (front ? 1 : -1)
          const a = (front ? 1 : -1) * u * PI
          const scallop = 2.4 * sin(3 * a + sign * 0.76) + 1.7 * cos(4 * a + 0.34)
          // The extended cuff rolls over the thumb side of the palm. Room
          // here keeps individual hand contacts from denting the fore edge.
          const thumb = front ? 16 * bell((u - 0.44) / 0.3) : 0
          const edge = new Vector3(
            sign * (tip - 4 * c + 2 * s + 1.5 * sin(3 * a)) * mm,
            wrist.y - (8 + (34 + scallop) * c) * mm,
            wrist.z + (36 + thumb + scallop) * mm * s,
          )
          edge.y += c * mm * (1.8 * sin(v * PI) + 0.78 * sin(4 * u * PI + sign))
          edge.z -= s * mm * (sin(v * PI) + 0.52 * sin(7 * u * PI + v))
          return root.clone().lerp(edge, v)
        },
        side > 0,
      ) as unknown as GridPanel
      cuff.fold = (u, v) =>
        smooth(v * 6) *
        (2.6 * crease((v - 0.82) / 0.19) + 2 * crease((v - 0.13) / 0.16) + sin(4 * u * PI + 3 * v + sign) * sin(PI * v))
      panels.push(cuff)
      details.push(() => {
        // Take the grain from the pattern below the armhole. Repeating the
        // stripe by vertex number would pinch it along the curved side seam.
        const widthAlong = (row: GridCell[]) => {
          let length = 0
          return row.map((k, i) => (i ? (length += k.p.distanceTo(row[i - 1].p) / mm) : 0))
        }
        const upper = widthAlong(torso[low - 5]),
          lower = widthAlong(torso[8])
        for (const [j, row] of torso.entries())
          for (const [i, k] of row.entries()) {
            const u = i / n,
              h = (k.p.y - b.waist) / mm
            const cross = mix(upper[i], lower[i], smooth((70 - h) / 290))
            const slope = (front ? -1 : 1) * cross * 0.052 + 7 * sin(4 * u + sign + h * 0.011) * u
            uv(k, cross + (front ? 14 : 0), h + slope + 47 * smooth((j - low - 17) / 15) * u)
            const armShade = front ? 0.58 * smooth(u) : 0.86 * smooth((u - 0.18) / 0.27)
            const foldShade = front ? 0.62 * bell((u - 0.25 - 0.00042 * h) / 0.139) * bell((h - 90) / 164) : 0
            shade(k, armShade * bell((h - 146) / 83) + foldShade + 0.22 * bell(j / 1.4) + 0.29 * bell((i - n) / 1.7))
          }
        for (const [j, row] of sleeve.entries())
          for (const [i, k] of row.entries()) {
            const t = j / rows,
              u = i / cap
            const turn = 7 * sin(2 * u + t * 4) - 13 * bell((t - 0.38) / 0.34) * cos(u * PI)
            uv(
              k,
              (187 - 42 * smooth((t - 0.46) / 0.54)) * u + turn,
              t * 300 +
                6 * sin(u * 5 + sign + t * 9) +
                3 * sin(u * 2 + t * 18) +
                11 * cos(u * PI) * bell((t - 0.19) / 0.24),
            )
            const pull = armpit(u, t, front, sign)
            shade(
              k,
              (0.34 + 0.64 * bell(j / 24)) * (1 - smooth(i / 27)) +
                0.69 * bell((pull - 9) / 8) * smooth(j / 4) +
                0.39 * bell(j / 2) +
                0.31 * bell((j - rows) / 2.8),
            )
          }
        for (const [j, row] of cuff.entries())
          for (const [i, k] of row.entries()) {
            uv(k, (114 * i) / cap + 15, 5.56 * j + 9 + 2 * cos((i * PI) / cap))
            shade(k, 0.43 * bell(j / 1.4) + 0.21 * bell((10 - j) / 1.5))
          }
        turnHem(b, torso, false, 4.2)
        tape(b, 'seams', sleeve[0], 2, -side, false)
        tape(b, 'seams', sleeve[rows], 2, side, false)
        turnHem(b, cuff, true, 3.4)
        if (!front) button(b, cuff[5][13].p, cuff[5][13].normal, 0.0056)
        if (front) placket(b, torso, sign, uv)
        else {
          const edge = torso.at(-1)!.slice(0, backCols - frontCols + 1)
          const collar = grid(
            b,
            'facing',
            backCols - frontCols,
            6,
            (u: number, v: number, i: number, j: number) => {
              const k = torso[low + cap - j][i]
              return k.p.clone().addScaledVector(k.normal, 0.001 + sin(PI * v) * 0.004)
            },
            side > 0,
          ) as unknown as GridPanel
          for (const [j, row] of collar.entries()) for (const [i, k] of row.entries()) uv(k, 6.4 * i, 6 * j)
          tape(b, 'seams', edge, 2, side, false, 1)
        }
      })
    }
  }
  settle(b, panels, bodyColliders(body, frame)[0].tree, 0.006)
  for (const detail of details) detail()
}

// Run a continuous return around open cuts. The original edge is the
// outside tangency. The rest of the turn catches the light in profile.
function turnHem(b: NightBuilder, panel: GridPanel, end: boolean, width: number): void {
  const row = (end ? panel.at(-1) : panel[0])!
  const next = (end ? panel.at(-2) : panel[1])!
  const profile = [
    [0, 0],
    [-0.56, -0.19],
    [-0.96, -0.87],
    [-0.84, -1.55],
    [-0.23, -2.1],
    [0.69, -2.26],
    [width, -1.8],
  ]
  const rim = grid(
    b,
    b.regions[row[0].id],
    row.length - 1,
    profile.length - 1,
    (u: number, v: number, i: number, j: number) => {
      const {p, normal} = row[i],
        [run, h] = profile[j]
      const inside = next[i].p.clone().sub(p).normalize()
      return p
        .clone()
        .addScaledVector(inside, 0.001 * run)
        .addScaledVector(normal, 0.001 * h)
    },
    end ? panel.flip : !panel.flip,
  ) as unknown as GridPanel
  const stitch: SurfacePoint[] = []
  for (const [i, k] of row.entries()) {
    const p = next[i].p.clone().sub(k.p)
    const f = (0.001 * width) / Math.max(0.0002, p.length())
    stitch.push({p: p.multiplyScalar(f).add(k.p), normal: k.normal})
    for (const [j, line] of rim.entries()) {
      const id = line[i].id
      b.occlusion[id] = 0.09 + 0.41 * (j / 6) ** 2
      for (let axis = 0; axis < 2; axis++) {
        const start = b.uv[2 * k.id + axis],
          finish = b.uv[2 * next[i].id + axis]
        b.uv[2 * id + axis] = mix(start, finish, (-f * j) / 6)
      }
    }
  }
  tape(b, 'seams', stitch, 0.81, 1, false, -0.22)
}

// A four-hole button with a shallow polished lip and dark thread
// bridging the recessed wells. Anchor each one in the local stitch frame.
function button(b: NightBuilder, p: Vector3, normal: Vector3, radius: number): void {
  const right = new Vector3(1, 0, 0)
  if (abs(normal.x) > 0.82) right.set(0, 1, 0)
  const up = normal.clone().cross(right).normalize()
  right.crossVectors(up, normal)
  const local = (x: number, y: number, z: number) =>
    p
      .clone()
      .addScaledVector(right, x * radius)
      .addScaledVector(up, y * radius)
      .addScaledVector(normal, z * radius)
  const rim = [
    [0.61, 0.01],
    [0.88, 0.06],
    [0.97, 0.11],
    [1, 0.2],
    [0.997, 0.35],
    [0.95, 0.42],
    [0.87, 0.46],
    [0.81, 0.45],
    [0.78, 0.42],
    [0.74, 0.29],
    [0.67, 0.26],
    [0.12, 0.24],
    [0.01, 0.24],
  ]
  const cap = grid(b, 'snaps', 24, rim.length - 1, (u: number, v: number, i: number, j: number) => {
    const [r, h] = rim[j]
    return local(r * cos(u * PI * 2), r * sin(u * PI * 2), h)
  }) as unknown as GridPanel
  for (const [j, row] of cap.entries()) for (const k of row) b.occlusion[k.id] = j <= 1 ? 0.66 : j >= 9 ? 0.28 : 0
  for (const side of [-1, 1]) {
    const x = 0.25 * side
    for (const y of [-0.25, 0.25]) {
      const hole = grid(b, 'snaps', 8, 2, (u: number, v: number) => {
        const r = 0.143 * (1 - 0.98 * v)
        return local(x + r * cos(2 * u * PI), y + r * sin(2 * u * PI), 0.26 + 0.065 * sin(PI * v))
      }) as unknown as GridPanel
      for (const [j, row] of hole.entries()) for (const k of row) b.occlusion[k.id] = j === 0 ? 0.16 : 0.98
    }
    grid(b, 'seams', 6, 5, (u: number, v: number) => {
      const a = 2 * u * PI
      return local(x + 0.057 * cos(a), 0.5 * v - 0.25, 0.262 + 0.154 * sin(v * PI) + 0.057 * sin(a))
    })
  }
}

// Form the facing directly over the shaped front rather than offsetting a
// flat strip. Its outer edge rolls over a narrow fold of the self fabric.
function placket(
  b: NightBuilder,
  panel: GridPanel,
  sign: number,
  uv: (v: GridCell, u: number, w: number) => void,
): void {
  const m = panel.length - 1
  const turn = [-1.7, -1.1, 0.18, 1.2, 1.8, 2.1, 2.2, 2.1, 2.2, 2.3, 2.1, 1.8, 1.1, -0.2]
  const across = [0, -0.15, -0.21, -0.14, 0, 0.53, 1.54, 2.53, 3.54, 4.52, 5.35, 5.69, 5.84, 5.89]
  const normals: Vector3[][] = []
  const facing = grid(
    b,
    'facing',
    turn.length - 1,
    m,
    (u: number, v: number, i: number, j: number) => {
      const roll = smooth((j - 13) / 52) * (1 - smooth((j - 82) / 10))
      const w = across[i] * (0.86 + 1.34 * smooth((j - 46) / 40))
      const a = Math.max(0, Math.floor(w)),
        s = w - a,
        k = panel[j][a],
        q = panel[j][a + 1]
      const normal = k.normal.clone().lerp(q.normal, s).normalize()
      // The lapel is doubled over a stay. Blend its normal over the full
      // width of the stay so a crinkle underneath cannot invert its edge.
      const stay = panel[j][0].normal.clone().lerp(panel[j][6].normal, 0.5).normalize()
      normal.lerp(stay, 0.83).normalize()
      const p = k.p.clone().lerp(q.p, s)
      const lift = turn[i] + (12 + 2 * sin(j * 0.13 + sign)) * roll * sin(PI * u)
      if (!i) normals.push([])
      normals[j][i] = normal
      return p.addScaledVector(normal, lift * 0.001)
    },
    sign < 0,
  ) as unknown as GridPanel
  for (const [j, row] of facing.entries())
    for (const [i, k] of row.entries()) {
      uv(k, across[i] * 5.6 + 2, 12 + b.uv[panel[j][0].id * 2 + 1] * 1000 + smooth((j - 56) / 36) * 57)
      b.occlusion[k.id] = i === 0 || i === 13 ? 0.65 : i <= 2 ? 0.25 : 0.045
    }
  for (const [j, row] of panel.entries())
    for (let i = 0; i < 10; i++) {
      const roll = smooth((j - 17) / 34)
      const x = i - (5.2 + 5.4 * smooth((j - 46) / 40))
      b.occlusion[row[i].id] = Math.min(0.95, b.occlusion[row[i].id] + (0.68 + 0.28 * roll) * bell(x / 2.5))
    }
  for (const i of [5, 11]) {
    const edge = facing.map((row, j) => ({p: row[i].p, normal: normals[j][i]}))
    tape(b, 'seams', edge, 0.86, sign, false, -0.12)
  }
  for (const j of [16, 28, 40, 52, 64]) {
    const k = facing[j][7],
      normal = normals[j][7]
    if (sign > 0) button(b, k.p, normal, 0.0055)
    else {
      const slit = facing.slice(j - 1, j + 2).map((r, i) => ({p: r[7].p, normal: normals[j - 1 + i][7]}))
      tape(b, 'seams', slit, 1.72, -1, false, -0.19)
    }
    for (let y = j - 1; y <= j + 1; y++)
      for (let i = 6; i <= 8; i++) {
        b.occlusion[facing[y][i].id] += 0.48 * bell(y - j) * bell((i - 7) / 1.28)
      }
  }
  if (sign < 0) return
  // The pocket wraps partly under the sleeve. Pin down the three sewn
  // edges, but turn the mouth out and crease it where the lip doubles.
  const pocket = grid(b, 'pocket', 12, 16, (u: number, v: number, i: number, j: number) => {
    const row = 52 + j - 1.6 * (1 - abs(2 * u - 1)) * smooth(1 - v)
    const index = Math.floor(row)
    const k = panel[index][6 + i],
      q = panel[index + 1][6 + i]
    const lift = 0.00185 + 0.0032 * v * sin(u * PI) + 0.0017 * bell((v - 0.91) / 0.08)
    const p = k.p.clone().lerp(q.p, row - index)
    const n = k.normal
      .clone()
      .lerp(q.normal, row - index)
      .normalize()
    b.occlusion[k.id] = Math.max(b.occlusion[k.id], 0.58)
    return p.addScaledVector(n, lift)
  }) as unknown as GridPanel
  for (const [j, row] of pocket.entries())
    for (const [i, k] of row.entries()) {
      uv(k, (i + j) * 4.5 + 20, (i - j) * 4.5)
      b.occlusion[k.id] = 0.025 + 0.16 * bell((j - 15) / 0.91) + 0.13 * bell(j / 1.5)
      k.normal = panel[52 + j][6 + i].normal
    }
  turnHem(b, pocket, true, 3.8)
  for (const row of [pocket[0], pocket[14]]) tape(b, 'seams', row, 0.97, 1, false, -0.18)
  for (const i of [0, 12])
    tape(
      b,
      'seams',
      pocket.map(row => row[i]),
      0.84,
      1,
      false,
      -0.21,
    )
}

// With the arms down the loose shirttail is caught between sleeve and dress.
// The armpit must compress into that channel rather than following the
// nearest upper arm triangle around to the opposite side of the sleeve.
export function pose(
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
  item: NightItem,
): void {
  const joint = (f: NightFrame, name: string) => new Vector3().fromArray(f.joints, body.jointNames.indexOf(name) * 3)
  const spine = joint(ref, 'spine_03')
  const pivot = joint(frame, 'spine_03')
  const q = body.jointNames.indexOf('spine_03') * 4
  const orientation = new Quaternion()
    .fromArray(frame.rotations, q)
    .multiply(new Quaternion().fromArray(ref.rotations, q).invert())
  const inverse = orientation.clone().invert()
  const local = (p: Vector3) => p.sub(pivot).applyQuaternion(inverse).add(spine)
  const waist = waistHeight(ref)
  const mm = (joint(ref, 'neck_01').y - waist) / 329
  const top = local(joint(frame, 'spine_05')).sub(joint(ref, 'spine_05'))
  // When the forearm folds back against the upper arm the two rigid
  // bindings cross. Sweep the sleeve round both limbs from the inside
  // of the elbow bend. The compressed inner arc is shorter than the
  // outside which passes around the elbow cap.
  const bendFor = (sign: number, suffix: string, upper: Vector3, elbow: Vector3): SleeveBend | null => {
    const wrist = local(joint(frame, 'hand' + suffix))
    const from = elbow.clone().sub(upper).normalize()
    const to = wrist.sub(elbow).normalize()
    const half = Math.acos(Math.max(-1, Math.min(1, from.dot(to)))) * 0.5
    const amount = smooth((half - 0.81) / 0.22)
    if (!amount) return null
    const inward = to.clone().sub(from).normalize()
    const along = to.clone().add(from).normalize()
    const normal = inward.clone().cross(along)
    const origin = joint(ref, 'lowerarm' + suffix)
    const angle = (bone: string, t: number) => {
      const n = 4 * body.jointNames.indexOf(bone + suffix)
      const up = new Vector3(0, 1, 0)
        .applyQuaternion(new Quaternion().fromArray(ref.rotations, n).invert())
        .applyQuaternion(new Quaternion().fromArray(frame.rotations, n))
        .applyQuaternion(inverse)
      return Math.atan2(up.dot(normal), sin(t) * up.dot(along) - cos(t) * up.dot(inward))
    }
    const initial = angle('upperarm', -half),
      change = angle('lowerarm', half) - initial
    const twist = Math.atan2(sin(change), cos(change))
    const target = new Vector3()
    const curl = (p: Vector3, x: number, h: number, z: number): void => {
      const weight = amount * smooth((x - 257) / 40) * smooth((h - 136) / 41) * smooth((553 - x) / 51)
      if (!weight) return
      const axis = x - (sign * origin.x) / mm
      const t = Math.max(-1, Math.min(1, axis / 121))
      const a = half * t * (0.58 + 0.42 * t * t)
      const phase =
        initial + twist * smooth((t + 1) * 0.5) + sign * Math.atan2(z - origin.z / mm, h - (origin.y - waist) / mm + 22)
      const radius = 55 + 5 * cos(phase) + 2.6 * sin(3 * phase + 0.12 * axis)
      const offset = radius * cos(phase)
      const focus = 48 / Math.max(0.22, cos(half))
      const arc = half - abs(a)
      let r = (focus * cos(half) + offset) / cos(arc)
      if (offset > 0 && focus * sin(half) < r * sin(arc))
        r = focus * cos(a) + Math.sqrt(Math.max(0, offset * offset - (focus * sin(a)) ** 2))
      const extension = axis - t * 121
      target
        .copy(elbow)
        .addScaledVector(inward, mm * (focus - r * cos(a) + extension * sin(a)))
        .addScaledVector(along, mm * (r * sin(a) + extension * cos(a)))
        .addScaledVector(normal, mm * radius * sin(phase))
      p.lerp(target, weight)
    }
    curl.amount = amount
    return curl
  }
  const sideFor = (sign: number) => {
    const suffix = sign > 0 ? '_l' : '_r'
    const upper = local(joint(frame, 'upperarm' + suffix))
    const elbow = local(joint(frame, 'lowerarm' + suffix))
    const adduction = smooth(((upper.y - elbow.y) / upper.distanceTo(elbow) - 0.56) / 0.41)
    const shoulder = joint(ref, 'upperarm' + suffix)
    const span = (sign * shoulder.x) / mm + 107 + (item.regions.whole.fit.ease as number) * 0.144
    return {adduction, span, bend: bendFor(sign, suffix, upper, elbow), under: (shoulder.y - waist) / mm - 111}
  }
  const left = sideFor(1),
    right = sideFor(-1)
  // A bent lap pushes the fronts apart. Follow the heading of the hips
  // under the waist and the centre of the ribcage higher up, without
  // twisting the shirt hem round either thigh.
  const pelvis = joint(frame, 'pelvis'),
    start = joint(ref, 'pelvis')
  const axes = joint(frame, 'thigh_l').sub(joint(frame, 'thigh_r'))
  const length = Math.hypot(axes.x, axes.z) || 1
  const ux = axes.x / length,
    uz = axes.z / length
  const knee = (suffix: string) => joint(frame, 'calf_' + suffix).sub(joint(frame, 'thigh_' + suffix))
  const l = knee('l'),
    r = knee('r')
  const forward = (v: Vector3) => (ux * v.z - uz * v.x) / mm
  const across = (v: Vector3) => (ux * v.x + uz * v.z) / mm
  const flex = smooth((Math.min(forward(l), forward(r)) - 80) / 220)
  if (!(left.adduction || right.adduction || left.bend || right.bend || flex)) return
  const advance = smooth((Math.max(forward(l), forward(r)) - 34) / 140) * (1 - flex)
  const seated = flex * smooth((194 + Math.min(l.y, r.y) / mm) / 156)
  const kneeShift = (across(l) + across(r)) * 0.5
  const chest = joint(frame, 'spine_05').sub(pelvis)
  const high = joint(ref, 'spine_05').sub(start)
  const chestX = across(chest) - high.x / mm,
    chestZ = forward(chest) - high.z / mm
  const lap = new Vector3()
  const rest = cut.positions,
    point = new Vector3()
  const ease = 1 + 0.004 * (item.regions.whole.fit.ease as number)
  for (let i = 0; i < positions.length; i += 3) {
    const sign = rest[i] < 0 ? -1 : 1
    const {adduction, span, under, bend} = sign > 0 ? left : right
    if (!(adduction || bend || flex)) continue
    const x = (sign * rest[i]) / mm,
      h = (rest[i + 1] - waist) / mm,
      z = rest[i + 2] / mm
    const hip = smooth((30 - h) / 270)
    local(point.fromArray(positions, i))
    const flare = smooth(((item.regions.whole.fit.length as number) - 100) / 15) * smooth((-h - 175) / 72)
    const press = bell((h - 105) / 76) * smooth((x - span + 40) / 33)
    const curl = bend?.amount || 0
    const radius = (163 + 56 * hip + 20 * flare - (17 + 9 * curl) * press) * ease
    const arm = smooth((x - span + 12) / 12) * smooth((h - under + 18 - 8 * curl) / 18)
    const slide = smooth((h + 27) / 210)
    const shift = top.x * slide
    const side = (x * radius) / (span + 31 * smooth((under - h) / 390))
    const y = point.y
    const inner = (sign * (point.x - shift)) / mm
    const floor = 155 + 53 * smooth((50 - (y - waist) / mm) / 270)
    const target = sign * mm * (side + 8 * bell((x - span + 39) / 43) * bell((h - 161) / 76)) + shift
    const close = adduction * (1 - smooth((h - under + 5) / 151)) * (1 - arm) * smooth(x / 110)
    point.x = mix(point.x, target, close)
    point.y = mix(y, rest[i + 1] + top.y * slide, close)
    // Dropped arms move the open edges toward the chest. Let them rotate
    // forward together, keeping space for an underlayer and the seat.
    const spread = 1 - 0.91 * smooth((x - span + 79) / 78) * smooth((h + 10) / 100)
    const wrap = (68 - 16 * hip + 29 * smooth((h - 76) / 56) + 6 * bell((h - 10) / 64)) * smooth((z + 6) / 52) * spread
    const room = (24 * hip + 9 * bell((h - 222) / 40)) * smooth(-z / 105)
    const step = (32 + 52 * advance) * smooth((-h - 126) / 113) * smooth((z + 25) / 61)
    point.z = mix(point.z, rest[i + 2] + top.z * slide + mm * (wrap - room + step), close)
    // Release the inner sleeve when the hand crosses in front of the body.
    const contact = smooth((inner + 12) / 84) * smooth((176 - Math.abs(point.z / mm)) / 74)
    point.x += sign * mm * adduction * arm * contact * Math.max(0, floor - inner)
    if (bend) bend(point, x, h, z)
    point.sub(spine).applyQuaternion(orientation).add(pivot)
    if (flex) {
      const pull = flex * (1 - arm) * (1 - smooth((h - 94) / 124)) * (1 - seated * smooth((h + 145) / 142))
      if (pull) {
        const opening = smooth((z + 20) / 65),
          drop = smooth((-h + 25) / 265)
        const upper = smooth((h + 130) / 314)
        const drift = seated * kneeShift * drop * 0.36
        const width = 0.94 - 0.208 * upper - 0.036 * seated + 0.117 * drop
        const dx = chestX * upper + drift + sign * (width * x + opening * (17 + drop * 20)) - start.x / mm
        const dz =
          z - start.z / mm + chestZ * upper + opening * (drop * 43 + 26 - 24 * seated) - 16 * (1 - opening) * drop
        const lift = drop * (52 * opening + 18 * seated) - 60 * upper * opening
        lap.set(
          pelvis.x + mm * (ux * dx - uz * dz),
          pelvis.y + rest[i + 1] - start.y + mm * lift,
          pelvis.z + mm * (uz * dx + ux * dz),
        )
        point.lerp(lap, pull)
      }
    }
    point.toArray(positions, i)
  }
}
