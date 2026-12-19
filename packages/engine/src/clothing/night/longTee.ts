import {Vector3} from 'three'
import type {MeshStandardMaterial} from 'three'
import type {GridCell, GridPanel, NightBody, NightBuilder, NightFrame, NightItem} from '../../types/B17.ts'
import type {HipContour, LongTeeFit} from '../../types/B18.ts'
import {plaidContour} from './plaidMini-waist.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {shoulderHeight} from '../jacket-builder.ts'
import {grid, settle, tape, smooth, mix, bell, crease} from '../sand-finish.ts'

const {PI, sin, cos, sqrt} = Math
const jersey = {
  fabric: 'jersey',
  color: '#191b1b',
  material: {roughness: 0.91, weaveNormalStrength: 0.48, weaveContrast: 0.2, weaveTiling: 14},
}
export const regions = {
  whole: {...jersey, name: 'Whole', fit: {length: 100, ease: 0}},
  body: {...jersey, name: 'Body'},
  sleeves: {...jersey, name: 'Sleeves', fit: {length: 100, ease: 0}},
  finish: {...jersey, name: 'Neck and hems', color: '#1b1c1b'},
  seams: {...jersey, name: 'Topstitch', color: '#202120'},
}

// Short, broken fibres run along the panel grain. Sample the yarn cloud
// rather than individual filaments once several fit inside one pixel.
export const fibreNoise = /* glsl */ `
float cottonFleck(vec2 p){
  vec2 c=floor(p),t=fract(p);
  t=t*t*(3.-2.*t);
  float thread=mix(mix(clothRandom(c),clothRandom(c+vec2(1.,0.)),t.x),
                   mix(clothRandom(c+vec2(0.,1.)),clothRandom(c+1.),t.x),t.y);
  vec2 filterWidth=fwidth(p);
  return (thread-.5)*(1.-smoothstep(.48,1.54,max(filterWidth.x,filterWidth.y)));
}
`
const cotton = /* glsl */ `
  if(g_kind==FAB_JERSEY){
    vec2 fibre=clothUV*g_weaveTiling;
    float heather=cottonFleck(fibre*vec2(27.,16.));
    float fuzz=cottonFleck(fibre*vec2(41.,48.)+2.5);
    float curl=cottonFleck(fibre*vec2(112.,44.)-1.7);
    if(!g_colorMapSet){
      float dye=(2.65*heather+4.05*fuzz+2.1*curl)*g_weaveContrast;
      diffuseColor.rgb*=max(.1,1.+dye);
      diffuseColor.rgb+=sqrt(diffuseColor.rgb)*(.029+.019*fuzz)*grazing*grazing;
    }
    if(!g_normalMapSet&&!g_weaveNormalMapSet)
      slope+=relieved*vec2(.31*fuzz+.24*curl,.28*heather-.31*fuzz);
    if(!g_roughnessMapSet)roughnessFactor+=.084*fuzz+.055*heather;
  }
`
const stitch = /* glsl */ `
  if(g_kind==FAB_JERSEY){
    // Lockstitch over the compressed edge of the turned jersey.
    vec2 tapeMM=vFabricUV*1000.;
    float dy=tapeMM.y-5.32;
    float visible=1.-smoothstep(.25,1.12,fwidth(dy));
    float stitch=visible*exp(-dy*dy*8.)*(.57+.43*cos(tapeMM.x*2.32));
    if(!g_colorMapSet)diffuseColor.rgb*=1.+.54*stitch;
    if(!g_normalMapSet)slope.y+=dy*stitch*2.1;
    if(!g_roughnessMapSet)roughnessFactor-=stitch*.13;
  }
`
export function finish(material: MeshStandardMaterial, region: string): void {
  const base = material.onBeforeCompile,
    edge = region === 'finish'
  material.customProgramCacheKey = () => 'humanoit-fitted-jersey-' + (edge ? 'edge' : 'body')
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer)
    const start = 'float clothResolved(vec2 coord){'
    const normal = 'normal=clothUnit(yarnBasis*vec3(slope*g_normalStrength,1.));'
    const lights = '#include <lights_physical_fragment>'
    shader.fragmentShader = shader.fragmentShader
      .replace(start, fibreNoise + start)
      .replace(normal, cotton + (edge ? stitch : '') + normal)
      .replace(lights, lights + '\nif(g_kind==FAB_JERSEY)material.specularColor*=.79;')
  }
}

