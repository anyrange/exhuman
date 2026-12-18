// Generic state access and catalogs.
import {z} from 'zod'
import {ExhError} from '../errors.ts'
import {prune, readPath, stateHash} from '../journal.ts'
import {command} from '../spec.ts'

export const stateCommands = [
  command({
    name: 'state.get',
    group: 'state',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'Read the editor state (the project JSON), optionally one dotted path, pruned to a depth.',
    description: [
      'The state is the same JSON a .exhuman project stores (ctx.s). Top-level keys include:',
      'targets (pinned body measurements by control id), detail, pose, angles, head (face values, expression),',
      'digits, look (skin, hair, eyes, lighting...), wardrobe (garments), camera, attachments.',
      'Use --path look.hairColor or --path wardrobe.items.0 and --depth to keep responses small.',
    ].join('\n'),
    input: z.object({
      path: z.string().optional().describe('Dotted path, e.g. "look.groom" or "wardrobe.items.0.regions.whole"'),
      depth: z.number().int().min(0).max(12).default(2).describe('Collapse objects deeper than this'),
      keys: z.boolean().default(false).describe('Only list the keys at this path'),
    }),
    output: z.object({path: z.string(), value: z.any(), stateHash: z.string()}),
    positional: ['path'],
    examples: [
      {cli: '--session hero state.get', note: 'top-level overview'},
      {cli: '--session hero state.get look.groom --depth 3'},
      {cli: '--session hero state.get wardrobe.items --depth 1'},
    ],
    async run(env, input) {
      const state = await env.session.readState()
      const value = readPath(state, input.path)
      if (value === undefined && input.path)
        throw new ExhError(
          'not_found',
          `No value at "${input.path}".`,
          'Use `state.get --keys true` on the parent path.',
          undefined,
          {kind: 'missing', resource: 'statePath', id: input.path},
        )
      const out = input.keys && value && typeof value === 'object' ? Object.keys(value) : prune(value, input.depth)
      return {path: input.path ?? '$', value: out, stateHash: stateHash(state)}
    },
  }),
  command({
    name: 'state.set',
    group: 'state',
    scope: 'session',
    readOnly: false,
    summary: "Low-level: set one state path through the editor's edit pipeline (prefer the typed commands).",
    description: [
      'Writes value at a dotted path inside ctx.edit(), so the scene re-solves and the step is journaled like any panel edit.',
      'Use this for controls that have no dedicated command (e.g. look.keyWarmth, head.detailScale).',
      'Set --measure true for body measurement targets (re-runs the body solver) and --remove true to delete the key.',
      'The editor validates nothing here beyond what its own draw does; invalid values are rolled back if the redraw throws.',
    ].join('\n'),
    input: z.object({
      path: z.string().min(1).describe('Dotted path under the state, e.g. "look.exposure"'),
      value: z.any().optional().describe('JSON value (CLI: parsed as JSON when possible)'),
      remove: z.boolean().default(false),
      measure: z.boolean().default(false).describe('Re-solve body measurements (for targets/detail paths)'),
    }),
    output: z.object({path: z.string(), value: z.any()}),
    positional: ['path', 'value'],
    examples: [
      {cli: '--session hero state.set look.exposure 0.5'},
      {cli: '--session hero state.set look.backdrop \'"#202020"\''},
    ],
    page: async (h: any, input: any) => {
      const parts = input.path.split('.')
      if (['__proto__', 'constructor', 'prototype'].some(p => parts.includes(p))) throw Error('Invalid path.')
      await h.edit(
        (s: any) => {
          let node = s
          for (const key of parts.slice(0, -1)) {
            if (node[key] == null || typeof node[key] !== 'object') node[key] = {}
            node = node[key]
          }
          const last = parts.at(-1)
          if (input.remove) delete node[last]
          else node[last] = input.value
        },
        {measure: input.measure, panel: true},
      )
      let value = h.ctx.s
      for (const key of parts) value = value?.[key]
      return {path: input.path, value: value ?? null}
    },
  }),
  command({
    name: 'catalog.list',
    group: 'state',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary:
      'Everything you can pick: presets, hairstyles, garments, looks, poses, clips, expressions, eyes, skins, lights, views.',
    input: z.object({
      kind: z
        .enum([
          'presets',
          'hairstyles',
          'garments',
          'looks',
          'poses',
          'clips',
          'expressions',
          'eyes',
          'skins',
          'tones',
          'finishes',
          'lights',
          'views',
          'crops',
          'lashes',
          'handPresets',
          'footPresets',
          'fabrics',
          'exports',
        ])
        .optional()
        .describe('One catalog (default: all, names only)'),
    }),
    output: z.record(z.string(), z.any()),
    positional: ['kind'],
    examples: [{cli: '--session hero catalog.list'}, {cli: '--session hero catalog.list garments'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const grooms = await m.installedGrooms()
      // The rendered pictures the daemon serves (daemon/thumbs.ts), named as Humanoit's Clothing
      // panel names them: a garment with a slot by its id, one without by its type, a look by its
      // number. Accessories from installed packs have none; the engine draws those.
      const picture = (name: string) => `/thumbs/garments/${encodeURIComponent(name)}.webp`
      const all: Record<string, unknown[]> = {
        presets: [
          {id: 'asian', name: 'Petite (starter body + outfit)'},
          {id: 'neutral', name: 'Neutral MetaHuman body'},
        ],
        hairstyles: grooms
          .map((g: any) => ({id: g.cut, name: g.name, color: g.color, source: 'Epic studio groom'}))
          .concat(Object.entries(m.cuts).map(([id, name]) => ({id, name, color: null, source: 'procedural'}))),
        garments: m.garmentPresets.map((p: any) => ({
          id: p.id,
          name: p.name,
          type: p.type,
          slot: p.slot ?? null,
          accessory: !!p.accessory,
          // The plain tee is an exhuman preset without a rendered picture.
          picture: p.type === 'accessory' || p.id === 'plainTee' ? null : picture(p.slot ? p.id : p.type),
        })),
        looks: m.nightLooks.map((l: any) => ({
          id: l.name.toLowerCase(),
          name: l.name,
          garments: l.ids,
          picture: picture(`look-${l.ref}`),
        })),
        poses: m
          .poseChoices(ctx.body.poses)
          .map(([id, label]: any) => ({id, name: typeof label === 'string' ? label : (label?.label ?? id)})),
        clips: Object.entries(m.clips).map(([id, c]: any) => ({id, seconds: c.length ?? null})),
        expressions: Object.entries(m.expressionPresets).map(([id, e]: any) => ({id, name: e.label ?? id})),
        // Only the eyes catalog reads the colour chart (half a megabyte, once per page).
        eyes:
          input.kind === 'eyes'
            ? await Promise.all(
                m.eyePresets.map(async (e: any, i: number) => {
                  const swatch = await m.eyeSwatch(e)
                  return {id: i + 1, label: e.label ?? `Preset ${i + 1}`, ...swatch}
                }),
              )
            : m.eyePresets.map((e: any, i: number) => ({id: i + 1, label: e.label ?? `Preset ${i + 1}`})),
        skins: Object.entries(m.skinLibrary).map(([id, name]) => ({id, name})),
        tones: m.tones.map((hex: string, i: number) => ({id: i, color: hex})),
        finishes: Object.keys(m.finishes).map(id => ({id})),
        lights: Object.entries(m.moods).map(([id, mood]: any) => ({
          id,
          name: mood.name ?? id,
          gradient: mood.bg ?? null,
        })),
        views: Object.entries(m.views).map(([id, name]) => ({id, name})),
        crops: Object.entries(m.crops).map(([id, name]) => ({id, name})),
        lashes: m.lashes.map((l: any) => ({id: l.id, name: l.label ?? l.id})).concat([{id: 'none', name: 'None'}]),
        handPresets: Object.entries(m.digitPresets)
          .filter(([, p]: any) => p.area === 'Hands')
          .map(([id]) => ({id})),
        footPresets: Object.entries(m.digitPresets)
          .filter(([, p]: any) => p.area === 'Feet')
          .map(([id]) => ({id})),
        fabrics: Object.keys(m.fabrics).map(id => ({id})),
        exports: [
          {id: 'glb', name: 'Rigged model (GLB, posed bind)'},
          {id: 'obj', name: 'Surface model (OBJ)'},
          {id: 'animation', name: 'Animation rig (GLB, needs Pose → Rig)'},
          {id: 'csv', name: 'Measurements (CSV)'},
          {id: 'maps', name: 'Material maps (ZIP)'},
          {id: 'faceMaps', name: 'Face maps (ZIP)'},
          {id: 'assembly', name: 'Local assembly (ZIP)'},
          {id: 'project', name: 'Editable project (.exhuman)'},
        ],
      }
      if (input.kind) return {[input.kind]: all[input.kind]}
      return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, (v as any[]).map(x => x.id)]))
    },
  }),
]
