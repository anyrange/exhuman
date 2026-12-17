// The latest-wins scheduler behind viewport frames and slider edits.
import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {LatestWins} from '../src/lib/latest.ts'

function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return {promise, resolve, reject}
}

test('runs at once when idle', async () => {
  const s = new LatestWins<number>()
  assert.deepEqual(await s.run(async () => 1), {status: 'done', value: 1})
  assert.equal(s.busy, false)
})

test('while busy only the newest request waits; replaced ones are superseded', async () => {
  const s = new LatestWins<number>()
  const first = deferred<number>()
  const started: number[] = []
  const a = s.run(() => {
    started.push(1)
    return first.promise
  })
  const b = s.run(async () => {
    started.push(2)
    return 2
  })
  const c = s.run(async () => {
    started.push(3)
    return 3
  })
  const d = s.run(async () => {
    started.push(4)
    return 4
  })
  assert.deepEqual(started, [1], 'nothing else starts while one runs')
  assert.deepEqual(await b, {status: 'superseded'})
  assert.deepEqual(await c, {status: 'superseded'})
  first.resolve(1)
  assert.deepEqual(await a, {status: 'done', value: 1})
  assert.deepEqual(await d, {status: 'done', value: 4})
  assert.deepEqual(started, [1, 4], 'the stale middle requests never ran')
})

test('a failing task rejects its own promise and the queue keeps going', async () => {
  const s = new LatestWins<number>()
  const gate = deferred<number>()
  const failing = s.run(() => gate.promise)
  const next = s.run(async () => 7)
  gate.reject(new Error('boom'))
  await assert.rejects(failing, /boom/)
  assert.deepEqual(await next, {status: 'done', value: 7})
})

test('a task that throws synchronously is a rejection, not a crash', async () => {
  const s = new LatestWins<number>()
  await assert.rejects(
    s.run(() => {
      throw new Error('sync')
    }),
    /sync/,
  )
  assert.deepEqual(await s.run(async () => 1), {status: 'done', value: 1})
})

test('cancelPending drops the waiting request and idle() resolves when drained', async () => {
  const s = new LatestWins<number>()
  const gate = deferred<number>()
  void s.run(() => gate.promise)
  const waiting = s.run(async () => 2)
  s.cancelPending()
  assert.deepEqual(await waiting, {status: 'superseded'})
  let idle = false
  const done = s.idle().then(() => {
    idle = true
  })
  await Promise.resolve()
  assert.equal(idle, false)
  gate.resolve(1)
  await done
  assert.equal(idle, true)
})
