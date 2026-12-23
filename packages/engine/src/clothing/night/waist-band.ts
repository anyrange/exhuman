import {Vector3} from 'three'
import type {ClothPoint, Shell} from '../shell.ts'

/** Smooths a band cut from the waist and lifts it `gap` mm off the skin. Returns a way to find points on it. */
export function topBand(sheet: Shell, gap: number): (angle: number, y: number) => ClothPoint | null {
  for (const node of sheet.nodes) node.p.addScaledVector(node.out, gap * 0.001)
  sheet.normals()
  sheet.relax(24, {hold: 0.3, gap: () => gap * 0.001})
  let z = 0
  for (const {p} of sheet.nodes) z += p.z / sheet.nodes.length
  const from = new Vector3(),
    along = new Vector3()
  return (angle, y) => sheet.trim.cast(from.set(0, y * 0.001, z), along.set(Math.sin(angle), 0, Math.cos(angle)))
}
