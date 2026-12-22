import type {MeshStandardMaterial} from 'three'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import type {ShaderCompile} from '../../types/night-tops.ts'
import type {PlaidMiniRegions} from '../../types/night-dresses.ts'
import {plaidContour} from './plaidMini-waist.ts'

const cloth = (name: string, fit: Record<string, number> = {}) => ({
  name,
  fabric: 'woven',
  color: '#141311',
  fit,
  material: {
    roughness: 0.89,
    weaveTiling: 17,
    weaveContrast: 0.14,
    weaveNormalStrength: 0.57,
    stripeColor: '#c9c0b6',
    stripeWidth: 5,
    mapScale: 12.5,
  },
})
export const regions = {
  whole: cloth('Whole', {length: 100, ease: 0}),
  pleats: cloth('Knife pleats', {roundness: 55}),
  waistband: cloth('Waistband', {height: 50}),
}

export function inkPlaid(item: NightItem): void {
  for (const region of Object.values(item.regions))
    Object.assign(region.material, {color: '#0c0f12', stripeColor: '#e6e9eb', stripeWidth: 3, weaveContrast: 0.15})
}

// Four narrow lines per check, a pair on each side of the dark register.
// A wider yarn bundle also fills the space between the two adjacent lines.
// Integrate a stripe through the pixel footprint so even a thin thread
// retains its share of the dye as the camera pulls away.
const sett = /* glsl */ `
vec2 settCount(vec2 d,float width){
  return floor(d)*width+min(fract(d),vec2(width));
}
vec2 settBand(vec2 d,float r,vec2 px){
  return (settCount(d+r+.5*px,2.*r)-settCount(d+r-.5*px,2.*r))/px;
}
vec2 settPair(vec2 d,float gap,float r,vec2 px){
  return settBand(d-gap,r,px)+settBand(d+gap,r,px);
}
`
const tartan = /* glsl */ `
if(g_kind==FAB_WOVEN&&!g_colorMapSet){
  // Compensate for the side bias between straight grain panels as
  // the weft turns under the hanging edge. Keep the needle line level.
  float angle=(vFabricUV.x*12.5-.5)*(6.2831853/20.);
  float bias=sin(angle)*sin(angle);
  float swing=.005*bias*max(cos(angle),0.);
  vec2 q=(mapUV+vec2(-sc,cc)*swing*g_mapScale)*vec2(1.,1.35);
  // A yarn carries its own variation down a run before winding into
  // the next check. Filter the dye mottling separately from the fibres.
  vec2 dye=clothUV*vec2(184.,91.);
  vec2 root=floor(dye),a=smoothstep(vec2(0.),vec2(1.),fract(dye));
  float wool=mix(mix(clothRandom(root),clothRandom(root+vec2(1.,0.)),a.x),
                 mix(clothRandom(root+vec2(0.,1.)),clothRandom(root+1.),a.x),a.y)-.5;
  wool*=clothResolved(dye);
  vec2 px=max(vec2(.003),sqrt(dFdx(q)*dFdx(q)+dFdy(q)*dFdy(q)));
  // Checks follow the yarn. Allow slight skew between loom passes.
  q+=.008*wool+.004*sin(9.7*q.yx+sin(q+q.yx))+.002*sin(23.*q.xy+17.*q.yx);
  vec2 cell=fract(q+vec2(0.,.641));
  float width=clamp(.0071*g_stripeWidth,.006,.048);
  // Short pale floats catch light along the centre of each yarn
  // bundle. The guard lines are narrower, with a different twist.
  vec2 lines=settPair(cell,.062,width,px)+settPair(cell,.151,width*.86,px);
  vec2 floats=settPair(cell,.061,width*.45,px)+settPair(cell,.148,width*.39,px);
  vec2 bundle=settPair(cell,.106,.085,px)*width;
  vec2 wash=settPair(cell,.259,.082,px+.022);
  vec2 pin=settBand(cell-.5,.011,px);
  vec2 edgeYarn=settPair(cell,.189,.009,px)+settPair(cell,.029,.006,px);
  vec2 thread=.159*lines+.778*floats+bundle*1.75+wash*max(0.,6.35*width-.13)+.083*pin;
  thread+=edgeYarn*(.207+.3*wool);
  // The weft is brushed out between the outer guard lines.
  float brush=smoothstep(.019,.038,width);
  thread.y=mix(thread.y,.79*thread.y+.067*settBand(cell,.176,px).y,brush);
  float twill=dot(clothUV,vec2(1.,-1.))*g_weaveTiling*35.+.18*wool;
  float pick=.50+.42*cos(twill*6.2831853)*(1.-smoothstep(.16,.67,fwidth(twill)));
  vec2 yarn=clothUV*vec2(333.,244.);
  float slub=(clothRandom(floor(yarn))-.5)*clothResolved(yarn);
  float fleck=(clothRandom(floor(2.7*yarn.yx))-.5)*clothResolved(2.7*yarn.yx);
  float nap=.4*sin(342.*clothUV.x+sin(123.*clothUV.y))+.6*cos(296.*clothUV.y);
  float light=clamp(mix(thread.x,thread.y*.60,pick),0.,1.);
  diffuseColor.rgb=mix(diffuseColor.rgb,g_stripeColor,light);
  diffuseColor.rgb*=max(.14,1.+g_weaveContrast*(slub*3.98+fleck*3.15+.36*nap+3.3*wool));
  diffuseColor.rgb*=1.-.72*smoothstep(.14,.81,vOcclusion);
  diffuseColor.rgb+=(.006+.046*sqrt(diffuseColor.rgb))*pow(grazing,3.4)*(1.-vOcclusion);
  // A lockstitch follows the turn-up. The thread sits in a shallow
  // channel and dips into the cloth at each needle entry.
  float hem=vFabricUV.y-.006;
  float aaHem=max(.00005,fwidth(hem));
  float stitch=vFabricUV.x*350.;
  float needle=abs(fract(stitch)-.5);
  float crown=1.-smoothstep(.28,.44,needle);
  float sewn=mix(.67,crown,1.-smoothstep(.23,.63,fwidth(stitch)));
  float seam=clamp((hem+.00021)/aaHem+.5,0.,1.)-clamp((hem-.00021)/aaHem+.5,0.,1.);
  diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*(.29+.38*sewn)+.006*sewn,seam);
}
`

