// Hair: hairstyle, color, groom parameters; brows and lashes.
import {z} from 'zod'
import {command, hexColor} from '../spec.ts'

const GROOM_KEYS: Record<string, [number, number]> = {
  length: [35, 160],
  volume: [-30, 100],
  curl: [0, 100],
  part: [-100, 100],
  density: [1000, 20000],
  width: [30, 210],
  coverage: [0, 150],
  clump: [0, 100],
  frizz: [0, 100],
  gloss: [0, 100],
  roots: [0, 100],
  tips: [0, 100],
  hold: [0, 98],
  stiffness: [0, 100],
  damping: [1, 100],
  wind: [-100, 100],
  friction: [0, 150],
  taper: [0, 100],
}
const ZONE_KEYS = ['length', 'curl', 'part', 'volume', 'hold']
// Procedural stubble (portrait/stubble.ts): look.stubble<Zone>, with these defaults.
const STUBBLE_ZONES: Record<string, number> = {mustache: 100, chin: 100, jaw: 100, cheeks: 70, neck: 45}
const stubbleKey = (zone: string) => 'stubble' + zone[0]!.toUpperCase() + zone.slice(1)

const LASH_SHAPES = [
  'none',
  'ShortSparse',
  'ShortFine',
  'ShortThin',
  'LongSlightCurl',
  'LongCurl',
  'LongThickCurl',
  'default',
]
// The editor's lash groom defaults (portrait/head-properties.ts lashDefaults).
const LASH_DEFAULTS: Record<string, number> = {
  UpperLength: 0.5,
  LowerLength: 0.5,
  FibreWidth: 0.5,
  Curl: 0.5,
  Fan: 0.5,
  Clumping: 0,
  Melanin: 0.3,
  Redness: 0.28,
  Roughness: 0.25,
}
const LASH_KEYS = Object.keys(LASH_DEFAULTS)
const ZONE_IDS: Record<string, string> = {fringe: '1', sides: '2', back: '3'}

