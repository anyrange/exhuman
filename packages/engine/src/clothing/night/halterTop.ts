import {Vector3} from 'three'
import type {FitRegions} from '../../types/state.ts'
import type {NightBody, NightBuilder, NightFrame, NightItem, SurfacePoint} from '../../types/night-outerwear.ts'
import {neckline} from './choker-fit.ts'
import {hemLine, sewSheet, skinCut, strap, turnedEdge} from '../skin-cut.ts'
import {bell, mix, smooth} from '../sand-finish.ts'
export {finish} from './longTee.ts'
export {skinPose as pose} from '../skin-cut.ts'
export const recut = true

const jersey = {
  fabric: 'jersey',
  color: '#17181a',
  material: {roughness: 0.84, weaveNormalStrength: 0.3, weaveContrast: 0.1, weaveTiling: 18},
}
export const regions = {
  whole: {...jersey, name: 'Whole', fit: {length: 100, height: 50}},
  body: {...jersey, name: 'Body'},
  finish: {...jersey, name: 'Edges and strap'},
}

const {abs, atan2, min, sin, sqrt, PI} = Math
/** The larger of two distances, with a fillet of radius r where the outlines meet. */
const join = (a: number, b: number, r: number) => 0.5 * (a + b + sqrt((a - b) ** 2 + r * r))

// A high-necked halter with a bare back: the front panel narrows into one strap behind the neck, and a
// band closes it below the shoulder blades. Lengths are metres on a 34.5 cm waist to nape.
export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const {whole} = item.regions as FitRegions<{whole: {length: number; height: number}}>
  const nape = new Vector3().fromArray(frame.joints, body.jointNames.indexOf('neck_01') * 3)
  const scale = (nape.y - b.waist) / 0.345
  const drop = (whole.fit.length - 100) * 0.0016,
    band = (whole.fit.height - 50) * 0.0008
  const sheet = skinCut(
    body,
    frame,
    p => {
      const x = abs(p.x) / scale,
        y = (p.y - b.waist) / scale,
        z = (p.z - nape.z) / scale
      if (y > 0.42 || y < -0.2 || x > 0.24) return -0.1
      const around = atan2(x, z) / PI
      const hem = mix(0.064, 0.026, smooth(around / 0.42)) - drop
      // The armhole sweeps from the strap to the side seam, then runs level across the back.
      const wide = 0.058 + 0.078 * smooth((0.292 - y) / 0.17) ** 1.25
      const front = min(wide - x, (z + 0.02) * 2)
      const wrap = 0.104 + band + 0.03 * bell((around - 0.3) / 0.16) - y
      const neck = 0.291 + 9.4 * x * x - y
      const panel = min(join(front, wrap, 0.024), neck, 0.322 - y)
      return min(y - hem, panel)
    },
    {tension: 72},
  )
  sewSheet(b, 'body', sheet, p => [abs(atan2(p.x, p.z - nape.z)) * 0.13 * scale, p.y])
  for (const edge of sheet.edges) turnedEdge(b, 'finish', hemLine(edge))
  // The strap leaves the two upper corners of the panel and meets behind the neck.
  const {ring, tree} = neckline(body, frame)
  const corner = sheet.edges
    .flat()
    .filter(({p}) => p.x > 0)
    .reduce((a, c) => (c.p.y > a.p.y ? c : a)).p
  const line: SurfacePoint[] = []
  const turns = 72,
    from = atan2(corner.x, corner.z - nape.z),
    low = (corner.y - nape.y) / scale - 0.003
  for (let i = 0; i <= turns; i++) {
    const a = mix(from, 2 * PI - from, i / turns),
      back = 1 - abs(a - PI) / (PI - from)
    const p = ring(a, (mix(low, 0.004, back) + 0.024 * sin(PI * back)) * scale, 0.0016)
    tree.closest(p.x, p.y, p.z, 0.05, null)
    line.push({p, normal: new Vector3(tree.nx, tree.ny, tree.nz)})
  }
  line[0].p.set(corner.x, corner.y - 0.004, corner.z)
  line[turns].p.set(-corner.x, corner.y - 0.004, corner.z)
  for (let pass = 0; pass < 16; pass++)
    for (let i = 1; i < turns; i++) {
      line[i].p.lerp(line[i - 1].p.clone().lerp(line[i + 1].p, 0.5), 0.5)
      line[i].normal
        .add(line[i - 1].normal)
        .add(line[i + 1].normal)
        .normalize()
    }
  strap(b, 'finish', line, 0.011 * scale)
}
