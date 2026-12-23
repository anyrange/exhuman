import assert from 'node:assert/strict'
import {decodeCommandInput, findCommand} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import {test} from 'vite-plus/test'
import {commandNamed} from '../src/manifest.ts'
import {hitCall, recipes, search, searchText} from '../src/search.ts'

/** What people ask for, and a part of the call that has to be among the first three hits. */
const QUERIES: ReadonlyArray<readonly [query: string, call: string]> = [
  ['leather jacket', 'motoJacket'],
  ['wider hips', 'body.set hip='],
  ['bangs', 'fringe'],
  ['nail polish', '--polish'],
  ['skinny jeans', 'trousers'],
  ['hoodie', 'clothing.add hoodie'],
  ['red hoodie', 'clothing.add hoodie'],
  ['long hair', 'hair.'],
  ['ponytail', 'hair.set tail'],
  ['curly hair', 'hair.'],
  ['blonde', 'hair.color'],
  ['beard', 'beard.set'],
  ['mustache', 'beard.set'],
  ['stubble', 'stubble.set'],
  ['taller', 'height='],
  ['shorter person', 'height='],
  ['slim waist', 'waist='],
  ['broad shoulders', 'across-shoulder='],
  ['muscular', 'muscularity='],
  ['longer legs', 'inseam='],
  ['bigger breasts', 'body.detail breasts'],
  ['small nose', 'face.set nose'],
  ['bigger eyes', 'eyeSize='],
  ['blue eyes', 'eyes.'],
  ['full lips', 'face.set'],
  ['lipstick', 'makeup.set'],
  ['eyeliner', 'makeup.set'],
  ['freckles', 'skin.set'],
  ['dark skin', 'skin.set'],
  ['smile', 'face.expression'],
  ['close eyes', 'face.expression'],
  ['crouch', 'pose.set squat'],
  ['t-pose', 'pose.set t'],
  ['walking', 'pose.set stride'],
  ['fist', 'hands.set'],
  ['turn head', 'pose.joint head'],
  ['sneakers', 'clothing.add'],
  ['boots', 'clothing.add boots'],
  ['hat', 'clothing.add beanie'],
  ['glasses', 'clothing.add glasses'],
  ['necklace', 'clothing.add'],
  ['skirt', 'clothing.add'],
  ['remove jacket', 'clothing.remove'],
  ['white background', 'scene.backdrop'],
  ['brighter light', 'scene.light'],
  ['close up of the face', 'render'],
  ['export glb', 'export glb'],
  ['unreal engine', 'export game'],
  ['undo', 'undo'],
  ['save project', 'session.save'],
  ['compare with a picture', 'render.compare'],
  ['compare the face with a portrait', 'face.compare'],
]

test('plain words find the call', () => {
  const missed = QUERIES.flatMap(([query, call]) => {
    const calls = search(query)
      .slice(0, 3)
      .map(hit => hitCall(hit))
    return calls.some(line => line.includes(call)) ? [] : [`${query}: wanted ${call}, got ${calls.join(' | ')}`]
  })
  assert.deepEqual(missed, [])
})

const accepts = (command: string, input: unknown) =>
  Exit.isSuccess(Effect.runSyncExit(decodeCommandInput(findCommand(command)!, input)))

test('every hit is a call its command takes, and there are at most ten', () => {
  const hits = [
    ...QUERIES.flatMap(([query]) => search(query)),
    ...recipes().filter(({command}) => commandNamed(command)),
  ]
  for (const {command, input} of hits) {
    // A hit on the command alone leaves its own arguments to the reader.
    const def = commandNamed(command)!
    const complete = def.fields.every(field => field.optional || field.key in input)
    if (complete) assert.ok(accepts(command, input), `${command} ${JSON.stringify(input)}`)
  }
  for (const [query] of QUERIES) {
    const lines = searchText(query).split('\n')
    assert.ok(lines.length <= 10, query)
    for (const line of lines) assert.ok(line.length < 240 && line.startsWith('exh '), line)
  }
})

test('nothing found says what to try', () => {
  assert.match(searchText('zxqwv'), /exh guide --list/)
  assert.match(searchText('zxqwv', 'mcp'), /exh_guide/)
})
