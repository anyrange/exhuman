import type {NailControlKit} from '../types/hands.ts'

/**
 * One nail's own polish in a single control: 0 has none, anything else is its sRGB number plus one.
 * It takes the hand's coat (`fingerPlateTint`, `toePlateTint`), so it shows where that is above 0.
 */
export const nailPaint = (hex: string): number => parseInt(hex.slice(1), 16) + 1

// Plate geometry is opt-in so older projects keep their original nail beds.
export function addNailControls({
  control,
  shape,
  hands,
  fingers,
  feet,
  toes,
  labels,
  digitControls,
}: NailControlKit): void {
  const start = digitControls.length
  shape(feet, 'Nails', 'toePlates', 'Raised nail plates', 0, 100, '%', 100)
  // A zero amount inherits the project's nail polish. Store sRGB bytes
  // with the plate to avoid recoloring fingers or the opposite foot.
  shape(feet, 'Nails', 'toePlateTint', 'Local polish', 0, 100)
  for (const channel of ['Red', 'Green', 'Blue']) shape(feet, 'Nails', 'toePlate' + channel, channel, 0, 255, 'sRGB', 1)
  shape(feet, 'Nails', 'toePlateGloss', 'Clearcoat gloss', -50, 50)
  shape(feet, 'Nails', 'toePlateFold', 'Cuticle and folds', -100, 100)
  shape(feet, 'Nails', 'toePlateContact', 'Sidewall definition', 0, 100)
  shape(feet, 'Nails', 'toePlateTranslucency', 'Free edge translucency', 0, 100)
  shape(feet, 'Nails', 'toePlateIvory', 'Free edge warmth', 0, 100)
  shape(feet, 'Nails', 'toePlateSatin', 'Highlight softness', 0, 100)
  for (const [i, id] of toes.entries()) {
    const group = labels[i + 5]
    shape(feet, group, id + 'NailLateral', 'Nail toward little toe', -2, 2, 'mm', 0.1)
    shape(feet, group, id + 'NailAxial', 'Nail toward tip', -2, 2, 'mm', 0.1)
    shape(feet, group, id + 'NailInset', 'Nail side margin', 0, 0.8, 'mm', 0.05)
    shape(feet, group, id + 'NailSeat', 'Nail bed depth', 0, 100)
    shape(feet, group, id + 'NailEdge', 'Free edge', -0.6, 3, 'mm', 0.1)
    shape(feet, group, id + 'NailBand', 'Pale edge width', -1, 1.3, 'mm', 0.05)
    shape(feet, group, id + 'NailBandTilt', 'Pale edge toward little toe', -26, 26, '°', 0.5)
    shape(feet, group, id + 'NailArch', 'Transverse arch', -60, 80)
    shape(feet, group, id + 'NailCurve', 'Lengthwise arch', -70, 80)
    shape(feet, group, id + 'NailThickness', 'Plate thickness', -0.2, 0.5, 'mm', 0.05)
    shape(feet, group, id + 'NailCorners', 'Corner rounding', -50, 70)
    shape(feet, group, id + 'NailTilt', 'Nail tilt', -12, 12, '°')
    shape(feet, group, id + 'NailPolish', 'Polish intensity', -100, 100)
    control(feet, group, 'paint', id + 'NailPaint', 'Own polish color', 0, 0x1000000, 'sRGB', 1)
  }
  for (const c of digitControls.slice(start)) c.plate = true

  const first = digitControls.length
  const nail = (id: string, label: string, min: number, max: number, unit?: string, step?: number) =>
    shape(hands, 'Nails', id, label, min, max, unit, step)
  nail('fingerPlates', 'Raised fingernails', 0, 100, '%', 100)
  nail('fingerPlateEdge', 'Free edge', 0, 15, 'mm', 0.1)
  nail('fingerPlateTaper', 'Tip taper', 0, 100)
  nail('fingerPlateArch', 'Transverse arch', -60, 80)
  nail('fingerPlateCurve', 'Lengthwise curve', -70, 80)
  nail('fingerPlateThickness', 'Plate thickness', -0.2, 0.6, 'mm', 0.05)
  nail('fingerPlateFold', 'Cuticle and folds', -100, 100)
  nail('fingerPlateSheer', 'Tip translucency', 0, 100)
  nail('fingerPlateCool', 'Free edge coolness', -100, 100)
  nail('fingerPlateTint', 'Local polish', 0, 100)
  for (const channel of ['Red', 'Green', 'Blue']) nail('fingerPlate' + channel, channel, 0, 255, 'sRGB', 1)
  nail('fingerPlateGloss', 'Clearcoat gloss', -50, 50)
  for (const [i, id] of fingers.entries()) {
    shape(hands, labels[i], id + 'NailRoot', 'Cuticle reach', -2, 3.2, 'mm', 0.1)
    shape(hands, labels[i], id + 'NailShoulder', 'Plate width adjustment', -20, 4)
    shape(hands, labels[i], id + 'NailEdge', 'Free edge adjustment', -4, 4, 'mm', 0.1)
    shape(hands, labels[i], id + 'NailTaper', 'Nail taper adjustment', -50, 50)
    shape(hands, labels[i], id + 'NailTilt', 'Side-to-side tilt', -12, 12, '°', 0.5)
    control(hands, labels[i], 'paint', id + 'NailPaint', 'Own polish color', 0, 0x1000000, 'sRGB', 1)
  }
  for (const c of digitControls.slice(first)) c.fingerPlate = true
}
