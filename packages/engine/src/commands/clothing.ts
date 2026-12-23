import {FIT_RANGES} from '@exhuman/contracts'
import {addAccessory, addGarmentPreset, garmentPresets, makeLook} from '../clothing/atelier.ts'
import {wearOutfit} from '../clothing/outfits.ts'
import {editRegion, fabrics, removeGarment, setFabric} from '../clothing/wardrobe.ts'
import {canSettle} from '../clothing/settle-garment.ts'
import {nightLooks} from '../content/night.ts'
import type {GarmentItem, Wardrobe} from '../types/state.ts'
import {garmentNotes} from './garment-notes.ts'
import {loose, pick, unknownChoice} from './controls.ts'
import type {CommandHandlers} from './handler.ts'

/** A garment preset as the commands list it. The starter garments have no accessory record. */
export interface GarmentPreset {
  id: string
  type: string
  name: string
  slot?: string
  accessory?: unknown
}
export const presets: readonly GarmentPreset[] = garmentPresets

function libraryGarment(wanted: string): GarmentPreset {
  const preset =
    presets.find(p => p.id === wanted) ??
    presets.find(p => loose(p.id) === loose(wanted) || loose(p.name) === loose(wanted))
  if (preset) return preset
  const choices = presets.map(p => ({id: p.id, name: p.name, about: garmentNotes[p.id]}))
  throw Error(unknownChoice('garment', wanted, choices))
}

const nameOf = (item: GarmentItem): string => item.name ?? item.type

const matches = (item: GarmentItem, ref: string): boolean =>
  loose(item.preset ?? '') === loose(ref) || loose(item.name ?? '') === loose(ref) || loose(item.type) === loose(ref)

/** The worn garment that `ref` names: an id first, then a preset, name or type. */
function worn(wardrobe: Wardrobe | undefined, ref: string): GarmentItem {
  const items = wardrobe?.items ?? []
  const item = items.find(i => i.id === ref) ?? items.find(i => matches(i, ref))
  if (!item) throw Error('No garment "' + ref + '" in the outfit.')
  return item
}

function regionOf(item: GarmentItem, region: string) {
  const found = item.regions[region]
  if (!found)
    throw Error('Region "' + region + '" not on ' + nameOf(item) + '. Regions: ' + Object.keys(item.regions).join(', '))
  return found
}

