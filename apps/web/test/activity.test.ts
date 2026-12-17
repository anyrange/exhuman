// Folding a slider drag into one activity row.
import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {fold, type ActivityEvent, type ActivityItem} from '../src/features/activity/fold.ts'

const at = '2026-01-01T00:00:00.000Z'
const step = (to: number, extra: Partial<ActivityEvent> = {}): ActivityEvent =>
  ({
    type: 'command',
    session: 's',
    command: 'body.set',
    client: 'web',
    readOnly: false,
    ms: 10,
    at,
    ok: true,
    input: {values: {waist: to}},
    coalesce: 'g1',
    changed: ['targets.4'],
    diff: [{path: 'targets.4', from: to - 1, to}],
    ...extra,
  }) as ActivityEvent
const read: ActivityEvent = {
  type: 'command',
  session: 's',
  command: 'body.params',
  client: 'web',
  readOnly: true,
  ms: 2,
  at,
  ok: true,
  input: {},
}

test('steps of one gesture fold into one row, past interleaved reads', () => {
  let list: ActivityItem[] = []
  let id = 0
  for (const e of [step(61), read, step(62), read, step(63)]) list = fold(list, e, ++id)
  const writes = list.filter(i => i.type === 'command' && !i.readOnly)
  assert.equal(writes.length, 1)
  const row = writes[0]!
  assert.equal(row.steps, 3)
  assert.equal(list[0], row, 'the folded row moves to the top')
  assert.deepEqual(row.type === 'command' && row.diff, [{path: 'targets.4', from: 60, to: 63}])
  assert.equal(row.type === 'command' && row.ms, 30)
})

test('different gestures, clients or failures stay separate', () => {
  let list: ActivityItem[] = []
  list = fold(list, step(61), 1)
  list = fold(list, step(62, {coalesce: 'g2'}), 2)
  list = fold(list, step(63, {coalesce: 'g2', client: 'cli'}), 3)
  list = fold(list, step(64, {coalesce: undefined, client: 'cli'}), 4)
  list = fold(list, step(65, {coalesce: undefined, client: 'cli'}), 5)
  assert.equal(list.length, 5)
})
