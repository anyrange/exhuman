import {lateralGain, lateralDisplacement} from './lateral-relief.ts'
import type {Vector4} from 'three'
import type {DetailValues} from '../types/hands.ts'
import type {Vec2, Vec3} from '../types/geometry.ts'

// Cross-sections in the same welded material chart as foot-detail.
// Each station describes longitudinal position, distance from the midline,
// dorsal height, transverse radius and elevation, all in millimetres.
// The distal shoulders follow the individual rays over the toe roots.
const paths: number[][][] = [
  [
    [36, 124, 107, 10, 0],
    [60, 122, 79, 8, 0.68],
    [91, 125, 58, 6.8, 1.61],
    [131, 129, 42, 6.1, 2.1],
    [155, 131, 32, 7.4, 1.68],
    [171, 135, 27, 6, 0.95],
    [185, 137, 24, 6, 0],
  ],
  [
    [43, 140, 92, 9, 0],
    [75, 145, 68, 6, 0.38],
    [102, 149, 53, 5.5, 1.5],
    [135, 154, 36, 5.3, 2.03],
    [149, 156, 31, 5.4, 1.45],
    [162, 160, 26, 5.1, 0.82],
    [176, 163, 23, 4.6, 0],
  ],
  [
    [54, 149, 77, 8, 0],
    [87, 158, 56, 6.2, 0.64],
    [111, 165, 44, 6.2, 1.16],
    [135, 172, 33, 5.5, 1.29],
    [150, 176, 26, 5.6, 0.92],
    [166, 179, 21, 4.8, 0],
  ],
  [
    [57, 155, 72, 8, 0],
    [83, 167, 51, 7, 0.58],
    [105, 178, 37, 6, 0.95],
    [127, 186, 28, 6.4, 0.89],
    [142, 191, 22, 5.4, 0.71],
    [156, 195, 19, 4.7, 0],
  ],
  [
    [44, 153, 78, 9, 0],
    [68, 166, 51, 7, 0.51],
    [85, 176, 39, 6.4, 1.12],
    [102, 184, 33, 6.8, 1.26],
    [110, 194, 26, 6.8, 0.92],
    [122, 200, 21, 5.8, 0.64],
    [137, 204, 18, 5.2, 0.52],
    [151, 205, 15, 5, 0],
  ],
]
// Broader than the digital tendons, crossing the lateral midfoot before
// joining the fifth ray. This affects the mesh, never the vessel field.
const border = [
  [11, 165, 54, 12, 0],
  [30, 170, 49, 9, 0.89],
  [54, 173, 46, 9, 1.77],
  [68, 179, 36, 9.8, 2.17],
  [85, 189, 29, 8.8, 2.03],
  [102, 199, 23, 8.6, 1.68],
  [118, 202, 21, 8.1, 1.29],
  [131, 204, 19, 6.7, 0.86],
  [146, 200, 17, 5.2, 0.51],
  [153, 199, 16, 5, 0],
]

const bell = (x: number) => Math.exp(-x * x)
function profile(path: number[][], x: number, y: number, z: number, spread: number) {
  if (z <= path[0][0] || z >= path[path.length - 1][0]) return 0
  let i = 1
  while (path[i][0] < z) i++
  const a = path[i - 1],
    b = path[i],
    lo = path[i - 2] ?? a,
    hi = path[i + 1] ?? b
  const span = b[0] - a[0],
    t = (z - a[0]) / span,
    h = t * t * (3 - 2 * t)
  // Continuous tangents keep grazing light smooth across stations.
  function at(j: number) {
    const u = lo === a ? 0 : ((b[j] - lo[j]) * span) / (b[0] - lo[0])
    const v = hi === b ? 0 : ((hi[j] - a[j]) * span) / (hi[0] - a[0])
    return a[j] + h * (b[j] - a[j]) + t * (1 - t) * ((1 - t) * u - t * v)
  }
  const height = at(2)
  const lateral = (x - at(1)) / (at(3) * spread)
  const vertical = (y - height) / Math.min(16, 0.37 * height)
  return at(4) * bell(lateral) * bell(vertical)
}

