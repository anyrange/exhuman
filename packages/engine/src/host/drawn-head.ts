import type {Mesh, Object3D} from 'three'
import type {DrawnHead, HeadSurface} from '../clothing/hair-clip.ts'
import type {BodyFrame} from '../types/frame.ts'
import type {Stage} from '../types/stage.ts'

/** The head as the figure draws it now, or nothing for a body without a portrait. */
export function drawnHead({body, studio}: Stage['figure'], frame: BodyFrame): DrawnHead | undefined {
  const portrait = studio?.root.parent
  if (!studio || !portrait) return
  const hair: HeadSurface[] = [],
    fibers = studio.root.visible && studio.view?.fibers
  for (const child of portrait.children)
    if (child !== studio.root && moulded.has(child.name)) child.traverseVisible(object => addMoulded(hair, object))
  return {
    matrix: portrait.matrix,
    body: {positions: frame.positions, index: body.triangles},
    rest: frame.restPositions,
    strands: fibers ? {out: fibers.out, points: fibers.out.length / fibers.ids.length / 3} : null,
    hair,
  }
}
const moulded = new Set(['Swept crop', 'Pinned bun'])
function addMoulded(hair: HeadSurface[], object: Object3D): void {
  const {isMesh, geometry} = object as Mesh
  const position = isMesh && geometry.attributes.position
  if (position && geometry.index) hair.push({positions: position.array, index: geometry.index.array})
}