const hexOfLinear = (color: readonly number[]) =>
  '#' +
  [0, 1, 2]
    .map(index => {
      const channel = Math.min(1, Math.max(0, color[index] ?? 0))
      const encoded = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055
      return Math.round(encoded * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')

export const hairCommands = [
  command({
    name: 'hair.params',
    group: 'hair',
    scope: 'session',
    readOnly: true,
    summary: 'Current hairstyle, color and every groom control with its range (also per zone), plus brows and lashes.',
    description:
      'Everything hair.groom, hair.color, brows.set and lashes.set accept, with current values. style is "none" when the character has no hair.',
    input: z.object({}),
    output: z.object({
      style: z.any(),
      color: z.string().nullable(),
      rootColor: z.string().nullable(),
      renderMode: z.string().nullable(),
      groom: z.array(z.any()),
      zones: z.any(),
      brows: z.any(),
      lashes: z.any(),
    }),
    examples: [{cli: '--session hero hair.params'}],
    async run(env) {
      const s = await env.session.readState()
      const look = s.look ?? {}
      const g = look.groom
      const studio = look.hair === 'studio' && g
      return {
        style: studio
          ? {id: g.cut ?? null, name: g.title ?? g.cut ?? null, libraryId: g.libraryId || null}
          : {id: look.hair && look.hair !== 'none' ? look.hair : 'none', name: null},
        color: look.hair && look.hair !== 'none' ? (look.hairColor ?? null) : null,
        rootColor: g?.rootColor ?? null,
        renderMode: g?.renderMode ?? null,
        groom: g
          ? Object.entries(GROOM_KEYS).map(([key, [min, max]]) => ({
              key,
              min,
              max,
              value: g[key] ?? null,
              zoned: ZONE_KEYS.includes(key),
            }))
          : [],
        zones: g
          ? Object.fromEntries(
              Object.entries(ZONE_IDS).map(([zone, id]) => [
                zone,
                Object.fromEntries(ZONE_KEYS.map(k => [k, g.zones?.[id]?.[k] ?? null])),
              ]),
            )
          : null,
        brows: {
          color: look.browColor ?? null,
          density: look.browDensity ?? null,
          length: look.browLength ?? null,
          softness: look.browSoftness ?? null,
          ranges: {density: [0, 100], length: [0, 100], softness: [0, 100]},
        },
        stubble: {
          amount: look.stubble ?? 0,
          color: look.stubbleColor ?? 'hair',
          scalp: look.scalpShade ?? 0,
          zones: Object.fromEntries(
            Object.entries(STUBBLE_ZONES).map(([zone, d]) => [zone, look[stubbleKey(zone)] ?? d]),
          ),
          range: [0, 100],
        },
        lashes: {
          shape: s.head?.lashes ?? 'default',
          shapes: LASH_SHAPES,
          values: Object.fromEntries(LASH_KEYS.map(k => [k, look.creatorLashes?.[k] ?? LASH_DEFAULTS[k]])),
          defaults: LASH_DEFAULTS,
          dye: look.creatorLashes?.DyeColor ? hexOfLinear(look.creatorLashes.DyeColor) : null,
          range: [0, 1],
        },
      }
    },
  }),
  command({
    name: 'hair.set',
    group: 'hair',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary:
      'Apply a hairstyle (Epic studio grooms like Hair_S_Casual / Hair_M_BobStraight, or procedural cuts), optionally with a color.',
    description: [
      'Same as clicking a card in Hair → Hairstyle → Library: the cut is fitted to the head and replaces any headwear.',
      'Studio grooms (20,000 strands, from setup): Hair_M_BobStraight ("Bob Straight"), Hair_S_Casual ("Short Casual").',
      'Procedural cuts (no download, editable): silk, bob, waves, coils, tail, braid, cascade.',
      'Use "none" to remove hair. Color defaults to the style\'s own color.',
    ].join('\n'),
    input: z.object({
      style: z.string().describe('Cut id or name (catalog.list hairstyles), procedural cut, or "none"'),
      color: hexColor.optional(),
    }),
    output: z.object({style: z.string(), name: z.string().nullable(), color: z.string().nullable()}),
    positional: ['style'],
    examples: [
      {cli: '--session hero hair.set Hair_S_Casual --color #7b4731'},
      {cli: '--session hero hair.set waves'},
      {cli: '--session hero hair.set none'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      if (input.style === 'none') {
        await h.edit(
          (s: any) => {
            Object.assign(s.look, {hair: 'none', showHair: true})
            delete s.look.groom
            delete s.attachments.groom
          },
          {panel: true},
        )
        return {style: 'none', name: null, color: null}
      }
      const loose = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '')
      const grooms = await m.installedGrooms()
      const studio = grooms.find(
        (g: any) =>
          loose(g.cut) === loose(input.style) ||
          loose(g.name) === loose(input.style) ||
          loose(g.id) === loose(input.style),
      )
      const procedural = Object.entries(m.cuts).find(
        ([id, name]: any) => loose(id) === loose(input.style) || loose(name) === loose(input.style),
      )
      if (!studio && !procedural) {
        throw Error(
          'Unknown hairstyle "' +
            input.style +
            '". Studio: ' +
            grooms.map((g: any) => g.cut).join(', ') +
            '; procedural: ' +
            Object.keys(m.cuts).join(', ') +
            '.',
        )
      }
      const cut = studio ? studio.cut : procedural![0]
      const name = studio ? studio.name : procedural![1]
      const color = input.color ?? studio?.color ?? ctx.s.look.hairColor ?? '#583c35'
      const groom = m.groomSettings(cut)
      m.validateGroom(groom, false)
      const next = ctx.snapshot()
      Object.assign(next.look, {
        hair: 'studio',
        groom: {...structuredClone(groom), title: name, libraryId: studio ? studio.id : '', recentId: ''},
        hairColor: color,
        showHair: true,
        head: 'none',
        shade: 'studio',
      })
      delete next.attachments.groom
      await h.replace(next)
      return {style: cut, name, color: ctx.s.look.hairColor}
    },
  }),
  command({
    name: 'hair.color',
    group: 'hair',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Tint the current hairstyle (#hex). Optional root color for dark roots ("none" removes it).',
    input: z.object({color: hexColor, rootColor: z.union([hexColor, z.literal('none')]).optional()}),
    output: z.object({color: z.string()}),
    positional: ['color'],
    examples: [{cli: '--session hero hair.color #975b3d'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx} = h
      if (!['crop', 'bun', 'studio'].includes(ctx.s.look.hair))
        throw Error('Apply a hairstyle (hair.set) before changing its color.')
      await h.edit((s: any) => {
        s.look.hairColor = input.color
        if (!input.rootColor || !s.look.groom) return
        if (input.rootColor === 'none') delete s.look.groom.rootColor
        else s.look.groom.rootColor = input.rootColor
      })
      return {color: ctx.s.look.hairColor}
    },
  }),
  command({
    name: 'hair.groom',
    group: 'hair',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary:
      'Groom parameters: length, volume, curl, part, density, width, clump, frizz, gloss, roots, tips, hold, stiffness, ...',
    description: `Ranges: ${Object.entries(GROOM_KEYS)
      .map(([k, [a, b]]) => `${k} ${a}..${b}`)
      .join(
        ', ',
      )}. With --zone fringe|sides|back only ${ZONE_KEYS.join('/')} apply to that zone. renderMode: strands|hybrid.
taper (0 = off) shortens the hair at the nape and above the ears toward a fade; the crown and the fringe keep their length.`,
    input: z.object({
      values: z.record(z.string(), z.number()).default({}),
      zone: z.enum(['all', 'fringe', 'sides', 'back']).default('all'),
      clear: z
        .array(z.enum(['length', 'curl', 'part', 'volume', 'hold']))
        .optional()
        .describe('Zone values to drop, so that the zone follows the whole head again'),
      renderMode: z.enum(['strands', 'hybrid']).optional(),
    }),
    output: z.object({groom: z.any()}),
    assignments: 'values',
    examples: [
      {cli: '--session hero hair.groom length=120 curl=40 volume=20'},
      {cli: '--session hero hair.groom length=70 --zone fringe'},
      {cli: '--session hero hair.groom taper=70'},
      {cli: '--session hero hair.groom --zone fringe --clear length'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      if (!ctx.s.look.groom) throw Error('Apply a hairstyle (hair.set) first.')
      const ranges: Record<string, [number, number]> = {
        length: [35, 160],
        volume: [-30, 100],
        curl: [0, 100],
        part: [-100, 100],
        density: [1000, 20000],
        width: [30, 210],
        coverage: [0, 150],
        clump: [0, 100],
        frizz: [0, 100],
        gloss: [0, 100],
        roots: [0, 100],
        tips: [0, 100],
        hold: [0, 98],
        stiffness: [0, 100],
        damping: [1, 100],
        wind: [-100, 100],
        friction: [0, 150],
        taper: [0, 100],
      }
      const zones: Record<string, string> = {fringe: '1', sides: '2', back: '3'}
      for (const [k, v] of Object.entries(input.values) as [string, number][]) {
        const r = ranges[k]
        if (!r) throw Error('Unknown groom key "' + k + '". Valid: ' + Object.keys(ranges).join(', '))
        if (v < r[0] || v > r[1]) throw Error(k + ' must be within ' + r[0] + '–' + r[1] + '.')
        if (input.zone !== 'all' && !['length', 'curl', 'part', 'volume', 'hold'].includes(k))
          throw Error(k + ' cannot be set per zone.')
      }
      if (input.clear?.length && input.zone === 'all') throw Error('clear needs a zone: fringe, sides or back.')
      const studio = ctx.stage.figure.studio
      await h.edit(
        (s: any) => {
          const g = s.look.groom
          const own = g.zones?.[zones[input.zone]!]
          if (own) for (const k of input.clear ?? []) delete own[k]
          for (const [k, v] of Object.entries(input.values) as [string, number][]) {
            const value = k === 'density' ? Math.round(v) : v
            if (input.zone === 'all') g[k] = value
            else (g.zones[zones[input.zone]!] ??= {})[k] = value
          }
          if (input.renderMode) g.renderMode = input.renderMode
          m.validateGroom(g, !!s.attachments.groom)
          studio?.refresh?.()
        },
        {scene: false},
      )
      if (input.renderMode) studio?.display?.(input.renderMode)
      if (ctx.motion?.active) ctx.motion.refresh()
      const g = ctx.s.look.groom
      return {groom: Object.fromEntries([...Object.keys(ranges), 'cut', 'renderMode', 'zones'].map(k => [k, g[k]]))}
    },
  }),
  command({
    name: 'brows.set',
    group: 'hair',
    scope: 'session',
    readOnly: false,
    summary: 'Eyebrows: color (#hex), density, length, softness (0..100).',
    input: z.object({
      color: hexColor.optional(),
      density: z.number().min(0).max(100).optional(),
      length: z.number().min(0).max(100).optional(),
      softness: z.number().min(0).max(100).optional(),
    }),
    output: z.object({brows: z.any()}),
    examples: [{cli: '--session hero brows.set --color #2a1d18 --density 80'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx} = h
      await h.edit((s: any) => {
        if (input.color) s.look.browColor = input.color
        if (input.density != null) s.look.browDensity = input.density
        if (input.length != null) s.look.browLength = input.length
        if (input.softness != null) s.look.browSoftness = input.softness
        s.look.shade = 'studio'
      })
      const l = ctx.s.look
      return {brows: {color: l.browColor, density: l.browDensity, length: l.browLength, softness: l.browSoftness}}
    },
  }),
  command({
    name: 'stubble.set',
    group: 'hair',
    scope: 'session',
    readOnly: false,
    summary:
      'Stubble and beard shadow: --amount 0..100, --color #hex or hair, zones mustache, chin, jaw, cheeks, neck (0..100), and --scalp shade under short hair.',
    description: [
      'A procedural layer on the skin (no grooms or extra assets): amount is the overall density, from a',
      'five-o-clock shadow (~25) through stubble (~50) to a dense short beard (~85). The colour follows the',
      'scalp hair unless set. Zone values scale each area; defaults mustache 100, chin 100, jaw 100, cheeks 70,',
      'neck 45. --amount 0 removes it.',
      '--scalp 0..100 (independent of amount) tints the scalp inside the hairline with the hair colour: the',
      'skin under a fade, a buzz cut or a sparse short groom (pair it with hair.groom taper).',
    ].join('\n'),
    input: z.object({
      amount: z.number().min(0).max(100).optional(),
      scalp: z.number().min(0).max(100).optional().describe('Hair shade on the scalp under short hair'),
      color: z
        .union([hexColor, z.literal('hair')])
        .optional()
        .describe('#hex, or "hair" to follow the hair colour'),
      values: z.record(z.string(), z.number().min(0).max(100)).default({}),
    }),
    output: z.object({stubble: z.any()}),
    assignments: 'values',
    examples: [
      {cli: '--session hero stubble.set --amount 45', input: {amount: 45}},
      {cli: '--session hero stubble.set --amount 60 --color #2a2019 cheeks=40 neck=20'},
      {cli: '--session hero stubble.set --scalp 60'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx} = h
      const zones = ['mustache', 'chin', 'jaw', 'cheeks', 'neck']
      const key = (zone: string) => 'stubble' + zone[0]!.toUpperCase() + zone.slice(1)
      for (const k of Object.keys(input.values))
        if (!zones.includes(k)) throw Error('Unknown stubble zone "' + k + '". Valid: ' + zones.join(', '))
      await h.edit((s: any) => {
        if (input.amount != null) s.look.stubble = input.amount
        if (input.scalp != null) s.look.scalpShade = input.scalp
        if (input.color === 'hair') delete s.look.stubbleColor
        else if (input.color) s.look.stubbleColor = input.color
        for (const [k, v] of Object.entries(input.values)) s.look[key(k)] = v
        s.look.shade = 'studio'
      })
      const l = ctx.s.look
      return {
        stubble: {
          amount: l.stubble ?? 0,
          color: l.stubbleColor ?? 'hair',
          scalp: l.scalpShade ?? 0,
          ...Object.fromEntries(zones.map(z => [z, l[key(z)] ?? null])),
        },
      }
    },
  }),
  command({
    name: 'lashes.set',
    group: 'hair',
    scope: 'session',
    readOnly: false,
    summary:
      'Eyelashes: shape (none, ShortSparse, ShortFine, ShortThin, LongSlightCurl, LongCurl, LongThickCurl, default) and groom values.',
    description:
      'values (0..1): UpperLength, LowerLength, FibreWidth, Curl, Fan, Clumping, Melanin, Redness, Roughness; color: dye #hex.',
    input: z.object({
      shape: z.string().optional(),
      values: z.record(z.string(), z.number().min(0).max(1)).optional(),
      color: hexColor.optional(),
    }),
    output: z.object({lashes: z.any()}),
    positional: ['shape'],
    assignments: 'values',
    examples: [{cli: '--session hero lashes.set LongCurl Curl=0.7'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const shapes = [
        'none',
        'ShortSparse',
        'ShortFine',
        'ShortThin',
        'LongSlightCurl',
        'LongCurl',
        'LongThickCurl',
        'default',
      ]
      if (input.shape && !shapes.includes(input.shape)) throw Error('Unknown lash shape. Valid: ' + shapes.join(', '))
      const keys = [
        'UpperLength',
        'LowerLength',
        'FibreWidth',
        'Curl',
        'Fan',
        'Clumping',
        'Melanin',
        'Redness',
        'Roughness',
      ]
      for (const k of Object.keys(input.values ?? {}))
        if (!keys.includes(k)) throw Error('Unknown lash value "' + k + '". Valid: ' + keys.join(', '))
      if (ctx.s.rig && input.shape) throw Error('Lash shape is locked on a rigged character.')
      await h.edit(
        (s: any) => {
          if (input.shape) s.head.lashes = input.shape
          if (input.values || input.color || input.shape === 'default') {
            const current = s.look.creatorLashes ?? structuredClone(m.lashDefaults)
            s.look.creatorLashes = {...current, ...input.values}
            if (input.color) s.look.creatorLashes.DyeColor = m.linearColor(input.color)
            if (input.shape === 'default') s.look.creatorLashes.bEnableGrooms = true
          }
          s.look.shade = 'studio'
        },
        {panel: true},
      )
      return {lashes: {shape: ctx.s.head.lashes, ...ctx.s.look.creatorLashes}}
    },
  }),
]
