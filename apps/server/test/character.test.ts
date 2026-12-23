// The declared character, against a small made-up character behind the real commands' answers.
import * as Effect from 'effect/Effect'
import type {Services} from '../src/commands/handler.ts'
import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vite-plus/test'
import {declare, describeCharacter} from '../src/script/character/declare.ts'
import {characterSource} from '../src/script/character/source.ts'

let home = ''
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), 'exh-character-'))
})
afterAll(() => rmSync(home, {recursive: true, force: true}))
const hashOf = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')

interface Item {
  id: string
  preset: string
  visible: boolean
  detail: Record<string, {fabric: string; fit: Record<string, number>; material: {color: string}}>
}

const garment = (id: string): Item => ({
  id: `${id}-1`,
  preset: id,
  visible: true,
  detail: {
    whole: {fabric: 'jersey', fit: {ease: 0}, material: {color: '#ffffff'}},
    sleeves: {fabric: 'jersey', fit: {ease: 0}, material: {color: '#ffffff'}},
  },
})

interface Photo {
  from: Array<{picture: string; sha256: string}>
  strength: number
}
const photoOf = ({picture, also = [], strength = 100}: any, old: Photo | undefined): Photo | undefined => {
  const read = (path: string) => ({picture: join(home, path), sha256: hashOf(join(home, path))})
  if (picture === 'none') return undefined
  return {from: picture ? [picture, ...also].map(read) : old!.from, strength}
}

const makeCharacter = () => {
  const now = {
    name: 'Synthetic',
    preset: 'asian',
    pins: {} as Record<string, number>,
    lips: {lipTint: 15, lipColor: '#aa5555'} as Record<string, unknown>,
    photo: undefined as undefined | Photo,
    likeness: undefined as undefined | Photo,
    nose: 0,
    scene: {exposure: 0} as Record<string, number>,
    mood: 'studio',
    backdrop: null as string | null,
    items: [garment('plainTee')],
  }
  const edits: Array<string> = []
  const worn = (id: string) => now.items.find(item => item.id === id)!
  const row = (key: string, min: number, max: number) => ({
    key,
    label: key,
    min,
    max,
    value: now.pins[key] ?? 70,
    pinned: key in now.pins,
    readOnly: false,
  })
  const answers: Record<string, (input: any) => unknown> = {
    'state.get': ({path}) => ({value: now[path as 'name']}),
    'state.set': ({path, value}) => (now[path as 'name'] = value),
    'session.reset': ({preset}) => (now.preset = preset),
    'body.params': () => ({
      controls: [row('waist', 60, 100), row('high-hip', 70, 140), row('height', 135, 220)],
      detail: {breasts: {controls: []}, glutes: {controls: []}},
    }),
    'body.set': ({values}) => {
      Object.assign(now.pins, values)
      return {missed: ['waist is 66, not 64']}
    },
    'body.pin': ({keys}) => keys.forEach((key: string) => delete now.pins[key]),
    'look.params': () => ({
      skin: {
        tone: '#c68e6e',
        tones: ['#c68e6e'],
        finishes: ['Natural'],
        library: 'procedural',
        libraries: {procedural: 'Procedural'},
        groups: [],
        ...(now.photo ? {photo: now.photo} : {}),
      },
      lips: {
        controls: [
          {key: 'lipTint', label: 'Tint', type: 'range', min: 0, max: 100, default: 15, value: now.lips.lipTint},
          {key: 'lipColor', label: 'Color', type: 'color', default: '#aa5555', value: now.lips.lipColor},
        ],
      },
    }),
    'skin.photo': input => {
      now.photo = photoOf(input, now.photo)
    },
    'face.params': () => ({
      shape: [{key: 'noseWidth', label: 'Nose width', min: -100, max: 100, value: now.nose}],
      anatomy: {},
      smoothing: {},
      ...(now.likeness ? {likeness: now.likeness} : {}),
    }),
    'face.set': ({values}) => {
      now.nose = values.noseWidth
    },
    'face.likeness': input => {
      now.likeness = photoOf(input, now.likeness)
    },
    'lips.set': ({values}) => Object.assign(now.lips, values),
    'scene.params': () => ({
      mood: now.mood,
      backdrop: now.backdrop,
      floor: null,
      controls: [{key: 'exposure', label: 'Exposure', min: -2, max: 2, default: 0, value: now.scene.exposure}],
    }),
    'scene.light': ({mood, values}) => {
      now.mood = mood ?? now.mood
      Object.assign(now.scene, values)
    },
    'scene.backdrop': ({color}) => (now.backdrop = color === 'none' ? null : color),
    'catalog.list': () => ({
      garments: ['plainTee', 'trousers', 'linenShirt'].map(id => ({id, name: id})),
      fabrics: [{id: 'jersey'}, {id: 'denim'}],
      lights: [{id: 'studio'}, {id: 'daylight'}],
    }),
    'clothing.params': ({garment: id}) => ({
      id,
      name: id,
      type: id,
      regions: Object.fromEntries(
        ['whole', 'sleeves'].map(region => [
          region,
          {fabric: 'jersey', color: '#ffffff', fit: {ease: {value: 0, min: -50, max: 50}}, material: {}},
        ]),
      ),
    }),
    'clothing.list': () => ({shown: true, items: structuredClone(now.items)}),
    'clothing.add': ({garment: id, color}) => {
      const item = garment(id)
      for (const region of Object.values(item.detail)) if (color) region.material.color = color
      now.items.unshift(item)
    },
    'clothing.remove': ({garment: id}) => (now.items = now.items.filter(item => item.id !== id)),
    'clothing.dye': ({garment: id, region, color}) => {
      const {detail} = worn(id)
      for (const part of region === 'whole' ? Object.values(detail) : [detail[region]!]) part.material.color = color
    },
    'clothing.fit': ({garment: id, region, fabric, values}) => {
      const part = worn(id).detail[region]!
      if (fabric) part.fabric = fabric
      Object.assign(part.fit, values)
    },
    'clothing.visible': ({garment: id, visible}) => (worn(id).visible = visible),
  }
  const reads = new Set([
    'face.params',
    'state.get',
    'body.params',
    'look.params',
    'scene.params',
    'catalog.list',
    'clothing.params',
    'clothing.list',
  ])
  const call = (command: string, input: unknown) =>
    Effect.sync(() => {
      if (!reads.has(command)) edits.push(command)
      return answers[command]!(input)
    })
  return {now, edits, call, cwd: home}
}

