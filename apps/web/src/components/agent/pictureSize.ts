/** What the daemon and the models take: `MAX_PICTURE_BYTES` in apps/server/src/agents/pictures.ts. */
export const MAX_BYTES = 3.5 * 1024 * 1024
export const MAX_SIDE = 2048
export const MAX_PICTURES = 8

export interface Size {
  readonly width: number
  readonly height: number
}

/** The size within `side`, with the same proportions. Never larger than it was. */
export const fitWithin = ({width, height}: Size, side: number): Size => {
  const scale = Math.min(1, side / Math.max(width, height))
  return {width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale))}
}

export interface Encoding extends Size {
  readonly type: 'image/png' | 'image/jpeg'
  readonly quality?: number
}

const QUALITIES = [0.92, 0.85, 0.75]
const SMALLER = [0.75, 0.5]

/** How to write a picture, the best way first. The first that is small enough is taken. */
export const encodingsOf = (type: string, size: Size): ReadonlyArray<Encoding> => {
  const full = fitWithin(size, MAX_SIDE)
  // A drawing or a screenshot stays exact when it can. A photograph never fits as a PNG.
  const exact: ReadonlyArray<Encoding> = type === 'image/png' ? [{...full, type: 'image/png'}] : []
  return [
    ...exact,
    ...QUALITIES.map(quality => ({...full, type: 'image/jpeg' as const, quality})),
    ...SMALLER.map(scale => ({
      ...fitWithin(size, MAX_SIDE * scale),
      type: 'image/jpeg' as const,
      quality: 0.8,
    })),
  ]
}
