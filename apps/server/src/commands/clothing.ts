// Clothing: the pattern-garment wardrobe (add/remove/dye/fit/visibility) and After Hours looks.
import {z} from 'zod'
import {command, hexColor} from '../spec.ts'

// Ranges of the fit group keys (clothing.fit), reported by clothing.list --regions.
const FIT_RANGES: Record<string, [number, number]> = {
  ease: [-50, 100],
  length: [25, 250],
  offset: [0, 50],
  stretch: [25, 200],
  height: [0, 100],
  tilt: [-18, 18],
  scale: [20, 220],
  turn: [-180, 180],
  thickness: [0.5, 4],
  clearance: [0, 5],
}

const SETTLING_UNAVAILABLE = 'Settling unavailable'

/**
 * Translate the engine's NeDO rest-fit status into a truthful clothing.list `fit` value.
 * In the engine panel, `restStatus()` sits inside a NeDO-labelled box where `'Fit unavailable'`
 * and `'Companion'` mean optional automatic cloth settling could not run (authored garment fit and
 * `clothing.fit` still work). Hidden garments are skipped by the engine's rest queue, so any
 * pending or unavailable settling state on them is stale.
 */
export function normalizeFitStatus(fit: string | null | undefined, visible: boolean): string | null {
  if (!fit) return null
  if (fit === 'Fit unavailable' || fit === 'Companion' || fit === SETTLING_UNAVAILABLE) {
    return visible ? SETTLING_UNAVAILABLE : null
  }
  if (!visible && (fit === 'Waiting' || fit === 'Settling…')) return null
  return fit
}

const listPage = async (h: any, input: any) => {
  await h.idle()
  const {ctx} = h
  const items = (ctx.s.wardrobe?.items ?? []).map((item: any) => {
    const row: any = {
      id: item.id,
      name: item.name ?? item.type,
      type: item.type,
      preset: item.preset ?? null,
      visible: item.visible !== false,
      color: item.regions?.whole?.material?.color ?? null,
      fabric: item.regions?.whole?.fabric ?? null,
      regions: Object.keys(item.regions ?? {}),
      fit: ctx.clothing.restStatus?.(item.id) ?? null,
    }
    if (input.regions)
      row.detail = Object.fromEntries(
        Object.entries(item.regions ?? {}).map(([k, r]: any) => [
          k,
          {fabric: r.fabric, fit: r.fit, material: r.material},
        ]),
      )
    return row
  })
  return {shown: ctx.s.look.clothing !== false, items}
}

const garmentRef = z.string().describe('Garment id from clothing.list (or its preset id / name)')

