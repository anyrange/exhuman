import {GROOM_RANGES, GROOM_ZONE_IDS, GROOM_ZONE_KEYS, LASH_DEFAULTS, LASH_SHAPES} from '@exhuman/contracts'
import {cuts, settings as groomSettings, validateGroom} from '../hair-studio/curves.ts'
import {lashDefaults} from '../portrait/head-properties.ts'
import {linearColor} from './catalog.ts'
import {checkRange, loose, pick} from './controls.ts'
import type {CommandHandlers} from './handler.ts'

type GroomKey = keyof typeof GROOM_RANGES
type ZoneKey = (typeof GROOM_ZONE_KEYS)[number]
const groomKeys = Object.keys(GROOM_RANGES)
const isGroomKey = (key: string): key is GroomKey => Object.hasOwn(GROOM_RANGES, key)
const isZoneKey = (key: string): key is ZoneKey => GROOM_ZONE_KEYS.some(k => k === key)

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
      if (!input.rootColor || !s.look.groom) return
      if (input.rootColor === 'none') delete s.look.groom.rootColor
      else s.look.groom.rootColor = input.rootColor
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
        if (input.renderMode) g.renderMode = input.renderMode
        validateGroom(g, !!s.attachments.groom)
        studio?.refresh()
      },
      {scene: false},
    )
    if (input.renderMode) studio?.display(input.renderMode)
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
      s.look.shade = 'studio'
    })
    const l = ctx.s.look
    return {brows: {color: l.browColor, density: l.browDensity, length: l.browLength, softness: l.browSoftness}}
  },

  'stubble.set': async (h, input) => {
    const {ctx} = h
    const zones = ['mustache', 'chin', 'jaw', 'cheeks', 'neck']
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