// A shallow channel between the lateral ankle and the raised front of
// the joint. Follow the sloping surface into the shin in rest space.
// Each lobe has a rest centre, radii, lateral/vertical slope along
// the foot, and height in mm. Skin triangles here span several mm.
// Share displacement between the physical mesh and a continuous normal
// detail so the crest survives interpolation without doubling its height.
const ankleLobes: [center: Vec3, radius: Vec3, slope: Vec2, height: number][] = [
  [[159, 83, 30], [14, 7.1, 39], [0.3, 0.42], 3.9],
  [[163, 76, 18], [12, 6.9, 13], [0, 0.26], -3.24],
  [[165, 61, 11], [13, 11, 18], [0, 0.1], 2.7],
]
const meshFraction = 0.49
const percent = (v: unknown) => (Number.isFinite(v) ? Math.min(100, Math.max(0, v as number)) : 0)
export function ankleGain(d: DetailValues | null | undefined): number {
  return 0.01 * percent(d?.ankleRidge) * (1 - 0.0052 * percent(d?.cushion))
}
function ankleProfile(x: number, y: number, z: number) {
  let sum = 0
  for (const [[a, b, c], [rx, ry, rz], [sx, sy], h] of ankleLobes) {
    const dz = z - c,
      u = (x - a + sx * dz) / rx,
      v = (y - b + sy * dz) / ry,
      w = dz / rz
    sum += h * Math.exp(-u * u - v * v - w * w)
  }
  return sum * meshFraction
}

const vector = (values: number[]) => 'vec' + values.length + '(' + values.map(v => v.toFixed(4)).join(',') + ')'
// The Studio shader converts one height unit to 0.105 mm.
export const ankleNormalGLSL = `
uniform vec2 ankleGain;
float ankleLobe(vec3 p,vec3 center,vec3 radius,vec2 slope){
  vec3 q=p-center;
  q.xy+=slope*q.z;
  q/=radius;
  return exp(-dot(q,q));
}
float ankleHeight(vec3 p){
  float h=0.;
  ${ankleLobes
    .map(
      ([center, radius, slope, h]) =>
        'h+=' + h.toFixed(4) + '*ankleLobe(p,' + vector(center) + ',' + vector(radius) + ',' + vector(slope) + ');',
    )
    .join('\n  ')}
  return h*${((1 - meshFraction) / 0.105).toFixed(6)};
}
`

export function dorsalContours<T>(
  x: number,
  y: number,
  z: number,
  d: DetailValues,
  routes: {tendon: T; weight: number}[],
  tendons: T[],
): {relief: number; outer: number; warmth: number; tendon: number} {
  const cover = d.cushion * 0.01,
    spread = 1 + 0.5 * cover
  let tips = 0,
    medial = 0
  if (d.medialWarmth) medial = profile(paths[0], x - 3, y, z, 1.65)
  if (d.toeExtensors && d.tendon) {
    for (let k = 0; k < paths.length; k++) {
      const rise = profile(paths[k], x, y, z, spread)
      if (rise < 0.001) continue
      tips += rise
      if (d.tendonFlex) routes.push({tendon: tendons[k], weight: rise * d.toeExtensors * 0.01})
    }
  }
  const edge = profile(border, x, y, z, spread)
  const hollow = bell((x - 157) / 11) * bell((z - 45) / 15) * bell((y - 82) / 20)
  const shoulder = bell((x - 168) / 9) * bell((z - 30) / 25) * bell((y - 60) / 19)
  // Color extends around the first tendon and fifth metatarsal head,
  // instead of tracing a narrow stripe on the crest.
  const flush = bell((x - 204) / 14) * bell((z - 110) / 17) * bell((y - 21) / 11)
  const warmth = 0.01 * (0.43 * medial * d.medialWarmth + 0.78 * flush * d.outerFlush)
  const ankle = d.ankleRidge ? ankleGain(d) * ankleProfile(x, y, z) : 0
  const outer = edge * 0.01 * d.outerSweep * (1 - 0.52 * cover)
  const wall = lateralDisplacement(x, y, z, lateralGain(d))
  const relief = ankle + outer + wall - 0.01 * (2.3 * hollow - 1.64 * shoulder) * d.ankleHollow * (1 - 0.52 * cover)
  return {relief, outer, warmth, tendon: tips * (1 - 0.62 * cover)}
}

