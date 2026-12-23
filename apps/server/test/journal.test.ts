// Journal, snapshot and diff behaviour without a browser.
import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {
  Journal,
  canonical,
  diffPaths,
  diffValues,
  prune,
  readPath,
  sameState,
  stateHash,
  without,
  type State,
} from '../src/journal.ts'

const base = () => ({
  name: 'Petite',
  targets: {height: 160, waist: 64},
  look: {hairColor: '#202020', hair: 'Hair_S_Casual'},
  wardrobe: {items: [{id: 'a', color: '#ffffff'}]},
})

test('canonical JSON ignores key order', () => {
  assert.equal(canonical({b: 1, a: {d: 2, c: 3}}), canonical({a: {c: 3, d: 2}, b: 1}))
  assert.ok(sameState({a: 1, b: [1, 2]}, {b: [1, 2], a: 1}))
  assert.ok(!sameState({a: [1, 2]}, {a: [2, 1]}))
  assert.equal(stateHash({x: 1, y: 2}), stateHash({y: 2, x: 1}))
  assert.equal(stateHash({x: 1}).length, 16)
})

test('comparing states gives the answer of their canonical JSON', () => {
  const values = [
    undefined,
    null,
    true,
    0,
    -0,
    NaN,
    1.5,
    '',
    'a',
    [],
    [undefined],
    [null],
    [NaN],
    [1, [2]],
    {},
    {a: undefined},
    {a: null},
    {a: NaN},
    {a: 1, b: 2},
    {b: 2, a: 1},
    {a: [1, {c: 3}]},
    {a: [1, {c: 4}]},
    {a: {b: {}}},
    {a: {b: []}},
    new Date(0),
    new Date(1),
    {at: new Date(0)},
    {at: new Date(1)},
  ]
  for (const a of values)
    for (const b of values)
      assert.equal(sameState(a, b), canonical(a) === canonical(b), `${canonical(a)} and ${canonical(b)}`)
})

test('diffs report changed paths and small values', () => {
  const a = base()
  const b = structuredClone(a)
  b.targets.waist = 60
  b.look.hairColor = '#7b4731'
  delete (b as any).name
  assert.deepEqual(diffPaths(a, b), ['look.hairColor', 'name', 'targets.waist'])
  const values = diffValues(a, b)
  assert.deepEqual(
    values.find(v => v.path === 'targets.waist'),
    {path: 'targets.waist', from: 64, to: 60},
  )
  assert.deepEqual(
    values.find(v => v.path === 'name'),
    {path: 'name', from: 'Petite', to: null},
  )
  assert.deepEqual(diffPaths(a, structuredClone(a)), [])
  const big = {list: Array.from({length: 100}, (_, i) => i)}
  assert.match(String(diffValues({}, big)[0]!.to), /<array \d+ chars>/)
})

test('a diff of an outfit names the garments', () => {
  const outfit = (...items: object[]) => ({wardrobe: {items}})
  const boots = {name: 'Boots', regions: {whole: {material: {color: '#000000'}}}}
  assert.deepEqual(diffValues(outfit(boots), outfit({name: 'Hoodie'}, boots)), [
    {path: 'wardrobe.items', from: ['Boots'], to: ['Hoodie', 'Boots']},
  ])
  const dyed = {name: 'Boots', regions: {whole: {material: {color: '#ffffff'}}}}
  assert.deepEqual(diffValues(outfit(boots), outfit(dyed)), [
    {path: 'wardrobe.items.0.regions.whole.material.color', from: '#000000', to: '#ffffff'},
  ])
})

