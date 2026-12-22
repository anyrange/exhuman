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
    engine: true,
    async run(env, input) {
      const out = (await env.engine(input)) as {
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
    engine: true,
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
    engine: true,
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
    engine: true,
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
    engine: true,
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
    engine: true,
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
    engine: true,
  }),
]
