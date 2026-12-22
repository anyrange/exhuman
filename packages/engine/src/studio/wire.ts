import * as T from 'three'
import type {WireBody, WireMesh} from '../types/studio.ts'
import type {ContactLayout} from '../types/studio.ts'
export function createWire(body: WireBody, mesh: WireMesh) {
  const {quads, baseIndex, indices} = body
  const edges: number[] = []
  const n = quads ? 4 : 3,
    source = quads || indices
  for (let i = 0; i < source.length; i += n)
    for (let j = 0; j < n; j++) {
      let a = source[i + j],
        b = source[i + ((j + 1) % n)]
      if (quads) {
        a = baseIndex[a]
        b = baseIndex[b]
      }
      if (a < b) edges.push(a, b)
    }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(new T.BufferAttribute(Uint32Array.from(edges), 1))
  const mat = new T.LineBasicMaterial({color: 0x26223f, transparent: true, opacity: 0.6, depthWrite: false})
  const lines = new T.LineSegments(geometry, mat)
  lines.frustumCulled = false
  lines.name = 'Topology guides'
  lines.renderOrder = 3
  lines.visible = false
  let refined: T.BufferGeometry | undefined, layout: ContactLayout | undefined
  function update(visible: boolean): void {
    lines.visible = visible
    mesh.material.polygonOffset = visible
    mesh.material.polygonOffsetFactor = 1
    mesh.material.polygonOffsetUnits = 1.5
    if (!visible) return
    const position = mesh.geometry.attributes.position,
      data = mesh.geometry.userData.contactLayout as ContactLayout | undefined
    if (!data) {
      lines.geometry = geometry
      geometry.setAttribute('position', position)
      return
    }
    if (data !== layout) {
      const count = data.index.length * 2
      if (!refined || count > refined.index!.count) {
        refined?.dispose()
        refined = new T.BufferGeometry()
        refined.setIndex(new T.BufferAttribute(new Uint32Array(Math.ceil(count / 98304) * 98304), 1))
      }
      const out = refined.index!.array,
        tri = data.index
      let k = 0
      for (let i = 0; i < tri.length; i += 3) {
        const a = tri[i],
          b = tri[i + 1],
          c = tri[i + 2]
        if (a < b) {
          out[k++] = a
          out[k++] = b
        }
        if (b < c) {
          out[k++] = b
          out[k++] = c
        }
        if (c < a) {
          out[k++] = c
          out[k++] = a
        }
      }
      refined.setDrawRange(0, k)
      refined.index!.needsUpdate = true
      layout = data
    }
    refined!.setAttribute('position', position)
    lines.geometry = refined!
  }
  function dispose() {
    lines.removeFromParent()
    refined?.dispose()
    geometry.dispose()
    mat.dispose()
  }
  return {lines, update, dispose}
}