// A second, finer band of relief sits on the broad shapes above. Its
// widths are often smaller than a single triangle. Express the signed
// height in millimetres and evaluate its slope at each fragment. This
// keeps the bright flank dependent on light direction, pose and cover.
export function updateDorsal(shape: Vector4, finish: Vector4, d: DetailValues | null | undefined): void {
  const ratio = (v: unknown, limit = 100) => (Number.isFinite(v) ? Math.max(0, Math.min(limit, v as number)) * 0.01 : 0)
  const strength = ratio(d?.fineRelief, 150)
  const cover = ratio(d?.cushion)
  const tendon = strength * ratio(d?.tendon, 150) * (0.35 + 0.65 * ratio(d?.toeExtensors)) * (1 - 0.62 * cover)
  shape.set(
    1.2 * strength * ankleGain(d),
    strength * ratio(d?.outerSweep, 150) * (1 - 0.52 * cover),
    0.71 * tendon,
    0.62 * tendon,
  )
  finish.set(
    ratio(d?.branchRelief),
    Number.isFinite(d?.trunkSlant) ? Math.max(-9, Math.min(9, d!.trunkSlant)) : 0,
    ratio(d?.crestLight),
    lateralGain(d),
  )
}

// Each lobe describes a short section of a raised tendon or an adjacent
// hollow in the dorsal chart. Columns are signed height, transverse and
// longitudinal centre, two radii, tangent and change of tangent.
// Short overlapping sections keep the flanks from forming parallel rails.
const fineContours: number[][][] = [
  [
    // Ankle recess and extensor bundle
    [-1.38, 159, 16, 4.5, 13, 0.14, 0.006],
    [1.82, 150, 36, 6.8, 28, 0.31, 0.005],
    [0.96, 147, 12, 6, 18, 0.03, -0.004],
    [-1.52, 153, 40, 6.7, 12, 0.31, -0.005],
    [0.55, 167, 23, 3.4, 21, 0.1, 0.003],
    [-0.53, 162, 38, 4.1, 17, 0.04, 0.003],
    [1.69, 126, 45, 3.9, 20, 0.16, 0],
    [-1.38, 165, 9, 7, 10, 0.04, 0.005],
    [-0.66, 169, 40, 4.5, 14, 0.97, -0.003],
    [-0.96, 163, 47, 5, 10, 0.54, 0.003],
  ],
  [
    // Lateral edge and fifth ray
    [-1.56, 172, 49, 3.8, 21, 0.11, -0.002],
    [-1.49, 177, 66, 4.8, 26, 0.38, 0.005],
    [2.01, 187, 70, 3.7, 22, 0.31, 0.004],
    [1.66, 191, 90, 6.7, 19, 0.17, -0.003],
    [1.51, 198, 131, 7.6, 10, 0.25, -0.007],
    [1.05, 175, 88, 3.9, 16, 0.72, 0.003],
    [0.73, 183, 103, 3.9, 16, 0.5, -0.005],
    [-0.47, 173, 95, 4, 18, 0.33, -0.003],
    [-1.04, 197, 119, 4.2, 16, 0.52, -0.007],
  ],
  [
    // Inside edge and great toe
    [1.66, 112, 46, 4.9, 28, 0.2, -0.002],
    [1.47, 118, 80, 4.4, 25, 0.13, -0.001],
    [-1.39, 129, 101, 7.4, 32, 0.12, 0.001],
    [1.5, 121, 117, 4.7, 32, 0, 0.001],
    [-1.1, 130, 135, 6, 20, 0.01, -0.001],
    [1.01, 141, 116, 4.7, 34, 0.35, 0.001],
    [-1.01, 146, 139, 4.7, 24, -0.16, -0.003],
    [-1.28, 151, 111, 6.5, 29, 0.23, -0.004],
  ],
  [
    // Diverging tendons across the forefoot
    // A shallow diagonal shoulder crosses the longer lines at the midfoot.
    [0.31, 159, 54, 7, 12, 1.82, 0.004],
    [-0.45, 161, 65, 7.4, 10, 1.6, -0.003],
    [0.62, 153, 64, 4.4, 21, 0.65, 0],
    [-0.36, 160, 82, 6, 16, 0.78, 0.002],
    [-1.08, 150, 92, 7.3, 16, 0.56, 0.003],
    [0.81, 160, 76, 4.6, 11, 0.1, -0.002],
    [1.12, 160, 119, 4.6, 22, 0.16, 0.001],
    [1.51, 165, 139, 4.2, 16, 0.23, -0.006],
    [-1.01, 168, 134, 5.4, 23, 0.11, -0.005],
    [0.86, 167, 94, 4, 13, -0.15, 0.002],
    [1.12, 169, 92, 6, 20, 0.22, 0.006],
    [-0.42, 177, 87, 6, 15, 0.3, 0.005],
    [-0.44, 163, 116, 7.5, 16, 0.12, -0.004],
    [0.38, 176, 122, 5, 24, 0.44, 0.002],
    [1.53, 173, 117, 5.9, 18, 0.32, 0.001],
    [0.81, 180, 111, 6.3, 18, 0.54, -0.002],
    [1.32, 184, 137, 3.9, 13, 0.21, -0.007],
    [-1.19, 186, 129, 5.7, 17, 0.2, 0],
    [1.29, 195, 135, 4, 17, 0.12, -0.002],
  ],
]

