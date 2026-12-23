import {
  BEARD_RANGES,
  BEARD_ZONES,
  beardKey,
  beardOf,
  beardReport,
  GROOM_RANGES,
  GROOM_ZONE_IDS,
  GROOM_ZONE_KEYS,
  LASH_DEFAULTS,
  LASH_SHAPES,
} from '@exhuman/contracts'
import {cuts, guides, settings as groomSettings, validateGroom} from '../hair-studio/curves.ts'
import {isEpicGroom} from '../hair-studio/epic-grooms.ts'
import {isRooted, rootedNames} from '../hair-studio/rooted.ts'
import {random} from '../portrait/surface.ts'
import type {GroomEdit} from '../types/state.ts'
import {lashDefaults} from '../portrait/head-properties.ts'
import {linearColor} from './catalog.ts'
import {checkRange, loose, pick} from './controls.ts'
import type {CommandHandlers} from './handler.ts'

type GroomKey = keyof typeof GROOM_RANGES
type ZoneKey = (typeof GROOM_ZONE_KEYS)[number]
const groomKeys = Object.keys(GROOM_RANGES)
const isGroomKey = (key: string): key is GroomKey => Object.hasOwn(GROOM_RANGES, key)
const isZoneKey = (key: string): key is ZoneKey => GROOM_ZONE_KEYS.some(k => k === key)

/** Dye a share of the locks in the accent color, in place of the streaks an earlier call left. */
function streaked(edits: GroomEdit[], share: number): GroomEdit[] {
  const kept = edits.filter(edit => edit.streaks === undefined)
  if (!share) return kept
  const rng = random(4177),
    hits: [number, number][] = []
  // Guides of one side alternate, so a lock is every second guide of a short run.
  for (let first = 0; first < guides; first += 4)
    for (const side of [0, 1]) {
      const dyed = rng() * 100 < share
      for (let i = first + side; i < first + 4; i += 2) if (dyed) hits.push([i, 0.65 + 0.35 * rng()])
    }
  return [...kept, {op: 'Tint', streaks: share, t: 0, delta: [0, 0, 0], hits}]
}

