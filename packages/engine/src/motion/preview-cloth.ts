import {meshPattern} from '../clothing/pattern.ts'
import {isPullover} from '../clothing/definitions.ts'
import {patternSurface, measurePattern} from '../clothing/loose.ts'
import {bodyColliders} from '../clothing/cloth-contact.ts'
import {displayMesh} from '../clothing/loose-surface.ts'
import {project} from '../clothing/stretch-fit.ts'
import type {PreviewInput, PreviewKey, PreviewLayout} from '../types/motion.ts'
import type {LooseCloth} from '../types/garments.ts'
import type {Pattern} from '../types/patterns.ts'

/**
 * Draws the sewn patterns of a loop. The section workers move only their particles with the body; once
 * the sections are joined, this keeps those off the skin and refines them into the display mesh.
 */
export function hangPatterns(
  {body, items, model}: Pick<PreviewInput, 'body' | 'items' | 'model'>,
  samples: PreviewKey[],
  layouts: PreviewLayout[],
): void {
  const parts = []
  let layer = 0
  for (const item of items.slice().reverse()) {
    if (item.pattern) {
      const pattern = meshPattern(item.pattern as Pattern, {body, frame: model, item, layer})
      const cloth = patternSurface(pattern, item)
      const display = displayMesh(cloth, pattern)
      const slots = layouts.map(l => l.meshes.findIndex(m => m.id === item.id))
      if (slots.some((i, k) => i < 0 || layouts[k].meshes[i].count * 3 !== display.attrs.position.length))
        throw Error('The pattern changed while its motion was prepared.')
      parts.push({pattern, cloth, display, slots})
    }
    if (item.pattern || item.type === 'jacket' || isPullover(item.type)) layer++
  }
  if (!parts.length) return
  for (const s of samples) {
    const layers: LooseCloth[] = []
    const tree = bodyColliders(body, {positions: s.positions[0].subarray(0, body.anchor.length)})[0].tree
    for (const {cloth, display, slots, pattern} of parts) {
      const slot = slots[s.id!]
      cloth.positions.set(s.positions[6 + slot].subarray(0, cloth.positions.length))
      project(tree, cloth.positions, null, cloth.thickness)
      measurePattern(cloth, pattern.positions)
      display.sync(tree, layers)
      layers.push(cloth)
      s.positions[6 + slot].set(display.attrs.position)
      s.strain[slot]!.set(display.attrs.strain)
    }
  }
}