export function finish(material: MeshStandardMaterial): void {
  const fabric = material.onBeforeCompile as ShaderCompile
  material.onBeforeCompile = shader => {
    fabric(shader)
    shader.fragmentShader =
      sett +
      shader.fragmentShader
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
        if(g_kind==FAB_WOVEN&&!g_colorMapSet)material.specularColor*=.21;
      `,
        )
        .replace('vec2 yarnUV=clothUV*', tartan + '\nvec2 yarnUV=clothUV*')
  }
  material.customProgramCacheKey = () => 'humanoit-mini-tartan-v3'
}

const {sin, cos, PI} = Math
const blend = (t: number) => {
  t = Math.max(0, Math.min(1, t))
  return t * t * (3 - 2 * t)
}

// One knife pleat in section. After the ridge the cloth doubles back below
// the visible face and rounds over a second crease before the next panel.
// Entries are angular travel, relief in mm, seam shade and grain coordinate.
const fold = [
  [0, -6, 0.94, 0],
  [0.055, -4.2, 0.81, 0.055],
  [0.14, -2.5, 0.48, 0.14],
  [0.235, -0.6, 0.19, 0.235],
  [0.4, 1.4, 0.04, 0.4],
  [0.59, 2.6, 0, 0.59],
  [0.76, 4, 0, 0.76],
  [0.88, 5.1, 0, 0.88],
  [0.952, 6.15, 0, 0.952],
  [0.99, 6.25, 0, 0.99],
  [1.02, 6.1, 0, 1.02],
  [1.035, 5.2, 0.14, 1.04],
  [1.031, 4, 0.55, 1.065],
  [0.956, 0.4, 0.93, 1.13],
  [0.872, -4.3, 0.97, 1.2],
  [0.856, -7.2, 0.86, 1.225],
  [0.864, -8.9, 0.9, 1.25],
  [0.887, -9, 0.95, 1.27],
  [0.953, -7.8, 0.99, 1.34],
]
const repeats = 24

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const {whole, pleats, waistband} = item.regions as PlaidMiniRegions
  const at = plaidContour(body, frame, b.waist),
    mm = at.unit
  const ease = whole.fit.ease * 0.48
  const length = whole.fit.length
  const depth = 0.45 + pleats.fit.roundness * 0.01
  const height = 34 + 0.25 * (waistband.fit.height - 50)
  const lines = repeats * fold.length
  // Wrap the turned hem around the return, where the outward normal
  // points back at the wearer. A radial inset would pierce the ridge.
  const hemNormal = fold.map(([x], i) => {
    const [prev, h0] = fold[(i + fold.length - 1) % fold.length]
    const [next, h1] = fold[(i + 1) % fold.length]
    const dx = (next - prev + (!i || i === fold.length - 1 ? 1 : 0)) * 52
    const dr = (h1 - h0) * depth
    const n = Math.hypot(dx, dr)
    // A shallower crease leaves less room behind the return. Reduce
    // the thickness locally as the two sides approach each other.
    const scale = ((x > 0.83 && i > 7 ? 0.37 : 1) * Math.min(1, depth * depth)) / n
    return [dx * scale, -dr * scale]
  })
  // Press the two sides in opposition. A single unbroken face joins
  // both banks at the centre front and centre back of the skirt.
  const axis = 4,
    origin = fold[axis][0]
  let last: number | null | undefined
  function row(name: string, v: number, edge = 0, lip = 0, shade = 0): void {
    const band = name === 'waistband'
    const open = blend((v - 0.055) / 0.77)
    const release = blend((v - 0.28) / 0.61)
    const swing = blend((v - 0.69) / 0.31)
    const flare = blend((v - 0.795) / 0.205) * blend((depth - 0.57) / 0.33)
    const gather = band ? 0 : blend(v / 0.24) * (0.59 + 0.41 * open)
    const start = b.positions.length / 3
    for (let i = 0; i <= lines; i++) {
      const side = i < lines / 2 ? -1 : 1
      const index = Math.abs(i - lines / 2) + axis,
        j = index % fold.length
      const [step, r, ao, grain] = fold[j]
      const k = Math.floor(index / fold.length)
      // The hidden return opens gradually from the stitched upper section.
      const tied = (grain - origin) / 1.4
      const phase = (side * 2 * PI * (k + tied)) / repeats
      const billow = 0.48 * cos(10 * phase + 0.1) + 0.29 * sin(7 * phase + 0.4) + 0.23 * cos(4 * phase)
      // Each pressed return opens by a slightly different amount
      // below the seat, exposing a narrow sliver of its underside.
      const spread = flare * (0.34 + 0.16 * cos(7 * phase + 0.41) + 0.12 * sin(11 * phase))
      const u =
        side * (k + tied + gather * (1 - spread) * (step - origin - tied)) +
        open * (0.023 * cos(5 * phase) + 0.038 * sin(8 * phase))
      const turn = (2 * PI * u) / repeats + swing * (0.013 * sin(3 * phase + 0.7) + 0.007 * cos(7 * phase))
      const a = turn - 0.098 * sin(2 * turn) + open * (0.005 * sin(3 * turn) - 0.004 * sin(7 * turn))
      const s = sin(a),
        c = cos(a)
      const top = 51 + 8 * c + 1.1 * cos(2 * a)
      const hem = 375 - 13 * s * s + 6 * c + 1.65 * cos(5 * a) + 1.35 * sin(4 * a)
      const h = top + height + v * (hem - top - height) * (length * 0.01) + edge
      // Level the lower edge across each return on its curved sweep,
      // including the cloth doubled under the raised ridge.
      const hang = 0.84 * c + 0.16 * cos(phase - 0.098 * sin(2 * phase))
      const front = Math.max(hang, 0)
      const lift = blend((front - 0.925) / 0.075) * blend((r - 0.75) / 5.5)
      const drop = 380 + 6 * hang + 20 * front * front + 1.6 * billow + 0.07 * r - 3.8 * lift - 5 * s ** 6
      const fall = release * (drop - hem)
      const heightMm = h + fall * (length * 0.01)
      const {x, z} = at(a, h * mm)
      const rolling = open * (2 * cos(5 * a) + 1.7 * sin(3 * a)) + release * (2.6 * billow + 1.6 * sin(6 * a + 0.8))
      const [radial, lateral] = v === 1 ? hemNormal[j] : [1, 0]
      // Ease the underside of the return over the wearer before the
      // lower edge clears the seat and has room to unfold completely.
      const room = Math.min(release, blend((h - 215) / 105))
      const relief = r < 0 ? r * (0.59 + 0.41 * room) : r
      const offset =
        mm * (ease + relief * gather * depth * (1 + release * (0.2 + 0.17 * billow)) + rolling + lip * radial)
      const shift = i === 0 || i === lines || i === lines / 2 ? 0 : mm * lip * lateral * side
      // Below the waistband the side seams stay pressed over the hip.
      // Release them to the full sweep as the hem falls free of the seat.
      const press =
        6.1 * blend((h - 122) / 93) * blend((355 - h) / 130) + 1.8 * blend((h - 235) / 54) * blend((350 - h) / 48)
      const cinch = mm * (8 * blend((113 - heightMm) / 68) + press * s ** 8)
      // Turn the leading folds back under the skirt as the last
      // few centimetres lose their outward tension below the thighs.
      const turnIn = blend((v + edge * 0.0033 - 0.86) / 0.222) * blend((h - 285) / 65)
      const sweep = mm * (3.2 * blend((h - 275) / 85) + 16 * turnIn * blend((c - 0.5) / 0.44))
      const vRest =
        (1 - v) * (0.33 - height * 0.001) * length * 0.01 -
        edge * 0.001 +
        (v - release) * 0.00085 * (drop - hem) +
        gather * (1 - v) * 0.00051 * (billow + 0.14 * r + 1.3 * cos(4 * a))
      // Register each check on the pressed face and continue it down
      // the folded return. Both edges meet on the 20th check at the back.
      const exposed = Math.min(grain, 1.08) * 0.86 + 0.2225 * Math.max(0, grain - 1.08)
      const weave = tied + gather * (exposed - origin * 0.86 - tied)
      const uRest =
        (0.5 + (side * (k + weave) * 20) / repeats + 0.011 * sin(3 * phase + 0.5) + 0.018 * sin(phase * 7)) / 12.5
      const id = b.vertex(
        name,
        [x + (offset - cinch) * s + shift * c, b.waist - heightMm * mm, z + offset * c - shift * s - sweep],
        uRest,
        vRest,
      )
      const valley = blend((0.47 - step) / 0.385)
      b.occlusion[id] = Math.min(0.98, (ao + (0.45 + 0.17 * billow) * valley) * gather + shade)
      if (i && last != null) b.quad(last + i - 1, start + i - 1, start + i, last + i)
    }
    last = start
  }
  // Rounded waistband facing, recessed stitch rows and a lower turned hem.
  for (const [h, r, oc] of [
    [-height + 8, -1, 0.48],
    [-height + 0.8, -1, 0.2],
    [-height, 0, 0.07],
    [-height, 1, 0.02],
    [-height + 0.85, 1.65, 0],
    [-height + 2, 1.55, 0],
    [-height + 2.55, 1.2, 0.17],
    [-height + 3.1, 1.55, 0],
    [-height * 0.55, 1.5, 0],
    [-3, 1.55, 0],
    [-2.5, 1.2, 0.16],
    [-1.9, 1.55, 0],
    [-0.7, 1.6, 0],
    [0, 1, 0.03],
    [0, 0, 0.28],
  ])
    row('waistband', 0, h, r, oc)
  last = null
  row('pleats', 0, 0, 0, 0.35)
  row('pleats', 0, 2, 0.25, 0.09)
  // Reserve room above the facing even for shortened cuts.
  const lastRow = Math.min(23 / 24, 1 - 3.6 / length)
  for (let j = 1; j < 24; j++) row('pleats', (lastRow * j) / 23)
  for (const [h, r, oc] of [
    [-6.8, 0.1, 0],
    [-6, -0.26, 0.1],
    [-5.2, 0.16, 0],
    [-1.1, 0.28, 0],
    [-0.3, 0, 0.01],
    [0, -0.72, 0.07],
    [-0.36, -1.59, 0.25],
    [-1.5, -1.86, 0.32],
    [-6, -1.88, 0.42],
  ])
    row('pleats', 1, h, r, oc)
}
