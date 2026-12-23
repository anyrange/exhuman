import {surfaceFamily} from '../clothing/definitions.ts'
import {fullFitKey} from '../clothing/drape.ts'
import {createLayer} from '../clothing/layers.ts'
import {fittedBandKeys} from '../clothing/contact.ts'
import {garmentSurfaces} from './contact.ts'
import type {GarmentItem} from '../types/state.ts'
import type {OutfitContext, OutfitFrame, OutfitRecord, SavedOutfit, SurfaceLayer} from '../types/hair.ts'

// Hiding clothing in the viewport does not unequip it. In particular,
// Dynamic replaces the visible garment groups with an interpolated frame.
// Keep the corresponding static drape, or fit detached layers when opening
// a project that has never been shown dressed. Never alter the playhead.
export function fittedOutfit(
  ctx: OutfitContext,
  records: Map<string, OutfitRecord>,
  make: (...args: unknown[]) => OutfitRecord['instance'] = createLayer as unknown as (
    ...args: unknown[]
  ) => OutfitRecord['instance'],
) {
  let saved: SavedOutfit | null | undefined
  function worn(): GarmentItem[] {
    return ctx.s.wardrobe?.items.filter(item => item.visible && surfaceFamily(item) !== 'jewelry') ?? []
  }
  function key(frame: OutfitFrame, items: GarmentItem[]): string {
    return JSON.stringify([
      frame.rotations && fullFitKey(frame.rotations),
      frame.joints && fullFitKey(frame.joints),
      items.map(i => [
        i.id,
        i.type,
        i.side,
        i.pattern,
        i.drape?.key,
        Object.values(i.regions).map(r => [r.fit, r.physical, r.contact]),
      ]),
    ])
  }
  function remember(frame: OutfitFrame): void {
    if (frame.preview) return
    // Live clips move the same vertex buffers. Dynamic uses its own group.
    if (frame.loadPreview || frame.hairPlayback || ctx.motion.active) {
      saved = null
      return
    }
    const items = worn()
    if (!items.length) {
      saved = null
      return
    }
    const layers: SurfaceLayer[] = []
    // Match layer creation order and detached fitting, inside to outside.
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i],
        group = records.get(item.id)?.instance.group
      if (!group?.visible) {
        saved = null
        return
      }
      layers.push(...garmentSurfaces(group))
    }
    saved = {key: key(frame, items), rest: frame.rest, layers}
  }
  function read(frame: OutfitFrame): SurfaceLayer[] {
    const items = worn()
    if (!items.length) {
      saved = null
      return []
    }
    const id = key(frame, items)
    if (saved?.rest === frame.rest && saved?.key === id) return saved.layers
    const layers: SurfaceLayer[] = [],
      cloth: unknown[] = [],
      instances: OutfitRecord['instance'][] = []
    const bands = fittedBandKeys(ctx.s.wardrobe)
    try {
      for (const item of items.reverse()) {
        const g = make(ctx.runtime.root, item, frame, cloth.length, () => frame)
        instances.push(g)
        g.update(frame, item, 0, '', cloth, null, item.type === 'skirt' || item.type === 'dress' ? bands : null)
        if (g.cloth) cloth.push(g.cloth)
        layers.push(...garmentSurfaces(g.group))
      }
      saved = {key: id, rest: frame.rest, layers}
      return layers
    } finally {
      for (const instance of instances) instance.dispose()
    }
  }
  return {
    remember,
    read,
    clear() {
      saved = null
    },
  }
}
