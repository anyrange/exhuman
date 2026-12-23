import {seenTone} from '@exhuman/contracts'
import {Vector3} from 'three'
import {setGaze} from '../app/gaze.ts'
import {eyeFrame, gazeAt} from '../posing/gaze-target.ts'
import {ageOf, ageParts} from '../head/age.ts'
import {anatomy} from '../head/anatomy.ts'
import {rangeOf} from '../head/ranges.ts'
import {smoothRegions} from '../head/smoothing.ts'
import {expressionPresets} from '../head/catalog.ts'
import {checkedPair, eyePresets} from '../portrait/creator-eyes.ts'
import {hasEyeMaps, prepareEyeMaps} from '../portrait/eye-atlas.ts'
import {eyeFields, eyeLook, paintEye} from '../portrait/eye-settings.ts'
import {masksReady, prepareMakeup} from '../portrait/makeup-material.ts'
import {checkedMakeup, leftEyeColors, makeupFor, makeupTypes, shiftFoundation, skinLinear} from '../portrait/makeup.ts'
import {detailControls, detailGroups, marksOf} from '../skin/detail.ts'
import {applyFinish, finishes, skinControls, skinGroups, skinLibrary, tones} from '../skin/parameters.ts'
import {hexColor, linearColor, lipControls} from './catalog.ts'
import {character, checkRange, findControl, matchControl, namedKeys, round, unknownControl} from './controls.ts'
import type {EngineApi} from '../host/page-api.ts'
import type {CommandHandlers} from './handler.ts'

type AnatomySides = Partial<Record<'left' | 'right', Record<string, number>>>

const allSkin = [...skinControls, ...detailControls]

const smoothingOf = (layer: Record<string, unknown> | undefined) => ({
  cheeks: Number(layer?.cheeks ?? 0),
  chin: Number(layer?.chin ?? 0),
  forehead: Number(layer?.forehead ?? 0),
})

/** The distance of the camera of the front views. */
const viewer = 4

function aimAt({ctx}: EngineApi, target: 'camera' | readonly [number, number, number]) {
  const eyes = eyeFrame(ctx.fitIdentity(false, ctx.s))
  if (!eyes) throw Error('This character has no eyes to turn.')
  // The front views look at the character from straight ahead, at the height of what they show.
  const point =
    target === 'camera'
      ? new Vector3(0, new Vector3().setFromMatrixPosition(eyes).y, viewer)
      : new Vector3(...target).sub(ctx.stage.figure.group.position)
  const gaze = gazeAt(eyes, point)
  if (!gaze) throw Error('That point is behind the face. Turn the head or the body toward it first.')
  return {x: round(gaze.x, 3), y: round(gaze.y, 3), limited: gaze.limited}
}