function lobes(sections: number[][]) {
  return sections
    .map(
      ([h, x, z, w, l, slope, bend]) =>
        h.toFixed(3) + '*dorsalSection(p,' + vector([x, z]) + ',' + vector([w, l]) + ',' + vector([slope, bend]) + ')',
    )
    .join('\n    +')
}
export const fineContourGLSL = `
uniform vec4 dorsalLeft,dorsalRight;
uniform vec4 crestLeft,crestRight;
// Height and its two derivatives in the rest chart. Screen derivatives
// would give a whole 2x2 pixel quad the same slope at the brightest edge.
vec3 dorsalSection(vec2 p,vec2 center,vec2 radius,vec2 tangent){
  vec2 q=p-center;
  q.x-=(tangent.x+tangent.y*q.y)*q.y;
  vec2 d=q/(radius*radius);
  float h=exp(-dot(d,q));
  d.y-=d.x*(tangent.x+2.*tangent.y*q.y);
  return vec3(h,(-2.*h)*d);
}
vec3 dorsalHeight(vec3 q,float pixel,vec4 gain){
  if(pixel>=5.||q.z>173.||q.y>153.||dot(gain,vec4(1.))==0.)return vec3(0.);
  float gate=smoothstep(41.,62.,q.y+.50*q.z)*smoothstep(-11.,10.,q.z)
    *(1.-smoothstep(154.,173.,q.z))*smoothstep(9.,19.,q.y)*(1.-smoothstep(116.,153.,q.y));
  if(gate==0.)return vec3(0.);
  vec2 p=vec2(q.x,q.z-.47*(q.y-40.));
  vec3 h=${fineContours.map((rows, i) => 'gain.' + 'xyzw'[i] + '*(' + lobes(rows) + ')').join('\n    +')};
  float tension=.89+.11*min(1.8,vFootRelief.x);
  return h*(gate*tension*(1.-smoothstep(1.6,5.,pixel)));
}
`
