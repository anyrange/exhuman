import {meshPattern} from '../clothing/pattern.ts'
import {isPullover} from '../clothing/definitions.ts'
import {patternSurface, measurePattern} from '../clothing/loose.ts'
import {bodyColliders} from '../clothing/cloth-contact.ts'
import {displayMesh} from '../clothing/loose-surface.ts'
import {garmentInput, solveGarments} from '../clothing/nedo.ts'
import type {PreviewInput, PreviewKey, PreviewLayout, PreviewStats} from '../types/B12.ts'
import type {Pattern} from '../types/B22.ts'

// The section workers supply moving attachments. Only after their overlaps
// have been blended can we integrate one continuous garment trajectory.
export async function previewCloth(
  {body, items, model, rebuild}: Pick<PreviewInput, 'body' | 'items' | 'model' | 'rebuild'>,
  samples: PreviewKey[],
  layouts: PreviewLayout[],
  progress: (fraction: number) => void,
): Promise<PreviewStats | undefined> {
  const parts = []
  let layer = 0
  for (const item of items.slice().reverse()) {
    if (item.pattern) {
      const pattern = meshPattern(item.pattern as Pattern, {body, frame: model, item, layer})
      const cloth = patternSurface(pattern, item)
      const display = displayMesh(cloth, pattern)
      const slots = layouts.map(l => l.meshes.findIndex(m => m.id === item.id))
      if (slots.some((i, k) => i < 0 || layouts[k].meshes[i].count * 3 !== display.attrs.position.length))
        throw Error('The pattern changed while preparing NeDO.')
      // The solved display overwrites the same slot. Save only the raw
      // particles, so changing fabric never feeds a settled pose back in.
      const poses = samples.map(s => {
        const slot = slots[s.id!]
        s.attachments ??= []
        const raw = (s.attachments[slot] ??= s.positions[6 + slot].slice(0, cloth.positions.length))
        if (raw.length !== cloth.positions.length) throw Error('Mismatched cloth attachments.')
        return raw
      })
      parts.push({pattern, cloth, display, item, slots, poses})
    }
    if (item.pattern || item.type === 'jacket' || isPullover(item.type)) layer++
  }
  if (!parts.length) return
  const frames = samples.map(s => s.positions[0].subarray(0, body.anchor.length))
  const packet = garmentInput(body, frames, parts)
  // @ts-expect-error clothing/nedo.ts (B24) is untyped: its progress default takes no fraction
  const {read, stats} = await solveGarments(packet, undefined, progress, rebuild)
  for (let k = 0; k < samples.length; k++) {
    const s = samples[k],
      layers = []
    const tree = bodyColliders(body, {positions: frames[k]})[0].tree
    for (const [i, {cloth, display, slots, pattern}] of parts.entries()) {
      const slot = slots[s.id!]
      read(i, k, cloth.positions)
      // @ts-expect-error clothing/loose.ts (B23) is untyped: measurePattern's third parameter has no default
      measurePattern(cloth, pattern.positions)
      // @ts-expect-error clothing/loose-surface.ts (B23) is untyped: sync's layer list infers never[]
      display.sync(tree, layers)
      layers.push(cloth)
      s.positions[6 + slot].set(display.attrs.position)
      // @ts-expect-error clothing/loose-surface.ts (B23) is untyped: its inferred attrs omit strain
      s.strain[slot]!.set(display.attrs.strain)
    }
  }
  return stats
}
