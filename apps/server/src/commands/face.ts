// Face shape, expressions, gaze, eyes, skin and makeup.
import {z} from 'zod'
import {command, hexColor} from '../spec.ts'

const sideEnum = z.enum(['both', 'left', 'right'])

export const faceCommands = [
  command({
    name: 'face.params',
    group: 'face',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'Face controls with current values: shape sliders, anatomy rows, expression channels, presets.',
    input: z.object({
      section: z.enum(['shape', 'anatomy', 'expression', 'all']).default('all'),
      group: z.string().optional().describe('Filter by group, e.g. Nose, Mouth, Eyes, Brows'),
    }),
    output: z.object({shape: z.array(z.any()).optional(), anatomy: z.any().optional(), expression: z.any().optional()}),
    positional: ['section'],
    examples: [{cli: '--session hero face.params shape --group Nose'}, {cli: '--session hero face.params expression'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const head = ctx.body.head,
        s = ctx.s.head
      const want = (g: string) => !input.group || g.toLowerCase() === input.group.toLowerCase()
      const out: any = {}
      if (input.section === 'all' || input.section === 'shape') {
        out.shape = head.controls
          .filter((c: any) => want(c.group))
          .map((c: any) => ({
            key: c.id,
            label: c.label,
            group: c.group,
            min: c.min,
            max: c.max,
            value: s.values?.[c.id] ?? 0,
          }))
      }
      if (input.section === 'all' || input.section === 'anatomy') {
        out.anatomy = Object.fromEntries(
          Object.entries(m.anatomy)
            .filter(([g]) => want(g))
            .map(([g, rows]: any) => [
              g,
              rows.map((r: any) => ({
                key: r.id,
                label: r.label,
                min: -100,
                max: 100,
                left: s.anatomy?.left?.[r.id] ?? 0,
                right: s.anatomy?.right?.[r.id] ?? 0,
              })),
            ]),
        )
      }
      if (input.section === 'all' || input.section === 'expression') {
        const expr = typeof s.expression === 'object' ? s.expression : {}
        out.expression = {
          presets: Object.keys(m.expressionPresets),
          channels: head.expressions
            .filter((c: any) => want(c.group))
            .map((c: any) => ({
              key: c.id,
              label: c.label,
              group: c.group,
              min: c.min,
              max: c.max,
              value: expr[c.id] ?? 0,
            })),
          gaze: {x: expr.lookX ?? 0, y: expr.lookY ?? 0},
        }
      }
      return out
    },
  }),
  command({
    name: 'face.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Set face shape sliders (−100..100), e.g. noseLength=30 jawWidth=-20; or anatomy rows with --anatomy.',
    description:
      'Same as Face → Shape sliders (head.values). With --anatomy true the keys are anatomy rows (head.anatomy) applied to --side.',
    input: z.object({
      values: z.record(z.string(), z.number().min(-100).max(100)),
      anatomy: z.boolean().default(false),
      side: sideEnum.default('both'),
    }),
    output: z.object({values: z.record(z.string(), z.any())}),
    assignments: 'values',
    examples: [
      {cli: '--session hero face.set noseLength=25 jawWidth=-15 eyeSize=10'},
      {cli: '--session hero face.set cheekbones=30 --anatomy true'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m, findControl} = h
      if (input.anatomy) {
        const rows = Object.values(m.anatomy).flat() as any[]
        const entries = Object.entries(input.values).map(
          ([k, v]) => [findControl(rows, k, 'anatomy row'), v] as [any, number],
        )
        const sides = input.side === 'both' ? ['left', 'right'] : [input.side]
        await h.edit((s: any) => {
          for (const side of sides) {
            const map = ((s.head.anatomy ??= {})[side] ??= {})
            for (const [r, v] of entries) {
              if (v) map[r.id] = v
              else delete map[r.id]
            }
          }
        })
        return {values: ctx.s.head.anatomy}
      }
      const entries = Object.entries(input.values).map(
        ([k, v]) => [findControl(ctx.body.head.controls, k, 'face control'), v] as [any, number],
      )
      await h.edit((s: any) => {
        for (const [c, v] of entries) s.head.values[c.id] = v
      })
      return {values: Object.fromEntries(entries.map(([c]) => [c.id, ctx.s.head.values[c.id]]))}
    },
  }),
  command({
    name: 'face.expression',
    group: 'face',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Apply an expression preset (smile, laugh, surprise, ...) and/or set expression channels (0..1) and gaze.',
    input: z.object({
      preset: z
        .string()
        .optional()
        .describe('neutral, smile, laugh, surprise, browFurrow, browQuery, concern, blink, teeth'),
      values: z
        .record(z.string(), z.number().min(-1).max(1))
        .optional()
        .describe('Channel key → value, e.g. browRaise=0.4'),
      gaze: z.array(z.number().min(-1).max(1)).length(2).optional().describe('[x, y] eye direction, -1..1'),
    }),
    output: z.object({expression: z.any()}),
    positional: ['preset'],
    assignments: 'values',
    examples: [
      {cli: '--session hero face.expression smile'},
      {cli: '--session hero face.expression browRaise=0.5 --gaze 0.3,0'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m, findControl} = h
      let preset: any
      if (input.preset) {
        preset =
          m.expressionPresets[input.preset] ??
          Object.entries(m.expressionPresets).find(([k]) => k.toLowerCase() === input.preset.toLowerCase())?.[1]
        if (!preset)
          throw Error(
            'Unknown expression preset "' + input.preset + '". Valid: ' + Object.keys(m.expressionPresets).join(', '),
          )
      }
      const entries = Object.entries(input.values ?? {}).map(
        ([k, v]) => [findControl(ctx.body.head.expressions, k, 'expression channel'), v] as [any, number],
      )
      for (const [c, v] of entries)
        if (v < c.min || v > c.max) throw Error(c.label + ' must be within ' + c.min + '–' + c.max + '.')
      if (!preset && !entries.length && !input.gaze) throw Error('Give a preset, channel values or --gaze.')
      await h.edit(
        (s: any) => {
          if (preset) {
            s.head.expression = {...preset.values}
            s.head.rawExpression = {}
          }
          if (typeof s.head.expression !== 'object' || !s.head.expression) s.head.expression = {}
          for (const [c, v] of entries) s.head.expression[c.id] = v
          if (input.gaze) m.setGaze(s.head, input.gaze[0], input.gaze[1])
        },
        {panel: true},
      )
      return {expression: ctx.s.head.expression}
    },
  }),
  command({
    name: 'look.params',
    group: 'face',
    scope: 'session',
    readOnly: true,
    summary:
      'Skin, eye, lip and makeup controls with ranges and current values (colors as #hex), plus the tone, finish and type choices.',
    description:
      "Everything skin.set, eyes.set, lips.set and makeup.set accept. Skin controls are grouped as in the editor's Skin panel; makeup colors are converted from the editor's linear values to #hex.",
    input: z.object({section: z.enum(['skin', 'eyes', 'lips', 'makeup', 'all']).default('all')}),
    output: z.object({
      skin: z.any().optional(),
      eyes: z.any().optional(),
      lips: z.any().optional(),
      makeup: z.any().optional(),
    }),
    positional: ['section'],
    examples: [{cli: '--session hero look.params'}, {cli: '--session hero look.params makeup'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const look = ctx.s.look,
        out: any = {}
      const want = (k: string) => input.section === 'all' || input.section === k
      if (want('skin')) {
        out.skin = {
          tone: look.skin,
          tones: m.tones,
          finishes: Object.keys(m.finishes),
          library: look.skinLibrary ?? 'procedural',
          libraries: m.skinLibrary,
          groups: m.skinGroups.map((g: any) => ({
            name: g.name,
            controls: g.controls.map((c: any) => ({
              key: c.id,
              label: c.label,
              min: c.min,
              max: c.max,
              step: c.step,
              unit: c.unit,
              default: c.default,
              value: look[c.id] ?? c.default,
            })),
          })),
        }
        // Which finish the values spell out; applyFinish leaves the groups it does not own alone.
        const current = {...look}
        for (const c of m.skinControls) current[c.id] ??= c.default
        out.skin.finish =
          Object.keys(m.finishes).find(id => {
            const applied = {...current}
            m.applyFinish(applied, id)
            return m.skinControls.every((c: any) => Math.abs(applied[c.id] - current[c.id]) < 1e-6)
          }) ?? null
      }
      if (want('eyes')) {
        const fields: any[] = Object.values(m.eyeFields)
        const side = (name: string) => {
          const eye = m.eyeLook(look, name)
          return Object.fromEntries(fields.map(f => [f.id, eye[f.id] ?? f.default]))
        }
        const left = side('left')
        const presetOf = (eye: string) => {
          if (look.eyeSource !== 'creator' || !look.creatorEyes) return null
          const now = JSON.stringify(m.checkedPair(look.creatorEyes)[eye])
          const index = m.eyePresets.findIndex((entry: any) => JSON.stringify(m.checkedPair(entry)[eye]) === now)
          return index < 0 ? null : index + 1
        }
        out.eyes = {
          source: look.eyeSource ?? null,
          presets: m.eyePresets.length,
          preset: {left: presetOf('EyeLeft'), right: presetOf('EyeRight')},
          sides: {left, right: side('right')},
          fields: fields.map(f => ({
            key: f.id,
            label: f.label,
            type: f.type === 'color' || typeof f.default === 'string' ? 'color' : 'range',
            min: f.min ?? 0,
            max: f.max ?? 100,
            default: f.default,
            value: left[f.id],
          })),
        }
      }
      if (want('lips')) {
        out.lips = {
          map: !!look.lipMap,
          controls: m.lipControls.map((c: any) => ({
            key: c.id,
            label: c.label,
            type: c.type,
            ...(c.type === 'color' ? {} : {min: c.min, max: c.max}),
            default: c.default,
            value: look[c.id] ?? c.default,
          })),
        }
      }
      if (want('makeup')) {
        const current = m.makeupFor(look)
        const plain = (v: any) =>
          Array.isArray(v) && v.length >= 3 && v.every((x: any) => typeof x === 'number') ? m.hexColor(v) : v
        out.makeup = {
          types: m.makeupTypes,
          layers: Object.fromEntries(
            Object.entries(current).map(([layer, values]: any) => [
              layer,
              Object.fromEntries(Object.entries(values).map(([k, v]) => [k, plain(v)])),
            ]),
          ),
        }
      }
      return out
    },
  }),
  command({
    name: 'eyes.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary: 'Procedural eye look: eyeColor (#hex), iris/pupil size, ring, veins, wetness, ... per side.',
    description:
      'Keys: eyeColor, eyeInnerColor (#hex); eyeInnerMix, eyeIris, eyePupil, eyeRing, eyeRotation, eyeFibres, eyeFractal, eyeCrypts, eyeFurrows, eyeRelief, eyeSeed, eyeVeins, eyeVesselReach, eyeIrisDepth, eyeWetness (numbers). Switches the eyes to the procedural (studio) source.',
    input: z.object({
      values: z.record(z.string(), z.union([z.number(), hexColor])),
      side: sideEnum.default('both'),
    }),
    output: z.object({eyes: z.any()}),
    assignments: 'values',
    examples: [{cli: '--session hero eyes.set eyeColor=#3b6a8a eyePupil=35'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const fields = m.eyeFields
      for (const [k, v] of Object.entries(input.values)) {
        const f = fields[k]
        if (!f) throw Error('Unknown eye field "' + k + '". Valid: ' + Object.keys(fields).join(', '))
        if (typeof v === 'number' && Number.isFinite(f.min) && (v < f.min || v > f.max))
          throw Error(k + ' must be within ' + f.min + '–' + f.max + '.')
      }
      await h.edit(
        (s: any) => {
          // Without Creator eyes the procedural source is the default; a project file drops the
          // redundant 'studio' on read, so writing it would make a reopened project hash differently.
          if (s.look.creatorEyes) s.look.eyeSource = 'studio'
          else delete s.look.eyeSource
          for (const [k, v] of Object.entries(input.values)) m.paintEye(s.look, input.side, k, v)
          s.look.shade = 'studio'
        },
        {panel: true, scene: true},
      )
      const look = m.eyeLook(ctx.s.look, input.side === 'right' ? 'right' : 'left')
      return {eyes: Object.fromEntries(Object.keys(input.values).map(k => [k, look[k]]))}
    },
  }),
  command({
    name: 'eyes.preset',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary: 'Apply one of the MetaHuman Creator eye presets (1-based index; catalog.list eyes names each colour).',
    input: z.object({index: z.number().int().min(1)}),
    output: z.object({index: z.number(), name: z.string().nullable()}),
    positional: ['index'],
    examples: [{cli: '--session hero eyes.preset 3'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {modules: m} = h
      const entry = m.eyePresets[input.index - 1]
      if (!entry) throw Error('Eye preset index must be 1–' + m.eyePresets.length + '.')
      const pair = m.checkedPair(entry)
      if (!m.hasEyeMaps(pair)) await m.prepareEyeMaps(pair)
      await h.edit(
        (s: any) => {
          m.applyMaterialPreset(s.look, {eyes: pair})
          s.look.shade = 'studio'
        },
        {panel: true, scene: true},
      )
      return {index: input.index, name: entry.label ?? null}
    },
  }),
  command({
    name: 'skin.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Skin tone (#hex or tone index), finish preset, library map and the 66 skin shader controls.',
    description:
      'tone: #hex or 0–15 from catalog.list tones. finish: Natural, Soft matte, Dewy, Oily, After exercise, Freckled, Weathered. library: procedural (others need optional content). values: skin control key → number (see state.get look).',
    input: z.object({
      tone: z.union([hexColor, z.number().int().min(0).max(15)]).optional(),
      finish: z.string().optional(),
      library: z.string().optional(),
      values: z.record(z.string(), z.number()).optional(),
    }),
    output: z.object({skin: z.any()}),
    assignments: 'values',
    examples: [
      {cli: '--session hero skin.set --tone #c68e6e --finish Dewy'},
      {cli: '--session hero skin.set skinFreckles=40 skinOil=35'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m, findControl} = h
      const tone = typeof input.tone === 'number' ? m.tones[input.tone] : input.tone
      if (input.finish && !m.finishes[input.finish])
        throw Error('Unknown finish "' + input.finish + '". Valid: ' + Object.keys(m.finishes).join(', '))
      if (input.library && !m.skinLibrary[input.library])
        throw Error('Unknown skin library "' + input.library + '". Valid: ' + Object.keys(m.skinLibrary).join(', '))
      const entries = Object.entries(input.values ?? {}).map(
        ([k, v]) => [findControl(m.skinControls, k, 'skin control'), v] as [any, number],
      )
      for (const [c, v] of entries)
        if (v < c.min || v > c.max) throw Error(c.label + ' (' + c.id + ') must be within ' + c.min + '–' + c.max + '.')
      if (ctx.s.look.shade !== 'studio')
        await h.edit(
          (s: any) => {
            s.look.shade = 'studio'
          },
          {panel: true},
        )
      await h.edit(
        (s: any) => {
          if (tone) s.look.skin = tone
          if (input.finish) m.applyFinish(s.look, input.finish)
          if (input.library) s.look.skinLibrary = input.library
          for (const [c, v] of entries) s.look[c.id] = v
        },
        // A full redraw: the surface alone does not know what the worn clothes cover, and would
        // paint the plain top back on.
        {scene: true},
      )
      const look = ctx.s.look
      return {
        skin: {
          tone: look.skin,
          library: look.skinLibrary ?? 'procedural',
          ...Object.fromEntries(entries.map(([c]) => [c.id, look[c.id]])),
        },
      }
    },
  }),
  command({
    name: 'lips.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary:
      'Base lip look (not makeup): lipColor, lipLowerColor (#hex); lipTint, lipGloss, lipCorners, lipDefinition, ... (0..100).',
    description: [
      "The Face → Lips panel's surface controls; makeup.set Lips paints a makeup layer on top of these.",
      'Colors (#hex): lipColor, lipLowerColor. Ranges 0..100: lipLowerMix (how much the lower lip takes lipLowerColor),',
      'lipTint (saturation of the lip color), lipGloss, lipGradient, lipFeather (edge softness), lipScattering,',
      'lipDefinition (fold definition), lipCorners (corner fade), lipFine (relief), lipMapStrength (photo-fitted lips only),',
      'lipBounce, lipDepth (inner lip shading), lowerLipShade (shadow below the lip). Current values: look.params lips.',
    ].join('\n'),
    input: z.object({values: z.record(z.string(), z.union([z.number(), hexColor]))}),
    output: z.object({lips: z.record(z.string(), z.union([z.number(), z.string()]))}),
    assignments: 'values',
    examples: [
      {cli: '--session hero lips.set lipTint=4 lipGloss=12', input: {values: {lipTint: 4, lipGloss: 12}}},
      {cli: '--session hero lips.set lipColor=#a0675f lipLowerColor=#a86f66 lipCorners=70'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const controls = new Map(m.lipControls.map((c: any) => [c.id, c]))
      for (const [k, v] of Object.entries(input.values)) {
        const c: any = controls.get(k)
        if (!c) throw Error('Unknown lip control "' + k + '". Valid: ' + [...controls.keys()].join(', '))
        if (c.type === 'color' && typeof v !== 'string') throw Error(k + ' takes a #hex color.')
        if (c.type !== 'color' && (typeof v !== 'number' || v < c.min || v > c.max))
          throw Error(k + ' must be within ' + c.min + '–' + c.max + '.')
      }
      await h.edit((s: any) => {
        for (const [k, v] of Object.entries(input.values)) s.look[k] = v
        s.look.shade = 'studio'
      })
      return {lips: Object.fromEntries(Object.keys(input.values).map(k => [k, ctx.s.look[k]]))}
    },
  }),
  command({
    name: 'makeup.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary:
      'Creator makeup: Foundation, Eyes, Blush, Lips layers (type, #hex colors, intensity/roughness/opacity 0..1).',
    description: [
      'Types — Eyes: None, ThinLiner, SoftSmokey, FullThinLiner, CatEye, PandaSmudge, DramaticSmudge, DoubleMod, ClassicBar;',
      'Blush: None, Angled, Apple, LowSweep, HighCurve; Lips: None, Natural, Hollywood, Cupid.',
      'Fields — Foundation: bApplyFoundation, PresetIndex (0–34 shade), Intensity, Roughness, Concealer;',
      'Eyes: Type, PrimaryColor, SecondaryColor, Roughness, Opacity, Edge, SecondaryStrength, Metalness;',
      'Blush: Type, Color, Intensity, Roughness; Lips: Type, Color, Roughness, Opacity, Metalness. Colors as #hex.',
    ].join('\n'),
    input: z.object({
      layer: z.enum(['Foundation', 'Eyes', 'Blush', 'Lips']),
      values: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
    }),
    output: z.object({makeup: z.any()}),
    positional: ['layer'],
    assignments: 'values',
    examples: [
      {cli: '--session hero makeup.set Lips Type=Natural Color=#8a2b35 Opacity=0.6'},
      {cli: '--session hero makeup.set Eyes Type=CatEye'},
    ],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const current = m.makeupFor(ctx.s.look)
      const layer = {...current[input.layer]}
      for (const [k, v] of Object.entries(input.values)) {
        if (!(k in layer))
          throw Error('Unknown ' + input.layer + ' field "' + k + '". Valid: ' + Object.keys(layer).join(', '))
        layer[k] = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? m.linearColor(v) : v
      }
      if (input.layer === 'Foundation' && 'PresetIndex' in input.values) {
        layer.Color = m.shiftFoundation(m.skinLinear(ctx.s.look), layer.PresetIndex)
        layer.bApplyFoundation ??= true
      }
      const next = m.checkedMakeup({...current, [input.layer]: layer})
      if (!m.masksReady(next)) await m.prepareMakeup(next)
      await h.edit(
        (s: any) => {
          s.look.creatorMakeup = next
          s.look.makeupBase = s.look.skin
          s.look.shade = 'studio'
        },
        {panel: true, scene: true},
      )
      return {makeup: ctx.s.look.creatorMakeup[input.layer]}
    },
  }),
]