let hero: ReturnType<typeof makeCharacter>
beforeEach(() => {
  hero = makeCharacter()
})
/** The made-up character needs none of the daemon's services. */
const run = <A, E>(effect: Effect.Effect<A, E, Services>) => Effect.runPromise(effect as Effect.Effect<A, E>)
const apply = (wanted: Record<string, unknown>) => run(declare(hero, wanted))
const mistakes = (wanted: Record<string, unknown>) =>
  run(Effect.flip(declare(hero, wanted))).then(error => error.message)
const get = () => run(describeCharacter(hero, ['preset', 'name', 'body', 'lips', 'outfit', 'scene']))

const LOOK = {
  name: 'Mira',
  body: {waist: 64, highHip: 90},
  lips: {lipTint: 40},
  outfit: [{garment: 'linenShirt', color: '#224466', fit: {ease: 10}, regions: {sleeves: '#ffffff'}}, 'trousers'],
  scene: {light: 'daylight', backdrop: '#202020', exposure: 0.2},
}

describe('skin.photo', () => {
  const skin = (photo: unknown) => apply({skin: {photo}})
  it('reads a picture once, and again when the file changed', async () => {
    writeFileSync(join(home, 'face.png'), 'one')
    expect((await skin('face.png')).changes).toHaveLength(1)
    expect((await skin('face.png')).changes).toEqual([])
    expect(await run(describeCharacter(hero, ['skin']))).toMatchObject({
      character: {skin: {photo: join(home, 'face.png')}},
    })
    writeFileSync(join(home, 'face.png'), 'two')
    expect((await skin('face.png')).changes).toHaveLength(1)
    rmSync(join(home, 'face.png'))
    expect((await skin('face.png')).changes).toEqual([])
    expect(hero.edits).toEqual(['skin.photo', 'skin.photo'])
  })
  it('changes only the strength when the pictures are the same, and takes the skin off', async () => {
    for (const name of ['a.png', 'b.png']) writeFileSync(join(home, name), name)
    await skin({pictures: ['a.png', 'b.png']})
    expect((await skin({pictures: ['a.png', 'b.png'], strength: 60})).changes).toEqual([
      expect.stringContaining('strength'),
    ])
    expect(hero.now.photo).toMatchObject({strength: 60, from: [{}, {}]})
    await skin('none')
    expect(hero.now.photo).toBeUndefined()
    expect((await skin('none')).changes).toEqual([])
  })
  it('says what it takes', async () => {
    expect(await mistakes({skin: {photo: {pictures: [], strength: 300}}})).toContain('skin.photo')
  })
})