// The jersey gathers across the bend of the elbow. The lighter net pulls
// away from the seam in two diagonal fans instead. Distances are in mm
// along the sleeve rather than absolute coordinates in the fitting pose.
function relief(u: number, x: number, end: number, bend: number, face: number, sign: number, mesh: boolean) {
  const a = PI * u,
    c = cos(a),
    s = face * sin(a)
  const flex = x - bend
  const wrist = x - end
  const back = face === 1 ? 1 : 0.74
  const side = sign * face
  if (mesh) {
    const pull = flex + (41 + side * 3) * c - 4 * s + 2 * sin(a * 4)
    const curl = wrist + 17 * c - 5 * s + 4 * sin(2 * a + side)
    return (
      back *
      (bell((u - 0.45) / 0.36) * (4.9 * crease((pull + 24) / 4.3) + 1.8 * crease((pull + 7 - 6 * c) / 6.3)) +
        bell((u - 0.76) / 0.28) * (3.1 * crease((curl + 106) / 4.5) + 3.2 * crease((curl + 85) / 5.2)) +
        bell((u - 0.33) / 0.23) *
          (5.5 * crease((wrist + 47 + 24 * c - 11 * s) / 6) +
            2.8 * crease((wrist + 31 - 28 * c + side * 5) / 5.8) +
            2.2 * crease((curl + 62) / 8)) +
        bell((u - 0.16) / 0.12) *
          bell((wrist + 54) / 51) *
          (1.8 * sin(x * 0.16 + 2 * a) + 1.4 * cos(x * 0.21 - 4 * a)) +
        bell(u / 0.2) *
          bell((wrist + 157) / 117) *
          (0.67 * sin(0.126 * x + 3 * a) + 0.58 * cos(0.088 * x - 4 * a + sign)))
    )
  }
  const pull = x + (30 - 3 * side) * c - 6 * s + 4 * sin(a * 2.3 + side * 0.42)
  const pinch = flex + (5 - 5 * side) * c + 5 * s + 4.5 * sin(2 * a + side)
  const twist = wrist + 9 * c + 6 * sin(3 * a + side) + 2 * s
  const fan = bell((u - 0.48 + 0.07 * side) / 0.23)
  return (
    back *
    (bell((u - 0.74) / 0.41) * 7.45 * crease((pull - 52) / 5.6) +
      bell((u - 0.61) / 0.23) * 3.5 * crease((x + 15 * c - 24 + side * 3) / 5.7) +
      fan *
        ((2.8 - 0.82 * side) * crease((x + 44 * c - 92 + 6 * s) / 12) +
          (3.65 + 0.73 * side) * crease((x + 58 * c - 121 - 6 * s) / 10.5)) +
      bell((u - 0.73 + 0.05 * side) / 0.32) *
        (5.7 * crease((pinch + 10) / 5.2) + 1.8 * crease((pinch - 7 + 7 * c) / 4.9)) +
      bell((u - 0.34) / 0.27) *
        (3.2 * crease((pinch - 19 + 5 * side) / 5.2) +
          (2.55 + side) * crease((pinch - 32 - 4 * c) / 4.6) +
          1.65 * crease((pinch - 47 - 5 * c) / 6.8)) +
      bell((u - 0.37) / 0.32) * (2.8 * crease((twist + 101) / 7.6) + 3.25 * crease((twist + 85 + 3 * side) / 6)) +
      bell((u - 0.46) / 0.32) *
        bell((wrist + 147) / 73) *
        (1.05 * sin(0.141 * x + u * 8) + 0.78 * cos(0.183 * x + u * 7 + side)) +
      bell((u - 0.27 + 0.035 * side) / 0.21) * 1.75 * crease((wrist + 143 + side * 15 - 11 * c) / 8.4) +
      bell((u - 0.29) / 0.23) *
        (6.2 * crease((wrist + 60 + 14 * c - 5 * s) / 6.9) + 5.9 * crease((wrist + 30 - 14 * c + 5 * s) / 5.4)) +
      bell((u - 0.78) / 0.36) *
        (4.35 * crease((wrist + 55 + 8 * c + 4 * side) / 6.8) + 4.75 * crease((twist + 25) / 5.7)))
  )
}

