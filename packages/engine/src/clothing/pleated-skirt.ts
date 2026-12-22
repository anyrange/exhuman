import {createPattern} from './pattern.ts'
import type {GarmentItem} from '../types/state.ts'
import type {Pattern} from '../types/patterns.ts'

export function setPleats(item: GarmentItem, enabled = true): GarmentItem {
  if (item?.type !== 'skirt' || item.pattern?.kind !== 'skirt') throw Error('Select a skirt pattern.')
  if (enabled) item.pattern.pleats ??= {count: 16, depth: 28, press: 85, stitch: 105, hem: 22}
  else delete item.pattern.pleats
  return item
}

// Short knife-pleat block. Keep front, back, side seams and waistband editable
// using exactly the same draft and region IDs as the flared block.
export function applyKnifePleats(item: GarmentItem): GarmentItem {
  if (item?.type !== 'skirt') throw Error('Choose a skirt before applying this cut.')
  item.name = 'Knife-pleated skirt'
  const pattern: Pattern = (item.pattern = createPattern('skirt'))
  pattern.spacing = 27
  pattern.block = 'knife'
  for (const panel of pattern.panels) {
    const x = 385,
      y = panel.id === 'back' ? 445 : 30
    const point = (a: number, b: number, c?: number, d?: number) =>
      c == null ? {x: x + a, y: y + b} : {x: x + a, y: y + b, cx: x + c, cy: y + d!}

    panel.points = [
      {...point(-180, 0), pin: true, elastic: panel.points[0].elastic},
      point(180, 0, 238, 72),
      point(250, 180),
      point(366, 342, 0, 352),
      point(-366, 342),
      point(-250, 180, -238, 72),
    ]
  }
  return setPleats(item)
}
