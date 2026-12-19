import {Mesh, Group, MeshStandardMaterial} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import type {EpicArchive} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'

// Studio prop. The front edge leaves room to tuck the heels back.
export function studioSeat(body: Pick<EpicArchive, 'jointNames'>) {
  const group = new Group()
  group.name = 'Studio sofa'
  group.visible = false
  group.rotation.y = 0.11
  const hip = body.jointNames.indexOf('thigh_l') * 3
  function part(w: number, h: number, d: number, r: number, color: number, x: number, y: number, z: number): void {
    const mesh = new Mesh(new RoundedBoxGeometry(w, h, d, 4, r), new MeshStandardMaterial({color, roughness: 0.87}))
    mesh.castShadow = mesh.receiveShadow = true
    mesh.position.set(x, y, z)
    group.add(mesh)
  }
  part(1.46, 0.21, 0.51, 0.042, 0x565665, 0, 0.218, -0.106)
  part(1.35, 0.064, 0.46, 0.018, 0x2d2d36, 0, 0.093, -0.101)
  for (const sign of [-1, 1]) {
    part(0.726, 0.124, 0.52, 0.04, 0x7d7c89, 0.365 * sign, 0.376, -0.076)
    part(0.734, 0.46, 0.156, 0.055, 0x747481, 0.366 * sign, 0.568, -0.32)
    part(0.12, 0.45, 0.58, 0.045, 0x6d6c79, 0.78 * sign, 0.369, -0.109)
    for (const z of [-0.3, 0.08]) part(0.065, 0.09, 0.064, 0.012, 0x34313a, sign * 0.68, 0.045, z)
  }
  return {
    group,
    update(m: Pick<EpicFrame, 'seated' | 'joints'>): void {
      group.visible = !!m.seated
      if (!group.visible) return
      group.scale.setScalar(m.joints[hip + 1] / 0.537)
      group.position.set(0, 0, m.joints[hip + 2])
    },
    dispose() {
      for (const mesh of group.children as Mesh<RoundedBoxGeometry, MeshStandardMaterial>[]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    },
  }
}
