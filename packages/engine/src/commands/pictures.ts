// The rendered pictures the daemon serves (daemon/thumbs.ts) for the garment library.
interface PicturedGarment {
  readonly id: string
  readonly type: string
  readonly slot?: string | undefined
}

const picture = (name: string) => `/thumbs/garments/${encodeURIComponent(name)}.webp`

/**
 * A garment with a slot is pictured by its id, one without by its type. Accessories from installed
 * packs have no picture, and neither has the plain tee, an exhuman preset.
 */
export const garmentPicture = ({id, type, slot}: PicturedGarment): string | null =>
  type === 'accessory' || id === 'plainTee' ? null : picture(slot ? id : type)

export const lookPicture = (look: {readonly ref: string | number}): string => picture(`look-${look.ref}`)
