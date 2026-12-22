// Body: measurement controls (the MetaHuman body solver), pins, detail shaping, survey.
import {writeFile} from 'node:fs/promises'
import {isAbsolute, resolve} from 'node:path'
import {z} from 'zod'
import {command, filePath} from '../spec.ts'

const keyList = z.array(z.string()).describe('Control keys (label slug like "waist", "high-hip", or numeric id)')

export const bodyCommands = [
  command({
    name: 'body.params',
    group: 'body',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'Every body control: key, label, group, unit, live range, current value, pinned or solved.',
    description: [
      'Controls are the MetaHuman body solver contours: Global (Masculine/Feminine, Muscularity, Fat, Height),',
      'Upper/Lower Torso, Neck, Arms, Legs (circumferences and lengths in cm) and two read-only Diagnostics.',
      '"pinned" means the value is a solver target you (or the preset) set; other values are solved from the pins.',
      'min/max are the live ranges the editor allows for this body (they move with height). Detail controls',
      '(breasts, glutes, muscle definition) are listed under detail.',
    ].join('\n'),
    input: z.object({
      group: z
        .string()
        .optional()
        .describe('Only this group (Global, Upper Torso, Lower Torso, Neck, Arms, Legs, Diagnostics)'),
      detail: z.boolean().default(true).describe('Include breast/glute/definition detail controls'),
    }),
    output: z.object({controls: z.array(z.any()), detail: z.any().optional(), pinnedCount: z.number()}),
    positional: ['group'],
    examples: [{cli: '--session hero body.params'}, {cli: '--session hero body.params Arms'}],
    engine: true,
  }),
  command({
    name: 'body.set',
    group: 'body',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Set body measurements (key=value, cm for lengths); each set value becomes a pinned solver target.',
    description: [
      'Same path as dragging a Body → Params slider: the value becomes a solver target (pinned) and the body re-solves.',
      'Pin other measurements first (body.pin or --pin) to keep them fixed while this one changes,',
      'e.g. `body.set waist=66 --pin height` keeps the height while slimming the waist.',
      'Values outside the live range are rejected unless --force true. Returns target vs fitted values.',
    ].join('\n'),
    input: z.object({
      values: z.record(z.string(), z.number()).describe('Control key → value, e.g. {"height":172,"waist":66}'),
      pin: keyList.optional().describe('Also pin these controls at their current values (same edit)'),
      force: z.boolean().default(false).describe('Allow values outside the live range'),
    }),
    output: z.object({values: z.record(z.string(), z.any())}),
    assignments: 'values',
    examples: [
      {cli: '--session hero body.set height=172 waist=66', input: {values: {height: 172, waist: 66}}},
      {cli: '--session hero body.set chest=92 --pin height,waist'},
      {cli: '--session hero body.set fat=0.8 muscularity=1.2'},
    ],
    engine: true,
  }),
  command({
    name: 'body.pin',
    group: 'body',
    scope: 'session',
    readOnly: false,
    summary: 'Pin controls at their current values (or unpin with --off), so other edits keep them fixed.',
    input: z.object({
      keys: keyList.min(1),
      off: z.boolean().default(false).describe('Unpin instead (the solver may move them again)'),
    }),
    output: z.object({pinned: z.array(z.string())}),
    positional: ['keys'],
    examples: [{cli: '--session hero body.pin height,hip'}, {cli: '--session hero body.pin waist --off'}],
    engine: true,
  }),
  command({
    name: 'body.unpin-all',
    group: 'body',
    scope: 'session',
    readOnly: false,
    summary: 'Clear every pinned measurement (the Body panel\'s "Clear pins").',
    input: z.object({}),
    output: z.object({cleared: z.number()}),
    examples: [{cli: '--session hero body.unpin-all'}],
    engine: true,
  }),
  command({
    name: 'body.detail',
    group: 'body',
    scope: 'session',
    readOnly: false,
    summary: 'Shape breasts or glutes (size, projection, lift, ...), their soft-tissue physics, or muscle definition.',
    description:
      "Keys come from body.params → detail. Values are percentages in each control's range. --side left|right|both (default both).",
    input: z.object({
      region: z.enum(['breasts', 'glutes', 'physics-breasts', 'physics-glutes', 'muscleDefinition']),
      values: z
        .record(z.string(), z.number())
        .describe('Control key → value (for muscleDefinition use {"value": 0..100})'),
      side: z.enum(['both', 'left', 'right']).default('both'),
    }),
    output: z.object({region: z.string(), values: z.any()}),
    positional: ['region'],
    assignments: 'values',
    examples: [
      {cli: '--session hero body.detail breasts size=20 lift=10'},
      {cli: '--session hero body.detail glutes projection=15 --side both'},
    ],
    engine: true,
  }),
  command({
    name: 'body.measure',
    group: 'body',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary:
      'The measurement report: every control (target/fitted/with sculpt), face distances and the anthropometric survey.',
    description:
      "JSON by default. --format csv returns (and with --out writes) the same CSV as the editor's Measurements export.",
    input: z.object({
      format: z.enum(['json', 'csv']).default('json'),
      out: filePath.optional().describe('Write the CSV here'),
      survey: z.boolean().default(true).describe('Include the survey rows (JSON)'),
    }),
    output: z.object({
      controls: z.array(z.any()).optional(),
      face: z.array(z.any()).optional(),
      survey: z.array(z.any()).optional(),
      csv: z.string().optional(),
      path: z.string().optional(),
    }),
    examples: [{cli: '--session hero body.measure'}, {cli: '--session hero body.measure --format csv --out hero.csv'}],
    engine: true,
    async run(env, input) {
      const data = await env.engine(input)
      if (input.format === 'csv' && input.out) {
        const path = isAbsolute(input.out) ? input.out : resolve(env.cwd || process.cwd(), input.out)
        await writeFile(path, data.csv)
        env.services.files.add(path)
        return {path, rows: data.csv.trim().split('\n').length - 1}
      }
      return data
    },
  }),
]
