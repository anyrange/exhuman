import type {BufferGeometry} from 'three'
import type {IndexArrayConstructor} from '../types/wardrobe.ts'
import {BufferAttribute, DynamicDrawUsage} from 'three'

// Shadows and color alternate within a frame. Give each list its own
// element buffer so switching passes doesn't re-upload either list.
export function previewIndexBuffer(geometry: BufferGeometry, name = '_previewIndex'): BufferAttribute {
  const master = geometry.index!,
    dispose = geometry.dispose
  const compact = new BufferAttribute(
    new (master.array.constructor as IndexArrayConstructor)(master.count),
    1,
  ).setUsage(DynamicDrawUsage)
  // Three releases only the current index and registered attributes on
  // disposal. Expose the spare only during cleanup, never as a vertex input.
  geometry.dispose = function (this: BufferGeometry) {
    this.setAttribute(name, this.index === master ? compact : master)
    try {
      dispose.call(this)
    } finally {
      this.deleteAttribute(name)
    }
  }
  return compact
}