export const clothingCommands = [
  command({
    name: 'clothing.list',
    group: 'clothing',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'The worn garments (outermost first): id, name, type, visible, regions, colors, fit status.',
    input: z.object({regions: z.boolean().default(false).describe("Include each region's fit/material values")}),
    output: z.object({shown: z.boolean(), items: z.array(z.any()), fitRanges: z.any().optional()}),
    examples: [{cli: '--session hero clothing.list'}, {cli: '--session hero clothing.list --regions true'}],
    async run(env, input) {
      const out = (await env.page(listPage, input)) as {
        shown: boolean
        items: Array<{visible: boolean; fit: string | null; [key: string]: unknown}>
      }
      const items = out.items.map(item => ({
        ...item,
        fit: normalizeFitStatus(item.fit, out.shown && item.visible),
      }))
      return input.regions ? {shown: out.shown, items, fitRanges: FIT_RANGES} : {shown: out.shown, items}
    },
  }),
  command({
    name: 'clothing.add',
    group: 'clothing',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary:
      'Add a garment, shoe or accessory from the library (catalog.list garments); conflicting pieces are hidden.',
    description:
      'Same as clicking a card in Clothing → Library. Garments are fitted to the current body and pose in the browser. Settling loose cloth over lower layers needs the optional native cloth solver (not installed by exhuman); without it the authored tailored fit is used.',
    input: z.object({
      garment: z.string().describe('Preset id, e.g. knitCrew, plaidMini, boots, hoodie, sweater, pleats, tights'),
      color: hexColor.optional().describe('Dye the whole garment'),
    }),
    output: z.object({id: z.string(), name: z.string(), type: z.string(), hidden: z.array(z.string())}),
    positional: ['garment'],
    examples: [{cli: '--session hero clothing.add hoodie --color #3d5a80'}, {cli: '--session hero clothing.add boots'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const loose = (t: string) =>
        String(t)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      const preset =
        m.garmentPresets.find((p: any) => p.id === input.garment) ??
        m.garmentPresets.find(
          (p: any) => loose(p.id) === loose(input.garment) || loose(p.name) === loose(input.garment),
        )
      if (!preset)
        throw Error(
          'Unknown garment "' + input.garment + '". Valid: ' + m.garmentPresets.map((p: any) => p.id).join(', '),
        )
      const visibleBefore = new Set(
        (ctx.s.wardrobe?.items ?? []).filter((i: any) => i.visible !== false).map((i: any) => i.id),
      )
      let added: any
      await h.edit(
        (s: any) => {
          added = preset.accessory ? m.addAccessory(s, preset) : m.addGarmentPreset(s, preset.id)
          if (input.color) m.editRegion(added, 'whole', 'material', 'color', input.color)
        },
        {panel: true},
      )
      const item = ctx.s.wardrobe.items.find((i: any) => i.id === added.id)
      const hidden = ctx.s.wardrobe.items
        .filter((i: any) => visibleBefore.has(i.id) && i.visible === false)
        .map((i: any) => i.name ?? i.type)
      return {
        id: item.id,
        name: item.name ?? item.type,
        type: item.type,
        color: item.regions?.whole?.material?.color ?? null,
        hidden,
      }
    },
  }),
  command({
    name: 'clothing.look',
    group: 'clothing',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary:
      'Wear a complete After Hours look (heather, plum, washed, bias, tour, midnight), replacing the clothing stack.',
    input: z.object({look: z.string()}),
    output: z.object({look: z.string(), items: z.array(z.string())}),
    positional: ['look'],
    examples: [{cli: '--session hero clothing.look heather'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const look = m.nightLooks.find(
        (l: any) => l.name.toLowerCase() === input.look.toLowerCase() || String(l.ref) === input.look,
      )
      if (!look)
        throw Error(
          'Unknown look "' + input.look + '". Valid: ' + m.nightLooks.map((l: any) => l.name.toLowerCase()).join(', '),
        )
      const data = m.makeLook(look, ctx.runtime.root)
      await h.edit(
        (s: any) => {
          m.wearOutfit(s, data)
          ctx.clothing.clearTests?.()
        },
        {panel: true},
      )
      return {look: look.name, items: ctx.s.wardrobe.items.map((i: any) => i.name ?? i.type)}
    },
  }),
  command({
    name: 'clothing.remove',
    group: 'clothing',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Remove a garment from the outfit (use "all" to remove everything).',
    input: z.object({garment: garmentRef}),
    output: z.object({removed: z.array(z.string()), remaining: z.number()}),
    positional: ['garment'],
    examples: [{cli: '--session hero clothing.remove 3f2a...'}, {cli: '--session hero clothing.remove all'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const items = ctx.s.wardrobe?.items ?? []
      const loose = (t: string) =>
        String(t)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      const targets =
        input.garment === 'all'
          ? items
          : items.filter(
              (i: any) =>
                i.id === input.garment ||
                loose(i.preset ?? '') === loose(input.garment) ||
                loose(i.name ?? '') === loose(input.garment) ||
                loose(i.type) === loose(input.garment),
            )
      if (!targets.length)
        throw Error(
          'No garment "' +
            input.garment +
            '" in the outfit. Worn: ' +
            items.map((i: any) => i.id + ' (' + (i.name ?? i.type) + ')').join(', '),
        )
      const ids = targets.map((i: any) => i.id),
        names = targets.map((i: any) => i.name ?? i.type)
      await h.edit(
        (s: any) => {
          for (const id of ids) m.removeGarment(s.wardrobe, id)
        },
        {panel: true},
      )
      return {removed: names, remaining: ctx.s.wardrobe?.items.length ?? 0}
    },
  }),
  command({
    name: 'clothing.dye',
    group: 'clothing',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Dye a garment (#hex). --region whole (default) dyes every region; or a named region from clothing.list.',
    input: z.object({garment: garmentRef, color: hexColor, region: z.string().default('whole')}),
    output: z.object({id: z.string(), region: z.string(), color: z.string()}),
    positional: ['garment', 'color'],
    examples: [
      {cli: '--session hero clothing.dye hoodie #3d5a80'},
      {cli: '--session hero clothing.dye sandTop #222222 --region sleeves'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const loose = (t: string) =>
        String(t)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      const items = ctx.s.wardrobe?.items ?? []
      const find = (w: any) =>
        w.items.find((i: any) => i.id === input.garment) ??
        w.items.find(
          (i: any) =>
            loose(i.preset ?? '') === loose(input.garment) ||
            loose(i.name ?? '') === loose(input.garment) ||
            loose(i.type) === loose(input.garment),
        )
      const item = find(ctx.s.wardrobe ?? {items})
      if (!item) throw Error('No garment "' + input.garment + '" in the outfit.')
      if (!item.regions[input.region])
        throw Error(
          'Region "' +
            input.region +
            '" not on ' +
            (item.name ?? item.type) +
            '. Regions: ' +
            Object.keys(item.regions).join(', '),
        )
      await h.edit(
        (s: any) => {
          m.editRegion(find(s.wardrobe), input.region, 'material', 'color', input.color)
        },
        {panel: true},
      )
      const after = find(ctx.s.wardrobe)
      const color = after.regions[input.region].material.color
      if (color.toLowerCase() !== input.color.toLowerCase()) throw Error('The editor rejected this dye.')
      return {id: after.id, region: input.region, color}
    },
  }),
  command({
    name: 'clothing.fit',
    group: 'clothing',
    scope: 'session',
    readOnly: false,
    summary:
      'Garment fit/material/fabric values per region: ease, length, offset, stretch, height (tuck), tilt, scale, ...',
    description:
      'group fit keys: ease -50..100, length 25..250, offset 0..50, stretch 25..200, height 0..100, tilt -18..18, scale 20..220, turn -180..180, thickness .5..4, clearance 0..5. Only keys the region already has are written (see clothing.list --regions true). --fabric switches the fabric (catalog.list fabrics).',
    input: z.object({
      garment: garmentRef,
      region: z.string().default('whole'),
      group: z.enum(['fit', 'material', 'physical', 'contact']).default('fit'),
      values: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
      fabric: z.string().optional(),
    }),
    output: z.object({id: z.string(), region: z.string(), values: z.any()}),
    positional: ['garment'],
    assignments: 'values',
    examples: [
      {cli: '--session hero clothing.fit knitCrew height=100', note: 'front tuck'},
      {cli: '--session hero clothing.fit plaidMini length=80'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const loose = (t: string) =>
        String(t)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      const find = (w: any) =>
        w?.items.find((i: any) => i.id === input.garment) ??
        w?.items.find(
          (i: any) =>
            loose(i.preset ?? '') === loose(input.garment) ||
            loose(i.name ?? '') === loose(input.garment) ||
            loose(i.type) === loose(input.garment),
        )
      const item = find(ctx.s.wardrobe)
      if (!item) throw Error('No garment "' + input.garment + '" in the outfit.')
      const region = item.regions[input.region]
      if (!region)
        throw Error(
          'Region "' +
            input.region +
            '" not on ' +
            (item.name ?? item.type) +
            '. Regions: ' +
            Object.keys(item.regions).join(', '),
        )
      const group = region[input.group] ?? {}
      for (const k of Object.keys(input.values))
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
      if (input.fabric && !m.fabrics[input.fabric])
        throw Error('Unknown fabric. Valid: ' + Object.keys(m.fabrics).join(', '))
      await h.edit(
        (s: any) => {
          const target = find(s.wardrobe)
          if (input.fabric) m.setFabric(target, input.region, input.fabric)
          for (const [k, v] of Object.entries(input.values)) m.editRegion(target, input.region, input.group, k, v)
        },
        {panel: true},
      )
      const after = find(ctx.s.wardrobe).regions[input.region]
      return {
        id: item.id,
        region: input.region,
        fabric: after.fabric,
        values: Object.fromEntries(Object.keys(input.values).map(k => [k, after[input.group][k]])),
      }
    },
  }),
  command({
    name: 'clothing.visible',
    group: 'clothing',
    scope: 'session',
    readOnly: false,
    summary: 'Show or hide one garment, or all clothing (garment "all").',
    input: z.object({garment: garmentRef, visible: z.boolean()}),
    output: z.object({shown: z.boolean(), items: z.array(z.any())}),
    positional: ['garment', 'visible'],
    examples: [
      {cli: '--session hero clothing.visible all false'},
      {cli: '--session hero clothing.visible sandTop true'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx} = h
      const loose = (t: string) =>
        String(t)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      if (input.garment === 'all') {
        await h.edit(
          (s: any) => {
            s.look.clothing = input.visible
            if (input.visible) s.look.shade = 'studio'
          },
          {panel: true},
        )
      } else {
        const find = (w: any) =>
          w?.items.find((i: any) => i.id === input.garment) ??
          w?.items.find(
            (i: any) =>
              loose(i.preset ?? '') === loose(input.garment) ||
              loose(i.name ?? '') === loose(input.garment) ||
              loose(i.type) === loose(input.garment),
          )
        if (!find(ctx.s.wardrobe)) throw Error('No garment "' + input.garment + '" in the outfit.')
        await h.edit(
          (s: any) => {
            const t = find(s.wardrobe)
            t.visible = input.visible
            if (t.visible) {
              s.look.clothing = true
              s.look.shade = 'studio'
            }
          },
          {panel: true},
        )
      }
      return {
        shown: ctx.s.look.clothing !== false,
        items: (ctx.s.wardrobe?.items ?? []).map((i: any) => ({
          id: i.id,
          name: i.name ?? i.type,
          visible: i.visible !== false,
        })),
      }
    },
  }),
]
