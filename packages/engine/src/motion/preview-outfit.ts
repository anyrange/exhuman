import type {MotionItemCut, PreviewItem} from '../types/B12.ts'
// Standing and streamed playback rebind stocking materials from the current
// wardrobe. Keep other streamed garments conservative, including their drapes.
// The veil bakes dye into vertex colours and the ribbon bakes opacity into shadows.
export function motionOutfit(items: PreviewItem[], template: string) {
  const streamed = template === 'Sitting' || template === 'Take'
  return items.map(item => {
    const stocking = item.type === 'stocking'
    if (!item.regions || item.type === 'sunveil' || (streamed && !stocking)) return item
    const {name, region, regions, drape, authoredDrape, ...cut} = item as unknown as MotionItemCut
    // These knobs govern future pulls. Retain damageBake, even for a
    // partial run, because its vertex mask is captured in the layout.
    if (stocking) delete cut.damageProfile
    // A valid automatic settle is derived from the same cut and pose.
    // Its availability depends on how soon Dynamic was clicked. Manual
    // drapes (including pinned adjustments) always belong to the key.
    const saved = Object.hasOwn(item, 'authoredDrape') ? authoredDrape : drape
    if (saved && !item.pattern) cut.drape = saved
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

// Only these parameters are consumed after joining section workers. Keep
// thickness (other layers can touch it), the cut, pins and elastic pressure.
// An unknown setting remains a dependency by default.
export function beforePatternSolve(items: PreviewItem[]) {
  return items.map(item => {
    if (!item.pattern || !item.regions) return item
    const pattern = {...item.pattern}
    if (pattern.pleats) {
      const {hem, press, stitch, ...cut} = pattern.pleats as Record<string, unknown>
      pattern.pleats = cut
    }
    const regions = Object.fromEntries(
      Object.entries(item.regions).map(([id, region]) => {
        const {bend, weight, warp, weft, shear, damping, ...physical} = region.physical ?? {}
        return [id, {...region, physical}]
      }),
    )
    return {...item, pattern, regions} as PreviewItem
  })
}
