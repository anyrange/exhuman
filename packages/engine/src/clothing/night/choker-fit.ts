import {Vector3} from 'three'
import type {ClothTree, NecklineFrame, NightBody, NightCordBuilder, NightFrame} from '../../types/B17.ts'
import {wire} from './hipChain-hardware.ts'
import {bodyColliders} from '../cloth-contact.ts'

const {sin, cos, PI} = Math
export const tau = 2 * PI

// Radial sweeps give each wearer their own neckline. Leave enough room for
// the wire cross-section when the final collision pass offsets the garment.
export function neckline(body: NightBody, frame: NightFrame): NecklineFrame {
  const neck = new Vector3().fromArray(frame.joints, body.jointNames.indexOf('neck_01') * 3)
  const top = new Vector3().fromArray(frame.joints, body.jointNames.indexOf('neck_02') * 3)
  const tree = bodyColliders(body, frame)[0].tree as ClothTree
  function ring(a: number, h: number, pad: number): Vector3 {
    const center = neck.clone().lerp(top, h / (top.y - neck.y))
    const dir = new Vector3(sin(a), 0, cos(a))
    const t = tree.sweep(center.x + dir.x * 0.16, center.y, center.z + dir.z * 0.16, -dir.x * 0.16, 0, -dir.z * 0.16, 0)
    return center.addScaledVector(dir, 0.16 * (1 - t) + pad)
  }
  return {neck, tree, ring}
}

// Sweep a closed profile around a closed path. Reuse the first row and column
// so highlights across the closure are continuous, even at close range.
export function sweep(
  b: NightCordBuilder,
  key: string,
  n: number,
  m: number,
  sample: (a: number, j: number) => Vector3,
): void {
  const first = b.regions.length
  let u = 0,
    anchor: Vector3 | undefined
  for (let i = 0; i < n; i++) {
    let v = 0,
      prev: Vector3 | undefined
    for (let j = 0; j < m; j++) {
      const p = sample((i * tau) / n, j)
      if (!j) {
        if (anchor) u += p.distanceTo(anchor)
        anchor = p
      } else v += p.distanceTo(prev!)
      b.vertex(key, p, u, v)
      prev = p
      const a = first + i * m,
        c = first + ((i + 1) % n) * m,
        k = (j + 1) % m
      b.quad(a + j, c + j, c + k, a + k)
    }
  }
}

export const cordSides = 7
export function cord(b: NightCordBuilder, key: string, path: Vector3[], radius: number): void {
  // The valley between the skin and the cord receives less ambient light.
  // The negative sine side of the section faces inward around the neck.
  wire(
    b,
    key,
    path,
    new Vector3(0, 1, 0),
    radius,
    cordSides,
    true,
    // @ts-expect-error hipChain-hardware.ts (B18) is untyped: wire's shade default infers null
    (_: number, a: number) => 0.1 + 0.52 * Math.max(0, -sin(a)),
  )
}
