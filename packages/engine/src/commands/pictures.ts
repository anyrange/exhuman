// The rendered pictures the daemon serves (daemon/thumbs.ts) for the garment library.
interface PicturedGarment {
  readonly id: string
  readonly type: string
  readonly slot?: string | undefined
}

const picture = (name: string) => `/thumbs/garments/${encodeURIComponent(name)}.webp`

/**
 * A garment with a slot is pictured by its id, one without by its type. Accessories from installed
 * packs have no picture, and neither have the presets in `drawn`: the web UI draws those itself.
 */
const drawn = new Set(['plainTee', 'motoJacket', 'trousers'])

export const garmentPicture = ({id, type, slot}: PicturedGarment): string | null =>
  type === 'accessory' || drawn.has(id) ? null : picture(slot ? id : type)

export const lookPicture = (look: {readonly ref: string | number}): string => picture(`look-${look.ref}`)