test('record, undo and redo walk exact states', () => {
  const journal = new Journal()
  const s0 = base()
  const s1 = structuredClone(s0)
  s1.targets.waist = 60
  const s2 = structuredClone(s1)
  s2.look.hair = 'none'
  assert.equal(journal.record('noop', {}, s0, structuredClone(s0)), null, 'unchanged edits are not journaled')
  const e1 = journal.record('body.set', {values: {waist: 60}}, s0, s1)!
  const e2 = journal.record('hair.set', {style: 'none'}, s1, s2)!
  assert.deepEqual(e1.changed, ['targets.waist'])
  assert.equal(journal.revision, 2)
  const u = journal.takeUndo()!
  assert.equal(u, e2)
  assert.ok(sameState(u.before, s1))
  assert.equal(journal.takeUndo(), e1)
  assert.equal(journal.takeUndo(), null)
  assert.equal(journal.takeRedo(), e1)
  assert.ok(sameState(e1.after, s1))
  // A new edit drops the redo stack.
  const s3 = structuredClone(s1)
  s3.look.hairColor = '#ff0000'
  journal.record('hair.color', {color: '#ff0000'}, s1, s3)
  assert.equal(journal.redo.length, 0)
  // Failed restores put entries back.
  const last = journal.takeUndo()!
  journal.revertUndo(last)
  assert.equal(journal.undo.at(-1), last)
  assert.equal(journal.redo.length, 0)
})

test('snapshots are deep copies with stable hashes', () => {
  const journal = new Journal()
  const state = base()
  const snap = journal.snapshot('look1', state, 'before exploring')
  state.look.hairColor = '#000000'
  assert.equal(snap.state.look && (snap.state.look as any).hairColor, '#202020')
  assert.equal(snap.hash, stateHash(base()))
  assert.equal(snap.note, 'before exploring')
  assert.ok(journal.snapshots.has('look1'))
})

test('journal survives a JSON round trip (parked sessions)', () => {
  const journal = new Journal()
  const s0 = base()
  const s1 = structuredClone(s0)
  s1.targets.height = 170
  journal.record('body.set', {}, s0, s1)
  journal.snapshot('a', s1)
  const copy = Journal.fromJSON(JSON.parse(JSON.stringify(journal)))
  assert.equal(copy.revision, journal.revision)
  assert.equal(copy.undo.length, 1)
  assert.ok(sameState(copy.undo[0]!.before, s0))
  assert.equal(copy.snapshots.get('a')!.hash, stateHash(s1))
  assert.equal(Journal.fromJSON(null).revision, 0)
})

test('history is bounded', () => {
  const journal = new Journal(3)
  for (let i = 0; i < 10; i++) journal.record('x', {}, {i}, {i: i + 1})
  assert.equal(journal.undo.length, 3)
  assert.equal(journal.revision, 10)
  assert.equal(journal.history(2).undo.length, 2)
})

test('readPath and prune', () => {
  const s = base()
  assert.equal(readPath(s, 'look.hairColor'), '#202020')
  assert.equal(readPath(s, 'wardrobe.items.0.id'), 'a')
  assert.equal(readPath(s, 'nope.deeper'), undefined)
  assert.equal(readPath(s, ''), s)
  assert.deepEqual(prune({a: {b: {c: 1}}}, 1), {a: '<object 1 keys>'})
  assert.equal(
    (
      prune(
        Array.from({length: 60}, () => 0),
        2,
      ) as unknown[]
    ).length,
    51,
  )
})

test('coalesced steps (one slider drag) merge into one undo step', () => {
  const journal = new Journal()
  const s0 = {targets: {waist: 60}},
    s1 = {targets: {waist: 61}},
    s2 = {targets: {waist: 62}},
    s3 = {targets: {waist: 63}}
  const a = journal.record('body.set', {values: {waist: 61}}, s0, s1, {client: 'web', coalesce: 'drag-1'})!
  assert.equal(a.client, 'web')
  const b = journal.record('body.set', {values: {waist: 62}}, s1, s2, {client: 'web', coalesce: 'drag-1'})!
  assert.equal(b.merged, true)
  assert.deepEqual(b.before, s1, 'the returned step describes only this edit')
  assert.equal(journal.undo.length, 1)
  assert.deepEqual(journal.undo[0]!.before, s0)
  assert.deepEqual(journal.undo[0]!.after, s2)
  // Another gesture starts a new step; so does anything without the key.
  journal.record('body.set', {values: {waist: 63}}, s2, s3, {coalesce: 'drag-2'})
  assert.equal(journal.undo.length, 2)
  assert.equal(journal.history().undo[0]!.client, null)
  assert.equal(journal.history().undo[1]!.client, 'web')
})