export const hairHandlers = {
  'hair.set': async (h, input) => {
    const {ctx} = h
    if (input.style === 'none') {
      await h.edit(
        s => {
          Object.assign(s.look, {hair: 'none', showHair: true})
          delete s.look.groom
          delete s.attachments.groom
        },
        {panel: true},
      )
      return {style: 'none', name: null, color: null}
    }
    const grooms = await h.installedGrooms()
    const studio = grooms.find(
      g =>
        loose(g.cut) === loose(input.style) ||
        loose(g.name) === loose(input.style) ||
        loose(g.id) === loose(input.style),
    )
    const procedural = Object.entries(cuts).find(
      ([id, name]) => loose(id) === loose(input.style) || loose(name) === loose(input.style),
    )
    if (!studio && !procedural) {
      throw Error(
        'Unknown hairstyle "' +
          input.style +
          '". Studio: ' +
          grooms.map(g => g.cut).join(', ') +
          '; procedural: ' +
          Object.keys(cuts).join(', ') +
          '.',
      )
    }
    const cut = studio ? studio.cut : procedural![0]
    const name = studio ? studio.name : procedural![1]
    const color = input.color ?? studio?.color ?? ctx.s.look.hairColor ?? '#583c35'
    const groom = groomSettings(cut)
    validateGroom(groom, false)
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

  'hair.color': async (h, input) => {
    const {ctx} = h
    if (!['crop', 'bun', 'studio'].includes(ctx.s.look.hair))
      throw Error('Apply a hairstyle (hair.set) before changing its color.')
    await h.edit(s => {
      s.look.hairColor = input.color
      const g = s.look.groom
      if (!g) return
      if (input.accent) g.accent = input.accent
      if (input.streaks !== undefined) g.edits = streaked(g.edits, input.streaks)
      if (input.rootColor === 'none') {
        for (const key of ['rootColor', 'rootLength', 'rootFeather', 'strandDetail']) delete g[key]
        // Some cuts are drawn with fine strands whatever their colour.
        if (groomSettings(g.cut).strandDetail) g.strandDetail = true
        return
      }
      if (input.rootColor) g.rootColor = input.rootColor
      if (input.rootLength !== undefined) g.rootLength = input.rootLength
      if (input.rootFeather !== undefined) g.rootFeather = input.rootFeather
      if (!g.rootColor) return
      // Roots only show with a length, and only the fine strands can change colour along their way.
      g.rootLength ??= 20
      g.strandDetail = true
    })
    return {color: ctx.s.look.hairColor}
  },

  'hair.groom': async (h, input) => {
    const {ctx} = h
    if (!ctx.s.look.groom) throw Error('Apply a hairstyle (hair.set) first.')
    const zone = input.zone === 'all' ? null : GROOM_ZONE_IDS[input.zone]
    for (const [k, v] of Object.entries(input.values)) {
      if (!isGroomKey(k)) throw Error('Unknown groom key "' + k + '". Valid: ' + groomKeys.join(', '))
      checkRange(k, v, {min: GROOM_RANGES[k][0], max: GROOM_RANGES[k][1]})
      if (zone && !isZoneKey(k)) throw Error(k + ' cannot be set per zone.')
    }
    const rootedCut = isRooted(ctx.s.look.groom.cut)
    const fades = ['fade', 'fadeHeight']
    for (const k of ['tuckLeft', 'tuckRight', 'lineUp', 'flyaway', 'crown', 'hairline', ...fades])
      if (input.values[k] && !rootedCut && !(fades.includes(k) && isEpicGroom(ctx.s.look.groom.cut)))
        throw Error(
          `${k} needs hair rooted all over the head; "${ctx.s.look.groom.cut}" hangs from its parting. Use ${rootedNames.join(', ')}` +
            (fades.includes(k) ? ' or a studio groom, or taper.' : '.'),
        )
    if (input.clear?.length && !zone) throw Error('clear needs a zone: fringe, sides or back.')
    const studio = ctx.stage.figure.studio
    await h.edit(
      s => {
        const g = s.look.groom
        if (!g) return
        const own = zone && g.zones?.[zone]
        if (own) for (const k of input.clear ?? []) delete own[k]
        for (const [k, v] of Object.entries(input.values)) {
          if (zone && isZoneKey(k)) (g.zones[zone] ??= {})[k] = v
          else if (isGroomKey(k)) g[k] = k === 'density' ? Math.round(v) : v
        }
        // Only single, fine strands can each have a colour of their own.
        if (input.values.gray) Object.assign(g, {strandDetail: true, renderMode: 'strands'})
        if (input.renderMode) g.renderMode = input.renderMode
        validateGroom(g, !!s.attachments.groom)
        studio?.refresh()
      },
      {scene: false},
    )
    if (input.renderMode) studio?.display(input.renderMode === 'strands' ? 'Strands' : 'Hybrid')
    if (ctx.motion.active) ctx.motion.refresh()
    return {groom: pick({...ctx.s.look.groom}, [...groomKeys, 'cut', 'renderMode', 'zones'])}
  },

  'brows.set': async (h, input) => {
    const {ctx} = h
    await h.edit(s => {
      if (input.color) s.look.browColor = input.color
      if (input.density != null) s.look.browDensity = input.density
      if (input.length != null) s.look.browLength = input.length
      if (input.softness != null) s.look.browSoftness = input.softness
      if (input.lift != null) s.look.browLift = input.lift
      if (input.thickness != null) s.look.browThickness = input.thickness
      if (input.arch != null) s.look.browArch = input.arch
      s.look.shade = 'studio'
    })
    const l = ctx.s.look
    return {
      brows: {
        color: l.browColor,
        density: l.browDensity,
        length: l.browLength,
        softness: l.browSoftness,
        lift: l.browLift ?? 0,
        thickness: l.browThickness ?? 50,
        arch: l.browArch ?? 50,
      },
    }
  },

  'stubble.set': async (h, input) => {
    const {ctx} = h
    const zones = ['mustache', 'soul', 'chin', 'jaw', 'cheeks', 'neck']
    const key = (zone: string) => 'stubble' + zone[0]!.toUpperCase() + zone.slice(1)
    for (const k of Object.keys(input.values))
      if (!zones.includes(k)) throw Error('Unknown stubble zone "' + k + '". Valid: ' + zones.join(', '))
    await h.edit(s => {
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

  'beard.set': async (h, input) => {
    const {ctx} = h
    const zones: readonly string[] = BEARD_ZONES
    for (const k of Object.keys(input.values))
      if (!zones.includes(k)) throw Error('Unknown beard zone "' + k + '". Valid: ' + zones.join(', '))
    const {style, color, values, ...numbers} = input
    const settings = {...numbers, ...values}
    if (style === 'none' && Object.keys(settings).length) throw Error('"none" shaves the beard; it takes no values.')
    if (!style && !beardOf(ctx.s.look)) throw Error('There is no beard yet. Give a style, e.g. beard.set full.')
    await h.edit(s => {
      if (style) {
        // A new style starts from its own values; the colour and the gray stay with the person.
        for (const k of [...BEARD_ZONES, ...Object.keys(BEARD_RANGES)]) if (k !== 'gray') delete s.look[beardKey(k)]
        if (style === 'none') delete s.look.beard
        else s.look.beard = style
      }
      if (color === 'hair') delete s.look.beardColor
      else if (color) s.look.beardColor = color
      for (const [k, v] of Object.entries(settings)) s.look[beardKey(k)] = v
      s.look.shade = 'studio'
    })
    return {beard: beardReport(ctx.s.look)}
  },

  'lashes.set': async (h, input) => {
    const {ctx} = h
    const shapes: readonly string[] = LASH_SHAPES
    if (input.shape && !shapes.includes(input.shape)) throw Error('Unknown lash shape. Valid: ' + shapes.join(', '))
    const keys = Object.keys(LASH_DEFAULTS)
    for (const k of Object.keys(input.values ?? {}))
      if (!keys.includes(k)) throw Error('Unknown lash value "' + k + '". Valid: ' + keys.join(', '))
    if (ctx.s.rig && input.shape) throw Error('Lash shape is locked on a rigged character.')
    await h.edit(
      s => {
        if (input.shape) s.head.lashes = input.shape
        if (input.values || input.color || input.shape === 'default') {
          const current = s.look.creatorLashes ?? structuredClone(lashDefaults)
          s.look.creatorLashes = {...current, ...input.values}
          if (input.color) s.look.creatorLashes.DyeColor = linearColor(input.color)
          if (input.shape === 'default') s.look.creatorLashes.bEnableGrooms = true
        }
        s.look.shade = 'studio'
      },
      {panel: true},
    )
    return {lashes: {shape: ctx.s.head.lashes, ...ctx.s.look.creatorLashes}}
  },
} satisfies CommandHandlers
