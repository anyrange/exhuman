import * as T from 'three'
import type {ContactLayout, ContactSource, SplicedAttribute} from '../types/studio.ts'

// Grow GPU buffers in blocks. Moving a tool changes the active triangle
// list, but usually needs no WebGL buffer reallocation.
export function contactSurface() {
  let geometry: T.BufferGeometry | undefined,
    layout: ContactLayout | null | undefined,
    capacity: number,
    indexCapacity: number
  function update(source: T.BufferGeometry, patch: ContactSource | null | undefined): T.BufferGeometry {
    if (!patch) return source
    const data: ContactLayout = source.userData.toWelded ? patch.uvLayout() : patch
    const {index, parents, base, weld} = data
    const count = base + parents.length / 2
    if (
      !geometry ||
      capacity < count ||
      indexCapacity < index.length ||
      !!geometry.attributes.uv !== !!source.attributes.uv
    ) {
      geometry?.dispose()
      geometry = new T.BufferGeometry()
      capacity = Math.ceil(count / 8192) * 8192
      indexCapacity = Math.ceil(index.length / 49152) * 49152
      geometry.setIndex(new T.BufferAttribute(new Uint32Array(indexCapacity), 1).setUsage(T.DynamicDrawUsage))
      for (const [key, a] of Object.entries(source.attributes as Record<string, T.BufferAttribute>)) {
        const b = new T.BufferAttribute(
          new (a.array.constructor as Float32ArrayConstructor)(capacity * a.itemSize),
          a.itemSize,
          a.normalized,
        )
        geometry.setAttribute(key, b.setUsage(T.DynamicDrawUsage))
      }
      geometry.userData.toWelded = new Uint32Array(capacity)
      layout = null
    }
    const changed = layout !== data
    if (changed) {
      geometry.index!.array.set(index)
      geometry.index!.needsUpdate = true
      geometry.setDrawRange(0, index.length)
      const ids = geometry.userData.toWelded
      for (let i = 0; i < base; i++) ids[i] = weld ? weld[i] : i
      for (let i = base, j = 0; i < count; i++, j += 2) ids[i] = ids[parents[j]]
      geometry.userData.contactLayout = data
      layout = data
    }
    for (const [key, a] of Object.entries(source.attributes as Record<string, T.BufferAttribute>)) {
      const dst = geometry.attributes[key] as SplicedAttribute,
        array = dst.array
      const points = key === 'position' ? patch.positions : key === 'normal' ? patch.normals : null
      if (points) {
        // The fitted mesh already includes pressure at its original vertices.
        // Keep live facial poses there. Only the new subdivision vertices
        // need to come from the contact simulation's snapshot.
        array.set(a.array)
        if (!weld) array.set(points.subarray(3 * base), 3 * base)
        else
          for (let i = base, j = 3 * base; i < count; i++) {
            const k = 3 * weld[i]
            array[j++] = points[k]
            array[j++] = points[k + 1]
            array[j++] = points[k + 2]
          }
      } else {
        if (!changed && a.version === dst.sourceVersion && a === dst.source) continue
        const stride = a.itemSize
        array.set(a.array)
        for (let j = 0, k = base * stride; j < parents.length; j += 2) {
          const x = parents[j] * stride,
            y = parents[j + 1] * stride
          for (let c = 0; c < stride; c++) array[k++] = (array[x + c] + array[y + c]) * 0.5
        }
        dst.sourceVersion = a.version
        dst.source = a
      }
      dst.needsUpdate = true
    }
    geometry.boundingSphere = source.boundingSphere!.clone()
    geometry.boundingSphere.radius += 0.025
    geometry.boundingBox = source.boundingBox!.clone().expandByScalar(0.025)
    return geometry
  }
  return {
    update,
    dispose() {
      geometry?.dispose()
    },
  }
}
