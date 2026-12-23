import {poseChoices} from '../app/models.ts'
import {fabrics} from '../clothing/wardrobe.ts'
import {nightLooks} from '../content/night.ts'
import {digitPresets} from '../extremities/controls.ts'
import {cuts} from '../hair-studio/curves.ts'
import {expressionPresets, lashes} from '../head/catalog.ts'
import {eyePresets} from '../portrait/creator-eyes.ts'
import {finishes, skinLibrary, tones} from '../skin/parameters.ts'
import {moods} from '../studio/rig-light.ts'
import {crops, views} from '../studio/view.ts'
import {eyeSwatch} from './catalog.ts'
import {presets} from './clothing.ts'
import {clipEntries} from '../motion/library.ts'
import {character, fieldsOf} from './controls.ts'
import {garmentNotes} from './garment-notes.ts'
import {garmentPicture, lookPicture} from './pictures.ts'
import type {CommandHandlers} from './handler.ts'

type CatalogEntry = {id: string | number; name?: string | undefined; [key: string]: unknown}

export const stateHandlers = {
  'state.set': async (h, input) => {
    const parts = input.path.split('.')
    const last = parts.pop()
    if (!last || ['__proto__', 'constructor', 'prototype'].some(p => p === last || parts.includes(p)))
      throw Error('Invalid path.')
    await h.edit(
      s => {
        let node = fieldsOf(s)
        for (const key of parts) {
          if (node[key] == null || typeof node[key] !== 'object') node[key] = {}
          node = fieldsOf(node[key])
        }
        if (input.remove) delete node[last]
        else node[last] = input.value
      },
      {measure: input.measure, panel: true},
    )
    let value: unknown = h.ctx.s
    for (const key of [...parts, last]) value = value == null ? undefined : fieldsOf(value)[key]
    return {path: input.path, value: value ?? null}
  },

  'catalog.list': async (h, input) => {
    const grooms = await h.installedGrooms()
    const all: Record<string, readonly CatalogEntry[]> = {
      presets: [
        {id: 'asian', name: 'Petite (starter body + outfit)'},
        {id: 'neutral', name: 'Neutral MetaHuman body'},
      ],
      hairstyles: [
        ...grooms.map(g => ({id: g.cut, name: g.name, color: g.color, source: 'Epic studio groom'})),
        ...Object.entries(cuts).map(([id, name]) => ({id, name, color: null, source: 'procedural'})),
      ],
      garments: presets.map(p => ({
        id: p.id,
        name: p.name,
        type: p.type,
        slot: p.slot ?? null,
        accessory: !!p.accessory,
        ...(garmentNotes[p.id] ? {about: garmentNotes[p.id]} : {}),
        picture: garmentPicture(p),
      })),
      looks: nightLooks.map(l => ({
        id: l.name.toLowerCase(),
        name: l.name,
        garments: l.ids,
        picture: lookPicture(l),
      })),
      poses: poseChoices(character(h).body.poses).map(([id, name]) => ({id, name})),
      clips: clipEntries(h.ctx.s).map(({id, seconds, source, loop, about}) => ({
        id,
        seconds,
        source,
        loop,
        ...(about ? {about} : {}),
      })),
      expressions: Object.entries(expressionPresets).map(([id, e]) => ({id, name: e.label ?? id, values: e.values})),
      // Only the eyes catalog reads the colour chart (half a megabyte, once per page).
      eyes:
        input.kind === 'eyes'
          ? await Promise.all(
              eyePresets.map(async (e, i) => {
                const swatch = await eyeSwatch(e)
                return {id: i + 1, label: e.label ?? `Preset ${i + 1}`, ...swatch}
              }),
            )
          : eyePresets.map((e, i) => ({id: i + 1, label: e.label ?? `Preset ${i + 1}`})),
      skins: Object.entries(skinLibrary).map(([id, name]) => ({id, name})),
      tones: tones.map((hex, i) => ({id: i, color: hex})),
      finishes: Object.keys(finishes).map(id => ({id})),
      lights: Object.entries(moods).map(([id, mood]) => ({
        id,
        name: mood.name ?? id,
        gradient: mood.bg ?? null,
      })),
      views: Object.entries(views).map(([id, name]) => ({id, name})),
      crops: Object.entries(crops).map(([id, name]) => ({id, name})),
      lashes: lashes.map(l => ({id: l.id, name: l.label ?? l.id})).concat([{id: 'none', name: 'None'}]),
      handPresets: Object.entries(digitPresets)
        .filter(([, p]) => p.area === 'Hands')
        .map(([id]) => ({id})),
      footPresets: Object.entries(digitPresets)
        .filter(([, p]) => p.area === 'Feet')
        .map(([id]) => ({id})),
      fabrics: Object.keys(fabrics).map(id => ({id})),
      exports: [
        {id: 'glb', name: 'Rigged model (GLB, posed bind)'},
        {id: 'game', name: 'Game model (GLB with LODs, humanoid bones)'},
        {id: 'obj', name: 'Surface model (OBJ)'},
        {id: 'animation', name: 'Animated model (GLB, every joint of the rig)'},
        {id: 'csv', name: 'Measurements (CSV)'},
        {id: 'maps', name: 'Material maps (ZIP)'},
        {id: 'faceMaps', name: 'Face maps (ZIP)'},
        {id: 'assembly', name: 'Local assembly (ZIP)'},
        {id: 'project', name: 'Editable project (.exhuman)'},
      ],
    }
    if (input.kind) return {[input.kind]: all[input.kind]}
    return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.map(x => x.id)]))
  },
} satisfies CommandHandlers
