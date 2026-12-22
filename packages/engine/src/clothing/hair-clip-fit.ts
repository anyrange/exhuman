// The settings of the button hair clip (hair-clip.ts). The wardrobe reads them without the geometry.
import type {GarmentItem} from '../types/state.ts'

export const clipRegions = {
  whole: {
    name: 'Whole',
    fabric: 'woven',
    color: '#c23b36',
    fit: {around: 58, height: 40, scale: 100, turn: 0, offset: 0},
  },
  button: {name: 'Button', fabric: 'woven', color: '#c23b36', material: {roughness: 0.32}},
  thread: {name: 'Thread', fabric: 'woven', color: '#f1e6d2', material: {roughness: 0.85}},
  clip: {name: 'Clip', fabric: 'woven', color: '#cfccc6', material: {metalness: 0.92, roughness: 0.27}},
}
/** The drawn regions, in material order. */
export const clipParts = ['button', 'thread', 'clip'] as const

/** Where a clip sits: degrees around from the face, height 0 (ears) to 100 (crown), size in %, roll. */
export type ClipFit = {around: number; height: number; scale: number; turn: number; offset: number}

// The first clips spread over both temples, so that several added in a row never share a place.
const places: readonly [side: 'left' | 'right', around: number, height: number][] = [
  ['left', 58, 40],
  ['right', 58, 40],
  ['left', 82, 34],
  ['right', 82, 34],
  ['left', 40, 62],
  ['right', 40, 62],
]
export function placeClip(item: GarmentItem, worn: readonly GarmentItem[]): void {
  const taken = worn.filter(i => i !== item && i.type === item.type)
  const free = places.find(
    ([side, around, height]) =>
      !taken.some(({side: s, regions: {whole}}) => {
        const fit = whole.fit as ClipFit
        return s === side && Math.abs(fit.around - around) < 18 && Math.abs(fit.height - height) < 18
      }),
  )
  if (!free) return
  item.side = free[0]
  Object.assign(item.regions.whole.fit, {around: free[1], height: free[2]})
}
