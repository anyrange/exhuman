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
    engine: true,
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
    engine: true,
  }),
]