describe('face.photo', () => {
  it('sculpts after the sliders, once, and comes back from character.get', async () => {
    writeFileSync(join(home, 'face.png'), 'one')
    const wanted = {face: {photo: 'face.png', noseWidth: -12}}
    expect((await apply(wanted)).changes).toHaveLength(2)
    expect(hero.edits).toEqual(['face.set', 'face.likeness'])
    expect((await apply(wanted)).changes).toEqual([])
    expect(await run(describeCharacter(hero, ['face']))).toMatchObject({
      character: {face: {noseWidth: -12, photo: join(home, 'face.png')}},
    })
    await apply({face: {photo: {pictures: ['face.png'], strength: 70}}})
    expect(hero.now.likeness).toMatchObject({strength: 70})
    await apply({face: null})
    expect(hero.now).toMatchObject({likeness: undefined, nose: 0})
  })
  it('says what it takes', async () => {
    expect(await mistakes({face: {photo: 7}})).toContain('face.photo')
  })
})

describe('character', () => {
  it('does what differs, says so, and has nothing left to do the second time', async () => {
    const first = await apply(LOOK)
    expect(first.changes).toEqual([
      'name: Synthetic → Mira',
      'body.waist: 70 → 64',
      'body.highHip: 70 → 90',
      'lips.lipTint: 15 → 40',
      'outfit: - plainTee',
      'outfit: + trousers',
      'outfit: + linenShirt',
      'outfit.linenShirt.fit.ease: 0 → 10',
      'outfit.linenShirt.sleeves.color: #224466 → #ffffff',
      'scene.light: studio → daylight',
      'scene.exposure: 0 → 0.2',
      'scene.backdrop: none → #202020',
    ])
    expect(first.notes).toEqual(['body: waist is 66, not 64 (pins that pull against each other)'])
    hero.edits.length = 0
    expect(await apply(LOOK)).toEqual({changes: []})
    expect(hero.edits).toEqual([])
  })

  it('runs only what one edited value needs', async () => {
    await apply(LOOK)
    hero.edits.length = 0
    expect(await apply({...LOOK, lips: {lipTint: 41}})).toEqual({changes: ['lips.lipTint: 40 → 41']})
    expect(hero.edits).toEqual(['lips.set'])
  })

  it('leaves out what is not mentioned, and puts null back to its default', async () => {
    await apply(LOOK)
    await apply({body: {waist: null}, scene: {backdrop: null}})
    expect(hero.now).toMatchObject({pins: {'high-hip': 90}, backdrop: null, mood: 'daylight', items: [{}, {}]})
  })

  it('names every mistake at once, each with its path, before it changes anything', async () => {
    const message = await mistakes({
      hiar: {},
      body: {waist: 300, wasit: 60},
      lips: {lipColor: 'red'},
      outfit: ['linenShirt', {garment: 'linen', fit: {ease: 1}}, {garment: 'trousers', regions: {sleves: '#ffffff'}}],
      scene: {light: 'dayligth'},
    })
    expect(message).toMatch(/^7 mistakes: /)
    for (const part of [
      'hiar: does not exist; did you mean hair',
      'body.waist: 300 is outside 60 to 100',
      'body.wasit: does not exist; there is breasts, glutes, pin, waist, highHip, height',
      'lips.lipColor: got "red", expected a color like "#3b2417"',
      'outfit[1].garment: got "linen"',
      'outfit[2].regions.sleves: does not exist; there is whole, sleeves',
      'scene.light: got "dayligth"',
    ])
      expect(message).toContain(part)
    expect(hero.edits).toEqual([])
  })

  it('starts over when the preset is another one', async () => {
    expect(await apply({preset: 'neutral'})).toEqual({changes: ['preset: asian → neutral']})
    expect(await apply({preset: 'neutral'})).toEqual({changes: []})
  })

  it('prints itself in the form it takes', async () => {
    await apply(LOOK)
    const {character} = await get()
    expect(character).toEqual({
      preset: 'asian',
      ...LOOK,
      outfit: [
        {garment: 'linenShirt', color: '#224466', fit: {ease: 10}, regions: {sleeves: {color: '#ffffff'}}},
        'trousers',
      ],
    })
    expect(await apply(character)).toEqual({changes: []})
  })
})

it('writes a script a person can edit', () => {
  expect(characterSource({name: "It's", outfit: ['a', {garment: 'b', 'x-y': 1}]})).toBe(
    `character({name: 'It\\'s', outfit: ['a', {garment: 'b', 'x-y': 1}]})\n`,
  )
  expect(characterSource({body: {waist: 64}, pose: 'x'.repeat(90)})).toMatch(
    /^character\({\n  body: {waist: 64},\n  pose: /,
  )
})
