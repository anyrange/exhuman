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
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m, round, keyOf} = h
      const model = ctx.model,
        fitted = model.creatorValues || model.values,
        bounds = ctx.bounds
      const controls = ctx.body.controls
        .filter((c: any) => !input.group || c.group.toLowerCase() === input.group.toLowerCase())
        .map((c: any) => ({
          key: keyOf(c.label),
          id: c.id,
          label: c.label,
          group: c.group,
          unit: c.metric ? 'cm' : '',
          value: round(ctx.s.targets[c.id] ?? fitted[c.id]),
          fitted: round(fitted[c.id]),
          withSculpt: round(model.values[c.id]),
          min: round(bounds[c.id]?.min ?? c.min),
          max: round(bounds[c.id]?.max ?? c.max),
          pinned: m.pinned(ctx.s, c.id),
          estimated: m.estimated(ctx.s, c.id),
          readOnly: !!c.diagnostic || !!ctx.fixed,
        }))
      const out: any = {controls, pinnedCount: Object.keys(ctx.s.targets).filter(id => m.pinned(ctx.s, id)).length}
      if (input.detail) {
        const shape = (key: string, list: any[]) => ({
          side: 'left/right/both',
          controls: list.map((c: any) => ({
            key: c.id,
            label: c.label,
            min: c.min,
            max: c.max,
            unit: c.unit ?? '%',
            left: ctx.s.detail[key]?.left?.[c.id] ?? null,
            right: ctx.s.detail[key]?.right?.[c.id] ?? null,
          })),
        })
        out.detail = {
          muscleDefinition: {
            available: !!ctx.runtime.athletic,
            value: ctx.s.detail.muscleDefinition ?? 0,
            min: 0,
            max: 100,
            reason: ctx.runtime.athletic
              ? undefined
              : 'Needs the optional Athletic body source, which exhuman setup does not install.',
          },
          breasts: shape('breasts', m.breastControls),
          glutes: shape('glutes', m.gluteControls),
        }
      }
      return out
    },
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
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m, round, keyOf, findControl} = h
      const list = ctx.body.controls
      const entries = Object.entries(input.values).map(
        ([key, value]) => [findControl(list, key, 'body control'), value] as [any, number],
      )
      const pins = (input.pin ?? []).map((key: string) => findControl(list, key, 'body control'))
      for (const entry of entries) {
        const [c, value] = entry
        if (c.diagnostic) throw Error(c.label + ' is a read-only diagnostic.')
        const b = ctx.bounds[c.id] ?? c
        // Bounds are reported rounded to 0.01, so a value read back from
        // body.params (or a slider at its end) may sit just outside: clamp it.
        const tol = 0.006
        if (!input.force && (value < b.min - tol || value > b.max + tol)) {
          throw Error(
            c.label +
              ' must be within ' +
              round(b.min) +
              '–' +
              round(b.max) +
              (c.metric ? ' cm' : '') +
              ' for this body (pass --force true to override).',
          )
        }
        if (!input.force) entry[1] = Math.min(b.max, Math.max(b.min, value))
      }
      if (ctx.fixed) throw Error('This body is a fixed (non-parametric) shape. Convert it in the editor first.')
      const fitted0 = ctx.model.creatorValues || ctx.model.values
      await h.edit(
        (s: any) => {
          for (const c of pins) {
            m.forgetEstimate(s, c.id)
            s.targets[c.id] ??= fitted0[c.id]
          }
          for (const [c, value] of entries) {
            m.forgetEstimate(s, c.id)
            s.targets[c.id] = value
          }
        },
        {measure: true, measurementId: entries[0]?.[0].id},
      )
      const fitted = ctx.model.creatorValues || ctx.model.values
      const values: any = {}
      for (const c of [...entries.map(e => e[0]), ...pins]) {
        values[keyOf(c.label)] = {
          target: round(ctx.s.targets[c.id]),
          fitted: round(fitted[c.id]),
          unit: c.metric ? 'cm' : '',
          pinned: m.pinned(ctx.s, c.id),
        }
      }
      return {values, height: round(fitted[0])}
    },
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
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m, keyOf, findControl} = h
      const list = input.keys.map((k: string) => findControl(ctx.body.controls, k, 'body control'))
      const values = ctx.model.creatorValues || ctx.model.values
      await h.edit(
        (s: any) => {
          for (const c of list) {
            if (c.diagnostic) continue
            m.forgetEstimate(s, c.id)
            if (input.off) delete s.targets[c.id]
            else s.targets[c.id] ??= values[c.id]
          }
        },
        {measure: true},
      )
      return {pinned: ctx.body.controls.filter((c: any) => m.pinned(ctx.s, c.id)).map((c: any) => keyOf(c.label))}
    },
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
    page: async (h: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const before = Object.keys(ctx.s.targets).filter(id => m.pinned(ctx.s, id)).length
      await h.edit(
        (s: any) => {
          for (const id in s.targets) if (m.pinned(s, id)) delete s.targets[id]
        },
        {measure: true, resetFit: !ctx.s.ranges?.creatorFit},
      )
      return {cleared: before}
    },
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
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m, findControl} = h
      if (input.region === 'muscleDefinition') {
        if (!ctx.runtime.athletic)
          throw Error('Muscle definition needs the optional Athletic body source, which is not installed.')
        const value = Number(Object.values(input.values)[0] ?? 0)
        await h.edit(
          (s: any) => {
            if (value) s.detail.muscleDefinition = value
            else delete s.detail.muscleDefinition
          },
          {definition: true},
        )
        return {region: input.region, values: {value: ctx.s.detail.muscleDefinition ?? 0}}
      }
      const physics = input.region.startsWith('physics-')
      const key = physics ? input.region.slice(8) : input.region
      const controls = physics ? m.physicsControls : key === 'breasts' ? m.breastControls : m.gluteControls
      const validate = key === 'breasts' ? m.breastSettings : m.gluteSettings
      const entries = Object.entries(input.values).map(
        ([k, v]) => [findControl(controls, k, key + ' control'), v] as [any, number],
      )
      for (const [c, v] of entries)
        if (v < c.min || v > c.max) throw Error(c.label + ' must be within ' + c.min + '–' + c.max + '.')
      const sides = input.side === 'both' ? ['left', 'right'] : [input.side]
      await h.edit(
        (s: any) => {
          const shape = (s.detail[key] ??= {})
          shape.physics ??= m.physicsSettings()
          for (const [c, v] of entries) {
            if (physics) {
              shape.physics = m.physicsSettings(shape.physics)
              shape.physics[c.id] = v
            } else for (const side of sides) (shape[side] ??= {})[c.id] = v
          }
          const result = validate(shape)
          if (result) s.detail[key] = result
          else delete s.detail[key]
        },
        {torso: key},
      )
      return {region: input.region, values: ctx.s.detail[key] ?? null}
    },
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
    async run(env, input) {
      const data = (await env.page(async (h: any, o: any) => {
        await h.idle()
        const {ctx, modules: m, round, keyOf} = h
        if (o.format === 'csv') return {csv: m.measurements(ctx)}
        const model = ctx.model,
          fitted = model.creatorValues || model.values,
          b = ctx.bounds
        const controls = ctx.body.controls.map((c: any) => ({
          key: keyOf(c.label),
          label: c.label,
          group: c.group,
          unit: c.metric ? 'cm' : '',
          target: ctx.s.targets[c.id] == null ? null : round(ctx.s.targets[c.id]),
          fitted: round(fitted[c.id]),
          withSculpt: round(model.values[c.id]),
          min: round(b[c.id]?.min ?? c.min),
          max: round(b[c.id]?.max ?? c.max),
          readOnly: !!c.diagnostic,
        }))
        const face = ctx.body.head
          ? ctx.body.head.measure(model).map((g: any) => ({label: g.label, unit: 'mm', value: round(g.value)}))
          : []
        const survey = o.survey
          ? m.surveyReport(ctx.body, model).map((r: any) => ({
              id: r.id,
              label: r.label,
              status: r.status,
              unit: r.unit,
              value: round(r.value),
              target: round(r.target),
              delta: round(r.delta),
              method: r.method,
            }))
          : undefined
        return {controls, face, survey}
      }, input)) as any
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