test('a coalesced drag that returns to its start leaves no undo step', () => {
  const journal = new Journal()
  const s0 = {v: 1},
    s1 = {v: 2}
  journal.record('x', {}, s0, s1, {coalesce: 'g'})
  journal.record('x', {}, s1, s0, {coalesce: 'g'})
  assert.equal(journal.undo.length, 0)
})

test('coalescing never merges across an undo or a foreign step', () => {
  const journal = new Journal()
  const s0 = {v: 0},
    s1 = {v: 1},
    s2 = {v: 2}
  journal.record('x', {}, s0, s1, {coalesce: 'g'})
  journal.takeUndo()
  journal.record('x', {}, s0, s2, {coalesce: 'g'})
  assert.equal(journal.undo.length, 1)
  assert.deepEqual(journal.undo[0]!.before, s0)
  // A step whose `before` is not the previous `after` (state changed in between) is new.
  const s3 = {v: 3},
    s4 = {v: 4}
  journal.record('x', {}, s3, s4, {coalesce: 'g'})
  assert.equal(journal.undo.length, 2)
})

test('an agent takes back its own step and keeps what another changed since', () => {
  const journal = new Journal()
  const states: State[] = [{face: {nose: 0}, body: {waist: 60, targets: [1, 2]}}]
  const step = (client: string, change: (state: any) => void, reverts?: number) => {
    const before = states.at(-1)!
    const after = structuredClone(before)
    change(after)
    states.push(after)
    return journal.record(reverts === undefined ? 'edit' : 'undo', {}, before, after, {client, reverts})!
  }
  const nose = step('agent.face', s => (s.face.nose = 5))
  const waist = step('agent.body', s => (s.body.targets[1] = 7))
  assert.equal(journal.ownStep('undo', 'agent.face'), nose)
  assert.equal(journal.ownStep('undo', 'agent.body'), waist)
  assert.equal(journal.ownStep('undo', 'agent.hair'), null)
  const back = without(states.at(-1)!, nose)
  assert.deepEqual(back, {face: {nose: 0}, body: {waist: 60, targets: [1, 7]}})

  // The step that takes it back can be taken back in turn, and leaves nothing more to undo.
  const undone = step('agent.face', s => (s.face.nose = 0), nose.revision)
  assert.equal(journal.ownStep('undo', 'agent.face'), null)
  assert.equal(journal.ownStep('redo', 'agent.face'), undone)
  assert.deepEqual(without(states.at(-1)!, undone), {face: {nose: 5}, body: {waist: 60, targets: [1, 7]}})
})

test('a step is not taken back when a later one changed the same value', () => {
  const journal = new Journal()
  const a: State = {body: {waist: 60, hip: 90}}
  const b: State = {body: {waist: 64, hip: 90}}
  const c: State = {body: {waist: 66, hip: 90}}
  const first = journal.record('body.set', {}, a, b, {client: 'agent.one'})!
  const later = journal.record('body.set', {}, b, c, {client: 'agent.two'})!
  assert.equal(without(c, first), null)
  assert.equal(journal.laterStepOn(first), later)
})

test('a revision gives the state it had, also after undo, and null once it is gone', () => {
  const journal = new Journal()
  const states = [0, 1, 2, 3].map(waist => ({targets: {waist}}))
  for (const i of [1, 2, 3]) journal.record('body.set', {}, states[i - 1]!, states[i]!)
  assert.deepEqual(
    [0, 1, 2, 3].map(revision => journal.stateAt(revision, states[3]!)),
    states,
  )
  journal.takeUndo()
  // Revision 4 is the character with step 3 taken back; step 3 can still be brought back.
  assert.equal(journal.stateAt(4, states[2]!), states[2])
  assert.equal(journal.stateAt(3, states[2]!), states[3])
  assert.equal(journal.stateAt(9, states[2]!), null)
  journal.record('body.set', {}, states[2]!, {targets: {waist: 9}})
  assert.equal(journal.stateAt(3, {targets: {waist: 9}}), null)
})
