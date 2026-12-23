import type {MotionItemCut, PreviewItem} from '../types/motion.ts'
// Standing and streamed playback rebind stocking materials from the current
// wardrobe. Keep other streamed garments conservative, including their drapes.
// The veil bakes dye into vertex colours and the ribbon bakes opacity into shadows.
export function motionOutfit(items: PreviewItem[], template: string) {
  const streamed = template === 'Sitting' || template === 'Take'
  return items.map(item => {
    const stocking = item.type === 'stocking'
    if (!item.regions || item.type === 'sunveil' || (streamed && !stocking)) return item
    const {name, region, regions, drape, ...cut} = item as MotionItemCut
    // These knobs govern future pulls. Retain damageBake, even for a
    // partial run, because its vertex mask is captured in the layout.
    if (stocking) delete cut.damageProfile
    if (drape) cut.drape = drape
    cut.regions = Object.fromEntries(
      Object.entries(regions).map(([id, entry]) => {
        const {name, material, ...settings} = entry
        if (stocking && settings.damage) {
          const {enabled, threshold, rate, hold, ...other} = settings.damage
          if (Object.keys(other).length) settings.damage = other
          else delete settings.damage
        }
        if (item.type === 'ribbon') settings.opacity = material?.opacity
        return [id, settings]
      }),
    )
    return cut
  })
}
