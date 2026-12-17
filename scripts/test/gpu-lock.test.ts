import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync} from 'node:fs'
import {hostname, tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach, beforeEach, test} from 'vite-plus/test'
import {acquireGpuLock, lockPath} from '../lib/gpu-lock.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exh-lock-'))
  process.env.EXH_LOCK_DIR = dir
})
afterEach(() => {
  delete process.env.EXH_LOCK_DIR
  rmSync(dir, {recursive: true, force: true})
})

const quick = {timeoutMs: 60, pollMs: 10, log: () => {}}
const lock = (pid: number) =>
  writeFileSync(lockPath(), JSON.stringify({pid, host: hostname(), cwd: '/', purpose: 'x', since: ''}))
const age = (path: string) => utimesSync(path, new Date(0), new Date(0))

test('a second holder waits until the first releases', async () => {
  const release = await acquireGpuLock('first', quick)
  await assert.rejects(acquireGpuLock('second', quick), /held by pid .*first/)
  release()
  ;(await acquireGpuLock('second', quick))()
  assert.equal(existsSync(lockPath()), false)
})

test('a lock left by a dead process is taken over', async () => {
  lock(spawnSync(process.execPath, ['-e', '']).pid)
  const release = await acquireGpuLock('next', quick)
  assert.match(readFileSync(lockPath(), 'utf8'), /"next"/)
  release()
})

test('an old half-written lock is stale, a new one is not', async () => {
  writeFileSync(lockPath(), '{"pid": 1')
  await assert.rejects(acquireGpuLock('next', quick), /unknown holder/)
  age(lockPath())
  ;(await acquireGpuLock('next', quick))()
})

test('only one process removes a stale lock at a time', async () => {
  lock(spawnSync(process.execPath, ['-e', '']).pid)
  writeFileSync(`${lockPath()}.break`, '1')
  await assert.rejects(acquireGpuLock('next', quick), /Timed out/)
  assert.ok(existsSync(lockPath()), 'the stale lock is left to the process that is breaking it')
  // A breaker that died is cleaned up too.
  age(`${lockPath()}.break`)
  ;(await acquireGpuLock('next', quick))()
})
