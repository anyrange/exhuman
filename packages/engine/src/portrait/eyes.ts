import * as T from 'three'
import {diameter, irisCentre} from './iris.ts'
import {cornea} from './cornea.ts'
import {Surface, PI, sin, min, max, lerp, smooth, sq, random, path} from './surface.ts'
import {createBrows} from './brows.ts'
import {lashTop, lashBottom} from './pigment.ts'
import type {PortraitHead, PortraitOptions, PortraitSource} from '../types/portrait.ts'

const eyeRadius = diameter / 2

function eye(data: PortraitSource, group: T.Object3D, side: number): ReturnType<typeof cornea>['update'] {
  const [cx, cy] = irisCentre(side)
  const x = 32 * side,
    y = 9.83,
    z = 94.8
  const globe = new T.SphereGeometry(eyeRadius * 0.001, 72, 46)
  const {position: p, uv, normal} = globe.attributes
  const n = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) * 1000,
      b = p.getY(i) * 1000
    if (p.getZ(i) > 0) {
      const c = p.getZ(i) * 1000
      const shape = max(0, 1 - (sq(a - cx) + sq(b - cy)) / 42)
      const gradient = (4 * 0.765 * shape) / 42
      n.set(a / c + (a - cx) * gradient, b / c + (b - cy) * gradient, 1).normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
      p.setZ(i, p.getZ(i) + 0.001 * 0.765 * shape * shape)
    }
    uv.setXY(i, 0.5 + a / (2 * eyeRadius), 0.5 + b / (2 * eyeRadius))
  }
  const origin = new T.Vector3(x * 0.001, 1.6 + y * 0.001, z * 0.001)
  const {material, update} = cornea(data, side, origin)
  const mesh = new T.Mesh(globe, material)
  mesh.name = side < 0 ? 'Right eye' : 'Left eye'
  mesh.position.copy(origin)
  group.add(mesh)
  return update
}

function lashes(data: PortraitSource, mesh: Surface, side: number, m: number): void {
  const rand = random(side < 0 ? 22713 : 73622)
  const q = new T.Vector3()
  for (const isTop of [true, false]) {
    const arc = path(data.anchor, isTop ? lashTop : lashBottom)
    const count = isTop ? 108 : 68
    for (let i = 0; i < count; i++) {
      const t = (i + rand() * 0.9) / count
      arc.getPointAt(t, q)
      const grow = smooth(0, 0.25, t) * (1 - 0.53 * smooth(0.823, 1, t))
      const curl = (0.27 + grow * 0.73) * (0.53 + 0.42 * rand()) * (1 - m * 0.237)
      const dx = (t - 0.25) * (isTop ? 6.83 : 3.57) * (1 - m * 0.281) + (rand() - 0.5) * 1.33
      const dy = isTop ? (0.57 + 1.45 * t) * curl : -(0.53 + 1.25 * rand()) * curl
      const dz = (isTop ? 5.1 : 2.37) * curl
      const w = (isTop ? 0.136 : 0.071) * (0.49 + 0.56 * rand()) * (0.68 + 0.48 * grow)
      const shade = (isTop ? 0.152 : 0.66) * (0.72 + 0.59 * rand())
      for (let j = 0; j <= 6; j++) {
        const u = j / 6,
          wide = w * (1 - u * u * 0.99)
        const x = q.x + dx * u * 0.82
        const y =
          q.y +
          (isTop ? 0 : 0.09) +
          dy * u +
          (isTop ? 1.17 : -0.31) * curl * u * u -
          (isTop ? 0.32 : -0.042) * sin(u * PI)
        const z = q.z - (isTop ? 0.19 : 0.094) + dz * (0.62 * u + 0.38 * sin(PI * 0.5 * u))
        for (const s of [-1, 1]) {
          mesh.vertex((x + s * wide) * side, y - s * wide * (t - 0.25), z - s * wide * 0.31, 0.5 + s * 0.5, u, shade)
        }
        if (j) mesh.connect(mesh.size - 4, 2, side < 0)
      }
    }
  }
}

export function eyes(
  data: PortraitSource,
  parent: T.Object3D,
): {
  update(m: number, options: PortraitOptions, head: PortraitHead | undefined, pupil?: number): void
  materials: (T.Material | T.Material[])[]
} {
  const group = new T.Group()
  group.name = 'Eyes'
  parent.add(group)
  const fibres = new T.Group()
  fibres.name = 'Brows and lashes'
  parent.add(fibres)
  const lash0 = new Surface(),
    lash1 = new Surface()
  const irises: ReturnType<typeof eye>[] = []
  for (const side of [-1, 1]) {
    irises.push(eye(data, group, side))
    lashes(data, lash0, side, 0)
    lashes(data, lash1, side, 1)
  }
  const lineMat = new T.MeshStandardMaterial({color: 0x2f1b16, roughness: 0.77, vertexColors: true, side: T.DoubleSide})
  lineMat.name = 'Lashes'
  lineMat.transparent = true
  lineMat.depthWrite = false
  lineMat.opacity = 0.83
  lineMat.onBeforeCompile = shader => {
    shader.vertexShader =
      'varying vec2 vStrand;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvStrand=uv;')
    shader.fragmentShader =
      'varying vec2 vStrand;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      diffuseColor.a*=1.-.59*smoothstep(.52,1.,vStrand.y);
      diffuseColor.a*=1.-.46*smoothstep(.26,.5,abs(vStrand.x-.5));
      #include <opaque_fragment>`,
      )
  }
  const browMat = createBrows(fibres)
  const mesh = lash0.mesh('Lashes', lineMat)
  fibres.add(mesh)
  const attr = mesh.geometry.attributes.position
  function setLashes(m: number): void {
    for (let i = 0; i < lash0.p.length; i++) attr.array[i] = lerp(lash0.p[i], lash1.p[i], m)
    attr.needsUpdate = true
    mesh.geometry.computeVertexNormals()
    mesh.geometry.computeBoundingSphere()
  }
  const clay = new T.MeshStandardMaterial({color: new T.Color(0.48, 0.477, 0.485), roughness: 0.72})
  clay.name = 'Sculpt'
  const materials = group.children.map(obj => (obj as T.Mesh).material)
  let prev: number | undefined
  return {
    update(m: number, options: PortraitOptions, head: PortraitHead | undefined, pupil: number = 0): void {
      const {mode, hairColor, browColor} = options
      for (const iris of irises) iris(options, head, pupil)
      fibres.visible = mode === 'studio'
      ;(group.children as T.Mesh[]).forEach((obj, i) => {
        obj.material = mode === 'studio' ? materials[i] : clay
      })
      if (prev !== m) {
        setLashes(m)
        prev = m
      }
      const y = 0.21 * hairColor.r + 0.72 * hairColor.g + 0.07 * hairColor.b
      browMat.color.set(browColor ?? hairColor)
      const shade = 0.21 * browMat.color.r + 0.72 * browMat.color.g + 0.07 * browMat.color.b
      browMat.color.multiplyScalar(1.82 / (1 + 3.37 * shade))
      lineMat.color.copy(hairColor).multiplyScalar(5.14 / (1 + 21 * y))
      for (const mat of [browMat, lineMat])
        for (const c of ['r', 'g', 'b'] as const) mat.color[c] = min(1, max(0.008, mat.color[c]))
    },
    materials: [clay, ...materials],
  }
}