// Slim set-in sleeves and a shaped crew neck. Each half sleeve starts on
// the armhole edge, including the curve beneath the shoulder. All panel
// dimensions refer to the neck-to-waist distance of the wearer.
export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const joint = (name: string) => new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name))
  const mm = (joint('neck_01').y - b.waist) / 329
  const mesh = item.type === 'meshTop'
  const crown = shoulderHeight(body, frame, b.waist, mm) + (mesh ? 3 : 10)
  const fit = item.regions.whole.fit as unknown as LongTeeFit,
    armFit = item.regions.sleeves.fit as unknown as LongTeeFit
  // The cropped pattern ends above the hips. Extended hems must follow
  // the seat and leave room for the waistband, including at the side seams.
  const atHip = !mesh && fit.length > 100 ? (plaidContour(body, frame, b.waist) as HipContour) : null
  const ease = fit.ease * 0.58,
    armEase = armFit.ease * 0.41
  const panels: GridPanel[] = [],
    bindings: (() => void)[] = [],
    collar: GridCell[][] = []
  const n = 38,
    neck = 18,
    low = 42,
    cap = 36,
    rows = low + cap,
    courses = 103
  // Half-cuffs and hem sections keep separate UVs. Join each row of the
  // rolled profile too, since its two one-sided edge tangents differ.
  const turns = new Map<Vector3, number>()
  function band(line: GridCell[], width: number, side: number) {
    const p = b.positions,
      first = p.length,
      stride = 3 * line.length
    tape(b, 'finish', line, width, side)
    for (const i of [0, line.length - 1]) {
      const point = line[i].p,
        start = first + 3 * i
      if (!turns.has(point)) {
        turns.set(point, start)
        continue
      }
      let other = turns.get(point)!
      for (let j = start; j < p.length; j += stride, other += stride)
        for (let k = 0; k < 3; k++) p[j + k] = p[other + k] = (p[j + k] + p[other + k]) * 0.5
    }
  }
  for (const sign of [-1, 1]) {
    const suffix = sign > 0 ? '_l' : '_r'
    const arm = joint('upperarm' + suffix),
      elbow = joint('lowerarm' + suffix),
      wrist = joint('hand' + suffix)
    const shoulder = (sign * arm.x) / mm
    const reach = (sign * wrist.x) / mm
    const cuff = reach + (mesh ? 18 : 27) + (armFit.length - 100) * (reach - shoulder) * 0.01
    const bend = (sign * elbow.x) / mm - shoulder
    for (const face of [1, -1]) {
      const flip = sign !== face,
        front = face === 1
      const torso = grid(
        b,
        'body',
        n,
        rows,
        (u: number, v: number, i: number, j: number) => {
          const a = (u * PI) / 2,
            r = sin(a)
          const hem = -28 - 6 * cos(a) ** 2 - (fit.length - 100) * 2.5
          const h = mix(hem, 199, Math.min(1, j / low)),
            t = Math.max(0, (j - low) / cap)
          const mid = 49 - 42 * smooth(h / 200)
          const w = 118 + 9 * smooth((h - 10) / 98) + 35 * smooth((h - 92) / 135) + ease
          const tip = front ? 143 + 26 * bell((h - 138) / 51) - 7 * smooth((h - 160) / 40) : -40 - 42 * smooth(h / 212)
          let x = r * w,
            y = h,
            z = mix(mid, tip + face * ease, sqrt(1 - r ** (front ? 2.45 + 1.35 * bell((h - 135) / 56) : 2.6)))
          if (atHip && h < -34) {
            const blend = smooth((-h - 34) / 74)
            const hip = atHip(front ? a : PI - a, -h * mm)
            const gap = 10 + Math.max(0, ease)
            x = mix(x, hip.x / mm + (gap - 6) * r, blend)
            z = mix(z, hip.z / mm + face * gap * cos(a), blend)
          }
          if (j > low) {
            const k = PI * 0.5 * Math.min(i / neck, 1),
              l = Math.max(0, (i - neck) / (n - neck))
            const scye = smooth((u - 0.42) / 0.58)
            const rim = mesh ? 74 : 88
            const drop = front ? (mesh ? 41 : 49) : 16
            x = mix(x, rim * sin(k) + l * (shoulder - rim), t) - 9 * sin(t * PI) * scye
            const rise = mix(t + 0.058 * sin(t * PI), 0.5 - 0.5 * cos(t * PI), scye)
            y = mix(h, mix(326, crown, l) - drop * cos(k), rise)
            z = mix(z, 5 + face * (front ? 86 : 61) * cos(k), t) + face * sin(t * PI) * mix(6, 44, scye)
          }
          return new Vector3(sign * x * mm, b.waist + y * mm, z * mm)
        },
        flip,
      ) as unknown as GridPanel
      // Tension bridges the centre of the chest and the small of the back.
      // Draw in the sides so a fitted dress can sit over the shoulders.
      torso.fitWeight = (u, v) =>
        (atHip ? smooth(((torso[Math.round(v * rows)][0].p.y - b.waist) / mm + 94) / 60) : 1) *
        (0.96 - 0.9 * bell((v - 0.4) / 0.185) * bell(u / 0.24)) *
        smooth((13 - ease) / 14) *
        (mesh ? 1 : 1 - 0.94 * smooth((u - 0.81) / 0.19) * smooth((v - 0.77) / 0.22))
      torso.fold = (u, v, p) => {
        const h = (p.y - b.waist) / mm,
          x = Math.abs(p.x) / mm
        return (
          (0.9 * crease((x - 137 + 0.55 * (h - 265)) / 6) + 1.25 * crease((x - 117 + 0.3 * (h - 268)) / 7)) *
            bell((h - 263) / 36) +
          bell((u - 0.73) / 0.17) *
            (1.2 * crease((h - 27 - 20 * u + sign * 8) / 6) + 0.8 * crease((h - 5 + 15 * u) / 5))
        )
      }
      const sleeve = grid(
        b,
        'sleeves',
        cap,
        courses,
        (u: number, v: number, i: number, j: number) => {
          const root = torso[low + i][n].p
          if (!j) return root.clone()
          const a = PI * u,
            c = cos(a),
            s = sin(a),
            turn = smooth((v - 0.78) / 0.2)
          const x = mix((sign * root.x) / mm, cuff, v) - turn * (mesh ? 5 * c - 1.8 * face * s : 3 * c + 1.6 * face * s)
          const t = (x - shoulder) / (reach - shoulder)
          const center = arm
            .clone()
            .lerp(elbow, Math.min(1, (x - shoulder) / bend))
            .lerp(wrist, Math.max(0, (x - (sign * elbow.x) / mm) / (reach - (sign * elbow.x) / mm)))
          const bicep = bell((t - 0.19) / 0.21),
            compression = bell((t - 0.89) / 0.115)
          const ry = 38 + 14 * bell(t / 0.19) + 5 * bell((t - 0.61) / 0.15) - 14 * smooth((t - 0.66) / 0.34)
          const rz = 35 + 9 * bell(t / 0.16) + 4 * bell((t - 0.63) / 0.17) - 7 * smooth((t - 0.7) / 0.3)
          // The broad part of the arm carries the sleeve. From the elbow out
          // the underside hangs progressively farther from the tapering wrist.
          const wristDrop = smooth((t - 0.64) / 0.32)
          const easeY = armEase + (mesh ? 1 + 3 * turn : 1 + 5 * bicep) + 1.7 * compression
          const sag = mesh ? 3.1 + 2.9 * turn : 1.8
          const shoulderLift = mesh ? 0 : 15 * bell((t - 0.037) / 0.114)
          const elbowSlack = mesh ? 0 : 3.6 * bell((t - 0.36) / 0.105)
          const fall =
            4.7 * sin(PI * t) +
            2 -
            (mesh ? 6 : 10) * bicep -
            shoulderLift +
            0.8 * wristDrop +
            (elbowSlack + sag * smooth((t - 0.23) / 0.55)) * smooth((c + 0.05) / 1.05)
          const y = center.y - mm * ((ry + easeY) * c + fall)
          const z = center.z + mm * (face * (rz + armEase + 3 + compression * 3 + 6 * turn) * s + (mesh ? 4 : 6) * turn)
          const f = smooth(v / 0.18)
          return new Vector3(sign * x * mm, mix(root.y, y, f), mix(root.z, z, f))
        },
        !flip,
      ) as unknown as GridPanel
      sleeve.fitWeight = (u, v) => {
        const arm = mesh ? 0.42 : 0.6 - 0.52 * bell((v - 0.165) / 0.21)
        return (
          arm *
          smooth((12 - armEase) / 14) *
          smooth(v / 0.09) *
          (1 - 0.92 * smooth((v - 0.59) / 0.22) * (1 - smooth((u - 0.14) / 0.38)))
        )
      }
      sleeve.fold = (u, v, p) =>
        smooth(v / 0.09) *
        smooth((1 - v) / 0.048) *
        relief(u, (sign * p.x) / mm - shoulder, cuff - shoulder, bend, face, sign, mesh)
      panels.push(torso, sleeve)
      const arc = torso[rows].slice(0, neck + 1)
      collar[sign < 0 ? (front ? 0 : 1) : front ? 3 : 2] = flip ? arc : arc.reverse()
      bindings.push(() => {
        const side = flip ? -1 : 1
        for (const [j, row] of sleeve.entries()) {
          const v = j / courses
          // Keep the grain on the straight centre of each panel. Let the
          // cloth compress into the wrist rather than shearing the weave.
          const mid = b.uv[2 * row[cap / 2].id]
          for (const [i, {id}] of row.entries()) {
            b.uv[id * 2] -= mid
            b.uv[id * 2 + 1] = (1 - v) * (cuff - shoulder) * mm * 1.04
            const below = 1 - smooth(i / (cap * 0.42))
            const seamShade = bell((i - (mesh ? 5 : 4)) / 1.8)
            const axilla = bell((v - 0.12) / 0.22)
            const recess = (mesh ? 0.52 : 0.34) * axilla * bell((i / cap - 0.36) / 0.42)
            const gather = mesh ? 0 : 0.24 * bell((i / cap - 0.32) / 0.24) * bell((v - 0.89) / 0.071)
            b.occlusion[id] = Math.min(
              0.78,
              b.occlusion[id] + recess + gather + (0.18 + 0.3 * axilla) * below + 0.13 * seamShade,
            )
          }
        }
        band(torso[0], 10, side)
        band(sleeve[courses], mesh ? 11 : 10, side)
        tape(b, 'seams', sleeve[0], 1.6, side, false)
        if (front) {
          tape(b, 'seams', torso[rows].slice(neck), 1.5, side, false)
          tape(
            b,
            'seams',
            sleeve.map(row => row[mesh ? 5 : 4]),
            mesh ? 1.5 : 1.7,
            side,
            false,
          )
        }
      })
    }
  }
  settle(b, panels, bodyColliders(body, frame)[0].tree, 0.00235)
  for (const bind of bindings) bind()
  // Roll the neck as one continuous loop to avoid mitres at the shoulders.
  const ring = collar.flatMap(arc => arc.slice(0, -1))
  const edge = ring.map(({p, normal}, i) => {
    const a = ring[(i + ring.length - 1) % ring.length],
      c = ring[(i + 1) % ring.length]
    return {
      p: p.clone().multiplyScalar(0.72).addScaledVector(a.p, 0.14).addScaledVector(c.p, 0.14),
      normal: normal.clone().multiplyScalar(2).add(a.normal).add(c.normal).normalize(),
    }
  })
  tape(b, 'finish', [...edge, edge[0]], mesh ? 7 : 11, 1)
}