export const clothingHandlers = {
  'clothing.list': (h, input) => {
    const {ctx} = h
    const items = (ctx.s.wardrobe?.items ?? []).map(item => ({
      id: item.id,
      name: nameOf(item),
      type: item.type,
      preset: item.preset ?? null,
      visible: item.visible !== false,
      ...(item.type === 'buttonClip' ? {side: item.side} : {}),
      color: item.regions?.whole?.material?.color ?? null,
      fabric: item.regions?.whole?.fabric ?? null,
      regions: Object.keys(item.regions ?? {}),
      fit: ctx.clothing.restStatus(item.id) ?? null,
      ...(canSettle(item) ? {loose: true} : {}),
      ...(input.regions
        ? {
            detail: Object.fromEntries(
              Object.entries(item.regions ?? {}).map(([k, {fabric, fit, material}]) => [k, {fabric, fit, material}]),
            ),
          }
        : {}),
    }))
    return {shown: ctx.s.look.clothing !== false, items}
  },

  'clothing.params': (h, input) => {
    const preset = libraryGarment(input.garment)
    const item = makeLook({ids: [preset.id]}, h.ctx.runtime.root).items[0]!
    // The editor clamps what it writes: writing far outside a range on a copy shows where it ends.
    const ranged = (key: string, group: 'fit' | 'material', values: Readonly<Record<string, unknown>>) =>
      Object.fromEntries(
        Object.entries(values).flatMap(([name, value]): [string, {value: unknown; min?: number; max?: number}][] => {
          if (typeof value === 'boolean') return [[name, {value}]]
          // `knitVersion` says how a saved knit is drawn. It is not a setting and takes no other number.
          if (typeof value !== 'number' || name === 'knitVersion') return []
          const end = (far: number) => {
            const copy = structuredClone(item)
            editRegion(copy, key, group, name, far)
            const written: Readonly<Record<string, unknown>> = {...copy.regions[key]?.[group]}
            return Number(written[name])
          }
          return [[name, {value, min: end(-1e9), max: end(1e9)}]]
        }),
      )
    return {
      id: preset.id,
      name: nameOf(item),
      type: item.type,
      regions: Object.fromEntries(
        Object.entries(item.regions).map(([key, {fabric, fit, material}]) => [
          key,
          {
            fabric,
            color: material.color ?? null,
            fit: ranged(key, 'fit', {...fit}),
            ...(input.material ? {material: ranged(key, 'material', {...material})} : {}),
          },
        ]),
      ),
    }
  },

  'clothing.add': async (h, input) => {
    const {ctx} = h
    const preset = libraryGarment(input.garment)
    const visibleBefore = new Set((ctx.s.wardrobe?.items ?? []).filter(i => i.visible !== false).map(i => i.id))
    let added = ''
    await h.edit(
      s => {
        const item = preset.accessory ? addAccessory(s, preset) : addGarmentPreset(s, preset.id)
        if (input.color) editRegion(item, 'whole', 'material', 'color', input.color)
        added = item.id
      },
      {panel: true},
    )
    const item = worn(ctx.s.wardrobe, added)
    const hidden = (ctx.s.wardrobe?.items ?? []).filter(i => visibleBefore.has(i.id) && i.visible === false).map(nameOf)
    return {
      id: item.id,
      name: nameOf(item),
      type: item.type,
      color: item.regions?.whole?.material?.color ?? null,
      hidden,
    }
  },

  'clothing.look': async (h, input) => {
    const {ctx} = h
    const look = nightLooks.find(l => l.name.toLowerCase() === input.look.toLowerCase() || String(l.ref) === input.look)
    if (!look)
      throw Error('Unknown look "' + input.look + '". Valid: ' + nightLooks.map(l => l.name.toLowerCase()).join(', '))
    const data = makeLook(look, ctx.runtime.root)
    await h.edit(
      s => {
        wearOutfit(s, data)
        ctx.clothing.clearTests()
      },
      {panel: true},
    )
    return {look: look.name, items: (ctx.s.wardrobe?.items ?? []).map(nameOf)}
  },

  'clothing.remove': async (h, input) => {
    const {ctx} = h
    const items = ctx.s.wardrobe?.items ?? []
    const targets =
      input.garment === 'all' ? items : items.filter(i => i.id === input.garment || matches(i, input.garment))
    if (!items.length && input.garment === 'all') return {removed: [], remaining: 0}
    if (!targets.length)
      throw Error(
        'No garment "' +
          input.garment +
          '" in the outfit. Worn: ' +
          items.map(i => i.id + ' (' + nameOf(i) + ')').join(', '),
      )
    const ids = targets.map(i => i.id),
      names = targets.map(nameOf)
    await h.edit(
      s => {
        for (const id of ids) if (s.wardrobe) removeGarment(s.wardrobe, id)
      },
      {panel: true},
    )
    return {removed: names, remaining: ctx.s.wardrobe?.items.length ?? 0}
  },

  'clothing.dye': async (h, input) => {
    const {ctx} = h
    regionOf(worn(ctx.s.wardrobe, input.garment), input.region)
    await h.edit(
      s => {
        editRegion(worn(s.wardrobe, input.garment), input.region, 'material', 'color', input.color)
      },
      {panel: true},
    )
    const after = worn(ctx.s.wardrobe, input.garment)
    const color = regionOf(after, input.region).material.color
    if (color?.toLowerCase() !== input.color.toLowerCase()) throw Error('The editor rejected this dye.')
    return {id: after.id, region: input.region, color}
  },

  'clothing.fit': async (h, input) => {
    const {ctx} = h
    const item = worn(ctx.s.wardrobe, input.garment)
    const group = regionOf(item, input.region)[input.group] ?? {}
    // A key of other garments does not stop a script: it says so and fits the rest.
    const foreign = Object.keys(input.values).filter(
      k => !(k in group) && input.group === 'fit' && input.region === 'whole' && Object.hasOwn(FIT_RANGES, k),
    )
    const values = Object.fromEntries(Object.entries(input.values).filter(([k]) => !foreign.includes(k)))
    for (const k of Object.keys(values))
      if (!(k in group))
        throw Error(
          input.group +
            '.' +
            k +
            ' does not exist on ' +
            input.region +
            '. Available: ' +
            Object.keys(group).join(', '),
        )
    if (input.fabric && !Object.hasOwn(fabrics, input.fabric))
      throw Error('Unknown fabric. Valid: ' + Object.keys(fabrics).join(', '))
    if (input.side && item.type !== 'buttonClip')
      throw Error('--side moves a hair clip; ' + nameOf(item) + ' has none.')
    await h.edit(
      s => {
        const target = worn(s.wardrobe, input.garment)
        if (input.side) target.side = input.side
        if (input.fabric) setFabric(target, input.region, input.fabric)
        for (const [k, v] of Object.entries(values)) editRegion(target, input.region, input.group, k, v)
      },
      {panel: true},
    )
    const after = regionOf(worn(ctx.s.wardrobe, input.garment), input.region)
    return {
      id: item.id,
      region: input.region,
      fabric: after.fabric,
      ...(input.side ? {side: input.side} : {}),
      values: pick({...after[input.group]}, Object.keys(values)),
      ...(foreign.length
        ? {notes: [`${nameOf(item)} has no ${foreign.join(', ')}. It has: ${Object.keys(group).join(', ')}`]}
        : {}),
    }
  },

  'clothing.settle': async (h, input) => {
    const {ctx} = h
    const items = (ctx.s.wardrobe?.items ?? []).filter(i => i.visible !== false)
    const all = input.garment === 'all'
    const targets = all ? items.filter(canSettle) : [worn(ctx.s.wardrobe, input.garment)]
    if (input.clear) {
      const settled = targets.filter(i => i.drape)
      if (settled.length)
        await h.edit(
          s => {
            for (const {id} of settled) delete worn(s.wardrobe, id).drape
          },
          {panel: true},
        )
      return {settled: [], cleared: settled.map(nameOf)}
    }
    if (!targets.length)
      return {
        settled: [],
        notes: [
          items.length
            ? 'clothing.settle: nothing worn hangs loose, so nothing changed.'
            : 'clothing.settle: nothing is worn, so nothing changed.',
        ],
      }
    if (!all) {
      const [item] = targets
      if (item!.visible === false || ctx.s.look.clothing === false)
        throw Error(nameOf(item!) + ' is hidden. Show it with clothing.visible first.')
      if (!canSettle(item!)) throw Error(nameOf(item!) + ' is worn tight, so it has no loose cloth to settle.')
    }
    const solved = await ctx.clothing.settle(
      targets.map(i => i.id),
      input.amount / 100,
    )
    await h.edit(
      s => {
        for (const {id, drape} of solved) worn(s.wardrobe, id).drape = drape
      },
      {panel: true},
    )
    const round = (value: number) => Math.round(value * 10) / 10
    return {
      settled: solved.map(({id, name, seconds, stats}) => ({
        id,
        name,
        seconds: round(seconds),
        movedMm: round(stats.meanMovementMm),
        maxMm: round(stats.maxMovementMm),
        gapMm: round(stats.minGapMm),
      })),
    }
  },

  'clothing.visible': async (h, input) => {
    const {ctx} = h
    if (input.garment !== 'all') worn(ctx.s.wardrobe, input.garment)
    await h.edit(
      s => {
        if (input.garment === 'all') s.look.clothing = input.visible
        else worn(s.wardrobe, input.garment).visible = input.visible
        if (!input.visible) return
        s.look.clothing = true
        s.look.shade = 'studio'
      },
      {panel: true},
    )
    return {
      shown: ctx.s.look.clothing !== false,
      items: (ctx.s.wardrobe?.items ?? []).map(i => ({id: i.id, name: nameOf(i), visible: i.visible !== false})),
    }
  },
} satisfies CommandHandlers
