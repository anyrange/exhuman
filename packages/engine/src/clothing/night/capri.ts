import {Vector3} from 'three'
import type {FitRegions} from '../../types/state.ts'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {hemLine, sewSheet, skinCut, turnedEdge} from '../skin-cut.ts'
import {bell, crease, mix, smooth} from '../sand-finish.ts'
export {finish} from './longTee.ts'
export {skinPose as pose} from '../skin-cut.ts'
export const recut = true

const jersey = {
  fabric: 'jersey',
  color: '#17181a',
  material: {roughness: 0.82, weaveNormalStrength: 0.3, weaveContrast: 0.1, weaveTiling: 18},
}
export const regions = {
  whole: {...jersey, name: 'Whole', fit: {length: 100, height: 50}},
  body: {...jersey, name: 'Body'},
  finish: {...jersey, name: 'Edges'},
}

const {abs, atan2, sqrt, PI} = Math
const meet = (a: number, b: number, r: number) => 0.5 * (a + b - sqrt((a - b) ** 2 + r * r))

// Second-skin leggings to below the knee. The waistband dips to a V in front, and an opening on each
// hip leaves a narrow band above it. Lengths are metres on a 34.5 cm waist to nape.
export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const {whole} = item.regions as FitRegions<{whole: {length: number; height: number}}>
  const joint = (name: string) => new Vector3().fromArray(frame.joints, body.jointNames.indexOf(name) * 3)
  const pelvis = joint('pelvis'),
    knee = joint('calf_l'),
    ankle = joint('foot_l'),
    hip = joint('thigh_l')
  const scale = (joint('neck_01').y - b.waist) / 0.345
  const hem = mix(knee.y, ankle.y, 0.14) - ((whole.fit.length - 100) / 100) * (hip.y - ankle.y) * 0.62
  const rise = (whole.fit.height - 50) * 0.0014
  const sheet = skinCut(
    body,
    frame,
    p => {
      const x = abs(p.x) / scale,
        y = (p.y - b.waist) / scale,
        z = (p.z - pelvis.z) / scale
      if (y > 0.05 || x > 0.29) return -0.1
      const around = atan2(x, z) / PI
      const top =
        rise - mix(0.083 + 0.075 * Math.max(0, 1 - Math.hypot(x, 0.008) / 0.13), 0.089, smooth((around - 0.5) / 0.2))
      const opening = meet(
        meet(top - 0.021 - y, y - rise + 0.187, 0.022),
        meet((around - 0.165) * 0.42, (0.64 - around) * 0.42, 0.01),
        0.03,
      )
      return Math.min(top - y, -opening, (p.y - hem) / scale)
    },
    {tension: 40},
  )
  // Short gathers where the hem grips the calf, and across the back of the knee.
  for (const {p, normal, edge} of sheet.nodes) {
    if (edge) continue
    const h = (p.y - hem) / scale,
      side = Math.sign(p.x)
    const twist = 0.006 * Math.sin(atan2(p.x - side * knee.x, p.z - knee.z) * 2 + side)
    const rolls =
      bell((h - 0.034) / 0.022) * (crease((h - 0.022 + twist) / 0.0045) + 0.8 * crease((h - 0.042 - twist) / 0.005))
    p.addScaledVector(normal, 0.0011 * scale * Math.max(0, rolls))
  }
  sewSheet(b, 'body', sheet, p => {
    // The chart turns around the body at the hips and around each leg below them, without a seam.
    const leg = smooth((hip.y - p.y) / (0.16 * scale))
    return [abs(atan2(abs(p.x) - leg * hip.x, p.z - pelvis.z)) * mix(0.15, 0.085, leg) * scale, p.y]
  })
  for (const edge of sheet.edges) turnedEdge(b, 'finish', hemLine(edge))
}
