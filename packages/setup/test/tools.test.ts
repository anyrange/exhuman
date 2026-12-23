import {chmod, mkdir, readFile, readdir, stat, symlink, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {describe, expect, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Schedule from 'effect/Schedule'
import decoderPins from '../character-grooms/decoder-pins.json' with {type: 'json'}
import {characterSourceUrl} from '../character-catalog.ts'
import {runProcess} from '../process.ts'
import {conversionEnv, installerEnv, pythonTargets, uvUrl} from '../python-tools.ts'
import * as Decoder from '../services/Decoder.ts'
import * as Python from '../services/Python.ts'
import type {PinnedSource} from '../types.ts'
import {offline, patched, publisher, publisherArchive, temporaryFolder, toolsOn} from './support.ts'

const list = (folder: string) => Effect.promise(async () => (await readdir(folder)).toSorted())
const read = (path: string) => Effect.promise(() => readFile(path, 'utf8'))
const windows = process.platform === 'win32'
const target = pythonTargets[`${process.platform}-${process.arch}`]
const pin = (decoderPins.inputs as Record<string, PinnedSource>)[process.platform]

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

/** Waits for a file another process writes. */
const appears = (path: string) =>
  Effect.tryPromise(async () => {
    const text = await readFile(path, 'utf8')
    if (!text.endsWith('\n')) throw Error('Not written yet.')
    return text.trim()
  }).pipe(Effect.retry(Schedule.spaced('10 millis')), Effect.timeout('10 seconds'))

describe('runProcess', () => {
  const run = (code: string, options: {timeout?: number; maxOutput?: number; input?: string} = {}) =>
    runProcess(process.execPath, ['-e', code], {env: {}, timeout: 10000, ...options})

  it.live('answers what the program printed, and sends its input', () =>
    Effect.gen(function* () {
      const output = yield* run('process.stdin.pipe(process.stdout)', {input: 'private path'})
      expect(output.toString()).toBe('private path')
    }),
  )

  it.live('tells how a program failed', () =>
    Effect.gen(function* () {
      const exit = yield* Effect.flip(run('console.error("why"); process.exitCode = 3'))
      expect(exit).toMatchObject({reason: 'exit', code: 3, stderr: 'why\n'})
      expect(yield* Effect.flip(run('setInterval(() => {}, 1e3)', {timeout: 200}))).toMatchObject({reason: 'timeout'})
      expect(yield* Effect.flip(run('console.log("too long")', {maxOutput: 3}))).toMatchObject({reason: 'output'})
      const missing = runProcess('/no/such/program', [], {env: {}, timeout: 1000})
      expect(yield* Effect.flip(missing)).toMatchObject({reason: 'start', code: undefined})
    }),
  )

  it.live('is over only when an interrupted program is gone', () =>
    Effect.gen(function* () {
      const file = join(yield* temporaryFolder, 'pid')
      const code = `require('fs').writeFileSync(${JSON.stringify(file)}, process.pid + '\\n'); setInterval(() => {}, 1e3)`
      const running = yield* Effect.forkChild(run(code))
      const pid = Number(yield* appears(file))
      expect(isRunning(pid)).toBe(true)
      yield* Fiber.interrupt(running)
      expect(isRunning(pid)).toBe(false)
    }),
  )
})

it('the conversion and installer environments hold nothing of the person’s own', () => {
  const given = Object.keys({...conversionEnv('/work'), ...installerEnv('/work', '/python')})
  const system = [
    'PATH',
    'HOME',
    'TMPDIR',
    'LANG',
    'SystemRoot',
    'USERPROFILE',
    'TEMP',
    'TMP',
    'LOCALAPPDATA',
    'APPDATA',
  ]
  expect(given.filter(name => !system.includes(name) && !/_NUM_THREADS$|_MAXIMUM_THREADS$|^UV_/.test(name))).toEqual([])
  expect(conversionEnv('/work').HOME).toBe('/work')
  expect(installerEnv('/work', '/python')).toMatchObject({HOME: '/work', UV_NO_CONFIG: '1'})
})

/** A program in Python's place: it passes the check and then does what `script` says. */
const fakePython = (folder: string, script: string) =>
  Effect.gen(function* () {
    const path = join(folder, 'python')
    yield* Effect.promise(() => writeFile(path, `#!/bin/sh\n[ "$2" = -c ] && exit 0\n${script}\n`))
    yield* Effect.promise(() => chmod(path, 0o755))
    yield* patched(process.env, {EXH_CHARACTER_PYTHON: path})
  })

describe.skipIf(windows)('Python.run', () => {
  const job = {step: 'Working', script: '/converter/convert.py', args: ['mode'], timeout: 10000}

  it.live('runs isolated in a private folder that is gone afterwards', () =>
    Effect.gen(function* () {
      const home = yield* temporaryFolder
      yield* fakePython(home, `echo "$@"; pwd; env | cut -d= -f1; cat; ls -l input >&2; cat input > 0`)
      const python = yield* Python.Python.pipe(Effect.provide(toolsOn({pack: home, packages: home}, offline)))
      const files = {input: Buffer.from('bytes')}
      const {stdout, files: made} = yield* python.run('Test', {...job, files, input: 'stdin', results: ['0']})
      const [args, folder = '', ...rest] = stdout.toString().split('\n')
      expect(args).toBe('-IB /converter/convert.py mode')
      expect(rest.at(-1)).toBe('stdin')
      expect(rest).not.toContain('EXH_CHARACTER_PYTHON')
      expect(made.map(String)).toEqual(['bytes'])
      expect(yield* Effect.promise(() => stat(folder).catch(() => 'gone'))).toBe('gone')
    }),
  )

  it.live('reports a failure without paths or output', () =>
    Effect.gen(function* () {
      const home = yield* temporaryFolder
      const trace = 'File "/private/place/convert.py", line 77\\nValueError: secret'
      yield* fakePython(home, `printf '${trace}' >&2; exit 3`)
      const python = yield* Python.Python.pipe(Effect.provide(toolsOn({pack: home, packages: home}, offline)))
      const error = yield* Effect.flip(python.run('Standing motion', job))
      expect(error).toMatchObject({_tag: 'PythonFailed', reason: 'exit', code: 3, line: 77})
      expect(error.message).toMatch(/^Standing motion conversion failed on .*Python exit 3, converter line 77/)
      expect(error.message).not.toMatch(/private|place|secret/)
    }),
  )

  it.live('stops the converter and removes its folder when it is cancelled', () =>
    Effect.gen(function* () {
      const home = yield* temporaryFolder
      yield* fakePython(home, `pwd > ${home}/cwd; echo $$ > ${home}/pid; exec sleep 60`)
      const python = yield* Python.Python.pipe(Effect.provide(toolsOn({pack: home, packages: home}, offline)))
      const running = yield* Effect.forkChild(python.run('Test', job))
      const pid = Number(yield* appears(join(home, 'pid')))
      const folder = yield* read(join(home, 'cwd'))
      expect(isRunning(pid)).toBe(true)
      yield* Fiber.interrupt(running)
      expect(isRunning(pid)).toBe(false)
      expect(yield* Effect.promise(() => stat(folder.trim()).catch(() => 'gone'))).toBe('gone')
    }),
  )
})

describe('installing Python', () => {
  it.live('checking installs nothing, and a chosen interpreter that fails is not replaced', () =>
    Effect.gen(function* () {
      const home = yield* temporaryFolder
      yield* patched(process.env, {EXH_CHARACTER_PYTHON: undefined})
      const python = yield* Python.Python.pipe(Effect.provide(toolsOn({pack: home, packages: home}, offline)))
      expect(yield* Effect.flip(python.check)).toMatchObject({_tag: 'PythonMissing'})
      for (const override of ['relative/python', join(home, 'missing')]) {
        yield* patched(process.env, {EXH_CHARACTER_PYTHON: override})
        expect(yield* Effect.flip(python.install(() => {}))).toMatchObject({reason: 'override'})
      }
      expect(yield* list(home)).toEqual([])
    }),
  )

  it.live.runIf(target)('a wrong installer leaves no environment behind', () =>
    Effect.gen(function* () {
      const packages = yield* temporaryFolder
      yield* patched(process.env, {EXH_CHARACTER_PYTHON: undefined})
      if (!target) return
      const astral = publisher(() => new Response(new Uint8Array(target.bytes)))
      const python = yield* Python.Python.pipe(Effect.provide(toolsOn({pack: packages, packages}, astral.client)))
      const steps: string[] = []
      const error = yield* Effect.flip(python.install(step => steps.push(step)))
      expect(error).toMatchObject({_tag: 'DownloadError', reason: 'digest', file: target.archive})
      expect(steps).toEqual(['Downloading the Python installer'])
      expect(astral.requests.map(({url}) => url)).toEqual([uvUrl(target)])
      const [folder = '', ...others] = (yield* list(packages)).filter(name => name !== 'downloads')
      expect(folder).toMatch(/^character-tools-[a-f0-9]{16}$/)
      expect(others).toEqual([])
      expect(yield* list(join(packages, folder))).toEqual([])
      expect(yield* list(join(packages, 'downloads'))).toEqual([])
    }),
  )

  it.each([
    ['darwin-arm64', 'arm64'],
    ['darwin-x64', 'x86_64'],
    ['win32-x64', 'win_amd64'],
    ['linux-x64', 'x86_64'],
  ])('%s gets only pinned binary wheels for CPython 3.12', async (platform, suffix) => {
    const {wheels = '', sha256 = ''} = pythonTargets[platform] ?? {}
    expect(sha256).toMatch(/^[a-f0-9]{64}$/)
    const requirements = await readFile(new URL(`../character-tools/${wheels}.txt`, import.meta.url), 'utf8')
    const names = requirements
      .trim()
      .split(/\r?\n/)
      .map(line => {
        expect(line).toMatch(/^https:\/\/files\.pythonhosted\.org\/packages\/\S+\.whl --hash=sha256:[a-f0-9]{64}$/)
        const wheel = line.split(' ')[0]?.split('/').at(-1) ?? ''
        expect(wheel).toMatch(new RegExp(`-cp312-cp312-.*${suffix}\\.whl$`))
        return wheel.split('-')[0]
      })
    expect(names).toEqual(['numpy', 'scipy', 'pillow', ...(platform === 'win32-x64' ? ['msvc_runtime'] : [])])
  })
})

// A synthetic library stands in for the real one. Nothing here is loaded.
describe.runIf(pin && (process.arch === 'x64' || process.platform === 'darwin'))('Decoder', () => {
  const text = 'synthetic library'
  const {archive, sources} = publisherArchive({other: 'other', library: text})
  const fixture = Effect.gen(function* () {
    const packages = yield* temporaryFolder
    const {name: _, path: __, ...item} = sources[1]!
    yield* patched(pin!, item)
    yield* patched(process.env, {EXH_GROOM_OODLE: undefined})
    const epic = publisher(() => new Response(new Uint8Array(archive)))
    const decoder = yield* Decoder.Decoder.pipe(Effect.provide(toolsOn({pack: packages, packages}, epic.client)))
    return {packages, epic, decoder, folder: join(packages, 'decoder-' + decoderPins.version), sha256: item.sha256}
  })
  const quiet = () => {}

  it.effect('is downloaded only by install, and its bytes are checked before each use', () =>
    Effect.gen(function* () {
      const {epic, decoder, folder, sha256} = yield* fixture
      const missing = yield* Effect.flip(decoder.library)
      expect(missing).toMatchObject({_tag: 'DecoderMissing', reason: 'missing'})
      expect(missing.message).toContain('exh setup')
      expect(epic.requests).toEqual([])

      yield* decoder.install(quiet)
      yield* decoder.install(quiet)
      expect(epic.requests.map(({url}) => url)).toEqual([characterSourceUrl(pin!)])
      expect(yield* list(folder)).toEqual([sha256])
      expect(String(yield* decoder.library)).toBe(text)

      yield* Effect.promise(() => writeFile(join(folder, sha256), Buffer.alloc(text.length)))
      expect(yield* Effect.flip(decoder.library)).toMatchObject({reason: 'missing'})
      yield* decoder.install(quiet)
      expect(epic.requests).toHaveLength(2)
      expect(String(yield* decoder.library)).toBe(text)
    }),
  )

  it.effect('a chosen file must be the pinned library, and nothing is downloaded in its place', () =>
    Effect.gen(function* () {
      const {packages, epic, decoder} = yield* fixture
      const file = join(packages, 'chosen')
      yield* Effect.promise(() => writeFile(file, Buffer.alloc(text.length)))
      for (const path of ['relative', file]) {
        yield* patched(process.env, {EXH_GROOM_OODLE: path})
        const error = yield* Effect.flip(decoder.install(quiet))
        expect(error).toMatchObject({reason: 'override'})
        expect(error.message).toContain('EXH_GROOM_OODLE')
        expect(error.message).not.toContain(packages)
      }
      expect(epic.requests).toEqual([])
      yield* Effect.promise(() => writeFile(file, text))
      expect(String(yield* decoder.library)).toBe(text)
    }),
  )

  it.effect('is not stored through a linked folder', () =>
    Effect.gen(function* () {
      const {packages, epic, decoder, folder} = yield* fixture
      const outside = join(packages, 'outside')
      yield* Effect.promise(async () => {
        await mkdir(outside)
        await symlink(outside, folder, 'junction')
      })
      expect(yield* Effect.flip(decoder.install(quiet))).toMatchObject({_tag: 'StoreError', reason: 'link'})
      expect(yield* list(outside)).toEqual([])
      expect(epic.requests).toEqual([])
    }),
  )
})