export const faceHandlers = {
  'face.params': async (h, input) => {
    const {ctx} = h
    const {head} = character(h)
    const s = ctx.s.head
    const sides = s.anatomy as AnatomySides | undefined
    const want = (g: string) => !input.group || g.toLowerCase() === input.group.toLowerCase()
    const out: Record<string, unknown> = {}
    if (input.section === 'all' || input.section === 'shape') {
      out.shape = head.controls
        .filter(c => want(c.group))
        .map(c => ({
          key: c.id,
          label: c.label,
          group: c.group,
          min: c.min,
          max: c.max,
          value: s.values?.[c.id] ?? 0,
        }))
      out.smoothing = smoothingOf(s.smoothing)
      if (s.age) out.age = ageOf(s.age)
      if (s.likeness) out.likeness = {from: s.likeness.from, strength: s.likeness.strength}
    }
    if (input.section === 'all' || input.section === 'anatomy') {
      out.anatomy = Object.fromEntries(
        Object.entries(anatomy)
          .filter(([g]) => want(g))
          .map(([g, rows]) => [
            g,
            rows.map(r => ({
              key: r.id,
              label: r.label,
              min: rangeOf(r.id)[0],
              max: rangeOf(r.id)[1],
              left: sides?.left?.[r.id] ?? 0,
              right: sides?.right?.[r.id] ?? 0,
            })),
          ]),
      )
    }
    if (input.section === 'all' || input.section === 'expression') {
      const expr = s.expression && typeof s.expression === 'object' ? s.expression : {}
      out.expression = {
        presets: Object.keys(expressionPresets),
        channels: head.expressions
          .filter(c => want(c.group))
          .map(c => ({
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

  'face.set': async (h, input) => {
    const {ctx} = h
    const {head} = character(h)
    const rows = Object.values(anatomy).flat()
    // The two tables share no key, so each key finds its own unless the caller asked for anatomy rows only.
    const shape: (readonly [(typeof head.controls)[number], number])[] = [],
      parts: (readonly [(typeof rows)[number], number])[] = []
    for (const [key, value] of Object.entries(input.values)) {
      const control = input.anatomy ? undefined : matchControl(head.controls, key)
      const row = control ? undefined : matchControl(rows, key)
      const known = control ?? row
      if (known)
        checkRange(known.label + ' (' + known.id + ')', value, {min: rangeOf(known.id)[0], max: rangeOf(known.id)[1]})
      if (control) shape.push([control, value])
      else if (row) parts.push([row, value])
      else throw Error(unknownControl(input.anatomy ? rows : [...head.controls, ...rows], key, 'face control'))
    }
    const sides = input.side === 'both' ? (['left', 'right'] as const) : [input.side]
    await h.edit(s => {
      const values = (s.head.values ??= {})
      for (const [c, v] of shape) values[c.id] = v
      if (!parts.length) return
      const anatomy = (s.head.anatomy ??= {}) as AnatomySides
      for (const side of sides) {
        const map = (anatomy[side] ??= {})
        for (const [r, v] of parts) {
          if (v) map[r.id] = v
          else delete map[r.id]
        }
      }
    })
    return {
      values: {
        ...Object.fromEntries(shape.map(([c]) => [c.id, ctx.s.head.values?.[c.id]])),
        ...(parts.length || input.anatomy ? ctx.s.head.anatomy : {}),
      },
    }
  },

  'face.expression': async (h, input) => {
    const {ctx} = h
    const {head} = character(h)
    const wanted = input.preset?.toLowerCase()
    const preset =
      input.preset == null
        ? null
        : (expressionPresets[input.preset] ??
          Object.entries(expressionPresets).find(([k]) => k.toLowerCase() === wanted)?.[1])
    if (preset === undefined)
      throw Error(
        'Unknown expression preset "' + input.preset + '". Valid: ' + Object.keys(expressionPresets).join(', '),
      )
    const entries = Object.entries(input.values ?? {}).map(
      ([k, v]) => [findControl(head.expressions, k, 'expression channel'), v] as const,
    )
    for (const [c, v] of entries) checkRange(c.label, v, c)
    if (!preset && !entries.length && !input.gaze && !input.lookAt)
      throw Error('Give a preset, channel values, --gaze or --look-at.')
    if (input.gaze && input.lookAt) throw Error('Give --gaze or --look-at, not both.')
    const aim = input.lookAt && aimAt(h, input.lookAt)
    await h.edit(
      s => {
        if (preset) {
          s.head.expression = {...preset.values}
          s.head.rawExpression = {}
        }
        if (typeof s.head.expression !== 'object' || !s.head.expression) s.head.expression = {}
        const expression = s.head.expression
        for (const [c, v] of entries) expression[c.id] = v
        if (input.gaze) setGaze(s.head, input.gaze[0], input.gaze[1])
        if (aim) setGaze(s.head, aim.x, aim.y)
      },
      {panel: true},
    )
    return {expression: ctx.s.head.expression, ...(aim && aim.limited ? {limited: true} : {})}
  },

  'face.smooth': async (h, input) => {
    const {ctx} = h
    character(h)
    for (const k of Object.keys(input.values))
      if (!smoothRegions.includes(k)) throw Error('Unknown area "' + k + '". Valid: ' + smoothRegions.join(', '))
    if (input.amount == null && !Object.keys(input.values).length)
      throw Error('Give --amount or an area, e.g. face.smooth --amount 40 or face.smooth forehead=70.')
    await h.edit(s => {
      const all = input.amount == null ? {} : Object.fromEntries(smoothRegions.map(k => [k, input.amount]))
      const layer: Record<string, unknown> = {...s.head.smoothing, ...all, ...input.values}
      for (const k of smoothRegions) if (!layer[k]) delete layer[k]
      if (Object.keys(layer).length) s.head.smoothing = layer
      else delete s.head.smoothing
    })
    return {smoothing: smoothingOf(ctx.s.head.smoothing)}
  },

  'face.age': async (h, input) => {
    const {ctx} = h
    character(h)
    for (const k of Object.keys(input.values))
      if (!(ageParts as readonly string[]).includes(k))
        throw Error('Unknown part "' + k + '". Valid: ' + ageParts.join(', '))
    if (input.years == null && !ctx.s.head.age) throw Error('Give the years first, e.g. face.age 45.')
    await h.edit(
      s => {
        if (input.years === 'none') delete s.head.age
        else {
          const layer: Record<string, unknown> = {...(s.head.age as object | undefined), ...input.values}
          if (input.years != null) layer.years = input.years
          for (const k of ageParts) if (layer[k] === 100) delete layer[k]
          s.head.age = layer
        }
        s.look.shade = 'studio'
      },
      {scene: true},
    )
    return {age: ctx.s.head.age ? ageOf(ctx.s.head.age) : null}
  },

  'look.params': async (h, input) => {
    const {ctx} = h
    const look = ctx.s.look
    const out: Record<string, unknown> = {}
    const want = (k: string) => input.section === 'all' || input.section === k
    if (want('skin')) {
      const skin = {
        tone: look.skin,
        tones: tones,
        finishes: Object.keys(finishes),
        library: look.skinLibrary ?? 'procedural',
        libraries: skinLibrary,
        marks: marksOf(look),
        ...(look.photoSkin ? {photo: {from: look.photoSkin.from, strength: look.photoSkin.strength}} : {}),
        groups: [...skinGroups, ...detailGroups].map(g => ({
          name: g.name,
          controls: g.controls.map(c => ({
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
      const values = (from: typeof look) => skinControls.map(c => Number(from[c.id] ?? c.default))
      const current = values(look)
      const [base] = Object.keys(finishes)
        .map(id => {
          const applied = {...look}
          for (const c of skinControls) applied[c.id] ??= c.default
          applyFinish(applied, id)
          const wanted = values(applied)
          const changed = skinControls.filter((_, i) => Math.abs((wanted[i] ?? 0) - (current[i] ?? 0)) >= 1e-6)
          return {finish: id, changed: changed.map(c => c.id)}
        })
        .sort((a, b) => a.changed.length - b.changed.length)
      out.skin = {...skin, finish: base && !base.changed.length ? base.finish : null, base}
    }
    if (want('eyes')) {
      const fields = Object.values(eyeFields)
      const side = (name: string): Record<string, unknown> => {
        const eye = eyeLook(look, name)
        return Object.fromEntries(fields.map(f => [f.id, eye[f.id] ?? f.default]))
      }
      const left = side('left')
      const presetOf = (eye: 'EyeLeft' | 'EyeRight') => {
        if (look.eyeSource !== 'creator' || !look.creatorEyes) return null
        const now = JSON.stringify(checkedPair(look.creatorEyes)[eye])
        const index = eyePresets.findIndex(entry => JSON.stringify(checkedPair(entry)[eye]) === now)
        return index < 0 ? null : index + 1
      }
      out.eyes = {
        source: look.eyeSource ?? null,
        presets: eyePresets.length,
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
        controls: lipControls.map(c => ({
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
      const current = makeupFor(look)
      const plain = (v: unknown) =>
        Array.isArray(v) && v.length >= 3 && v.every(x => typeof x === 'number') ? hexColor(v) : v
      out.makeup = {
        types: makeupTypes,
        layers: Object.fromEntries(
          Object.entries(current).map(([layer, values]) => [
            layer,
            Object.fromEntries(Object.entries(values).map(([k, v]) => [k, plain(v)])),
          ]),
        ),
      }
    }
    return out
  },

  'eyes.set': async (h, input) => {
    const {ctx} = h
    for (const [k, v] of Object.entries(input.values)) {
      const f = eyeFields[k]
      if (!f) throw Error(unknownControl(namedKeys(Object.keys(eyeFields)), k, 'eye field'))
      if (typeof v === 'number' && Number.isFinite(f.min)) checkRange(k, v, f)
    }
    await h.edit(
      s => {
        // Without Creator eyes the procedural source is the default; a project file drops the
        // redundant 'studio' on read, so writing it would make a reopened project hash differently.
        if (s.look.creatorEyes) s.look.eyeSource = 'studio'
        else delete s.look.eyeSource
        for (const [k, v] of Object.entries(input.values)) paintEye(s.look, input.side, k, v)
        s.look.shade = 'studio'
      },
      {panel: true, scene: true},
    )
    const look = eyeLook(ctx.s.look, input.side === 'right' ? 'right' : 'left')
    return {eyes: Object.fromEntries(Object.keys(input.values).map(k => [k, look[k]]))}
  },

  'eyes.preset': async (h, input) => {
    const entry = eyePresets[input.index - 1]
    if (!entry) throw Error('Eye preset index must be 1–' + eyePresets.length + '.')
    const pair = checkedPair(entry)
    if (!hasEyeMaps(pair)) await prepareEyeMaps(pair)
    await h.edit(
      s => {
        s.look.eyeSource = 'creator'
        s.look.creatorEyes = pair
        s.look.shade = 'studio'
      },
      {panel: true, scene: true},
    )
    return {index: input.index, name: entry.label ?? null}
  },

  'skin.set': async (h, input) => {
    const {ctx} = h
    if (input.color && input.tone != null) throw Error('Give color (as seen) or tone (raw pigment), not both.')
    const tone = input.color ? seenTone(input.color) : typeof input.tone === 'number' ? tones[input.tone] : input.tone
    if (input.finish && !finishes[input.finish])
      throw Error('Unknown finish "' + input.finish + '". Valid: ' + Object.keys(finishes).join(', '))
    if (input.library && !skinLibrary[input.library])
      throw Error('Unknown skin library "' + input.library + '". Valid: ' + Object.keys(skinLibrary).join(', '))
    const entries = Object.entries(input.values ?? {}).map(
      ([k, v]) => [findControl(allSkin, k, 'skin control'), v] as const,
    )
    for (const [c, v] of entries) checkRange(c.label + ' (' + c.id + ')', v, c)
    if (ctx.s.look.shade !== 'studio')
      await h.edit(
        s => {
          s.look.shade = 'studio'
        },
        {panel: true},
      )
    await h.edit(
      s => {
        if (tone) s.look.skin = tone
        // A colour taken from a picture needs skin that keeps its undertone; own values come after.
        if (input.color)
          for (const [id, v] of [
            ['skinUndertone', 100],
            ['skinVariation', 60],
            ['skinPores', 60],
          ] as const)
            s.look[id] ??= v
        if (input.marks) {
          if (input.marks.length) s.look.skinMarks = marksOf({...s.look, skinMarks: input.marks})
          else delete s.look.skinMarks
        }
        if (input.finish) applyFinish(s.look, input.finish)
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
        ...(input.color ? {seen: input.color} : {}),
        ...Object.fromEntries(entries.map(([c]) => [c.id, look[c.id]])),
      },
    }
  },

  'lips.set': async (h, input) => {
    const {ctx} = h
    const controls = new Map(lipControls.map(c => [c.id, c]))
    for (const [k, v] of Object.entries(input.values)) {
      const c = controls.get(k)
      if (!c) throw Error(unknownControl(namedKeys([...controls.keys()]), k, 'lip control'))
      if (c.type === 'color' && typeof v !== 'string') throw Error(k + ' takes a #hex color.')
      if (c.type !== 'color') checkRange(k, typeof v === 'number' ? v : NaN, c)
    }
    await h.edit(s => {
      Object.assign(s.look, input.values)
      s.look.shade = 'studio'
    })
    return {lips: Object.fromEntries(Object.keys(input.values).map(k => [k, ctx.s.look[k]]))}
  },

  'makeup.set': async (h, input) => {
    const {ctx} = h
    const current = makeupFor(ctx.s.look)
    const layer: Record<string, unknown> = {...current[input.layer]}
    const left = input.layer === 'Eyes' ? leftEyeColors : []
    for (const [k, v] of Object.entries(input.values)) {
      const own = left.some(key => key === k)
      if (!own && !(k in layer))
        throw Error(
          unknownControl(namedKeys([...new Set([...Object.keys(layer), ...left])]), k, input.layer + ' field'),
        )
      if (own && v === 'none') {
        delete layer[k]
        continue
      }
      layer[k] = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? linearColor(v) : v
    }
    if (input.layer === 'Foundation' && 'PresetIndex' in input.values) {
      layer.Color = shiftFoundation(skinLinear(ctx.s.look), Number(layer.PresetIndex))
      layer.bApplyFoundation ??= true
    }
    const next = checkedMakeup({...current, [input.layer]: layer})
    if (!masksReady(next)) await prepareMakeup(next)
    await h.edit(
      s => {
        s.look.creatorMakeup = next
        s.look.makeupBase = s.look.skin
        s.look.shade = 'studio'
      },
      {panel: true, scene: true},
    )
    return {makeup: (ctx.s.look.creatorMakeup ?? next)[input.layer]}
  },
} satisfies CommandHandlers
