// The rendered pictures the daemon serves (daemon/thumbs.ts) for the garment library.
interface PicturedGarment {
  readonly id: string
  readonly type: string
  readonly slot?: string | undefined
}

const picture = (name: string) => `/thumbs/garments/${encodeURIComponent(name)}.webp`

/** Presets without a product shot. The web UI draws a flat of them itself. */
export const drawn: ReadonlySet<string> = new Set([
  'plainTee',
  'motoJacket',
  'leatherJacket',
  'trousers',
  'halterTop',
  'capri',
  'canvasLow',
  'buttonClip',
  'jeans',
  'slimJeans',
  'looseJeans',
  'chinos',
  'taperedChinos',
  'ribSweater',
  'plainHoodie',
  'buttonShirt',
  'openShirt',
  'crewTee',
  'scoopTank',
  'pleatedMidi',
  'flareDress',
  'satinSlip',
  'lowSneakers',
  'laceShoes',
  'loafers',
  'ankleBoots',
  'combatBoots',
])

/**
 * A garment with a slot is pictured by its id, one without by its type. Accessories from installed
 * packs and the `drawn` presets have no picture.
 */
export const garmentPicture = ({id, type, slot}: PicturedGarment): string | null =>
  type === 'accessory' || drawn.has(id) ? null : picture(slot ? id : type)

export const lookPicture = (look: {readonly ref: string | number}): string => picture(`look-${look.ref}`)
