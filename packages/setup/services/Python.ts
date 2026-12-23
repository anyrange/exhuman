import {createHash} from 'node:crypto'
import {lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises'
import {release, tmpdir} from 'node:os'
import {basename, isAbsolute, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import {type ProcessFailure, runProcess} from '../process.ts'
import type {PythonResult, PythonRun} from '../python-converter.ts'
import {
  type PythonTarget,
  conversionEnv,
  installerEnv,
  probe,
  pythonTargets,
  pythonVersion,
  systemFolder,
  uvUrl,
  uvVersion,
} from '../python-tools.ts'
import * as Decoder from './Decoder.ts'
import * as Downloads from './Downloads.ts'
import * as PackageStore from './PackageStore.ts'

const overrideHelp =
  'Set EXH_CHARACTER_PYTHON to an absolute Python path with NumPy, SciPy and WebP-enabled Pillow, or clear it to use automatic setup.'

export class PythonMissing extends Schema.TaggedError<PythonMissing>()('PythonMissing', {
  reason: Schema.Literals(['platform', 'macos', 'override', 'missing']),
}) {
  override get message() {
    switch (this.reason) {
      case 'platform':
        return `Automatic Python setup supports Apple silicon, Intel Mac, Windows x64 and Linux x64. ${overrideHelp}`
      case 'macos':
        return `Automatic Python setup requires macOS 14 or newer. ${overrideHelp}`
      case 'override':
        return overrideHelp
      case 'missing':
        return 'Python conversion tools are missing or incomplete. Run `exh setup`.'
    }
  }
}

/** A step of installing the private Python failed. */
export class PythonInstallError extends Schema.TaggedError<PythonInstallError>()('PythonInstallError', {
  step: Schema.String,
  reason: Schema.Literals(['storage', 'runtime', 'connection', 'permission']),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message() {
    switch (this.reason) {
      case 'storage':
        return `${this.step} failed. Free up disk space and try setup again.`
      case 'runtime':
        return `${this.step} failed. Check the Microsoft Visual C++ x64 runtime, then try again.`
      case 'connection':
        return `${this.step} failed. Check your connection and free disk space, then try setup again.`
      case 'permission':
        return 'Cannot write the local Python environment. Check permissions and free disk space.'
    }
  }
}

/** A converter script did not finish. */
export class PythonFailed extends Schema.TaggedError<PythonFailed>()('PythonFailed', {
  /** What it was converting. */
  title: Schema.String,
  /** The platform and architecture, for a report. */
  host: Schema.String,
  reason: Schema.Literals(['timeout', 'exit', 'output', 'start', 'folder']),
  code: Schema.optionalKey(Schema.Number),
  /** The last line of convert.py in the traceback. */
  line: Schema.optionalKey(Schema.Number),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message() {
    const reason = {
      timeout: 'timeout',
      exit: `exit ${this.code}`,
      output: 'output too large',
      start: 'process error',
      folder: 'working folder',
    }[this.reason]
    const line = this.line === undefined ? '' : `, converter line ${this.line}`
    return `${this.title} conversion failed on ${this.host} (Python ${reason}${line}). Verified downloads were kept.`
  }
}

/** The private Python that runs the converter scripts. */
export class Python extends Context.Service<
  Python,
  {
    /** The interpreter, once every package it needs has been imported. It installs nothing. */
    readonly check: Effect.Effect<string, PythonMissing>
    /** The same, installed first when it is missing. Only after the person accepted the terms. */
    readonly install: (
      report: (message: string) => void,
    ) => Effect.Effect<string, PythonMissing | PythonInstallError | Downloads.DownloadError | PackageStore.StoreError>
    /** Runs a script isolated, in a private folder that is gone afterwards. */
    readonly run: (
      title: string,
      job: PythonRun,
    ) => Effect.Effect<PythonResult, PythonMissing | PythonFailed | Decoder.DecoderMissing>
  }
>()('exh/setup/Python') {}

const windows = process.platform === 'win32'
const host = process.platform + ' ' + process.arch
const interpreter = (home: string) => join(home, 'env/.venv', windows ? 'Scripts/python.exe' : 'bin/python')
const removeFolder = (path: string) =>
  Effect.promise(() => rm(path, {recursive: true, force: true, maxRetries: 3}).catch(() => {}))

/** What to install here, and the folder that names it: another version goes into another folder. */
const plan = Effect.gen(function* () {
  const target = pythonTargets[process.platform + '-' + process.arch]
  if (!target) return yield* new PythonMissing({reason: 'platform'})
  if (process.platform === 'darwin' && parseInt(release()) < 23) return yield* new PythonMissing({reason: 'macos'})
  const requirements = fileURLToPath(new URL(`../character-tools/${target.wheels}.txt`, import.meta.url))
  const list = yield* Effect.promise(() => readFile(requirements))
  // The field names and their order are part of the name of an installed environment.
  const {archive, bytes: size, sha256, wheels} = target
  const revision = createHash('sha256')
    .update(JSON.stringify([uvVersion, pythonVersion, {archive, size, sha256, wheels}]))
    .update(list)
    .digest('hex')
    .slice(0, 16)
  return {target, requirements, folder: 'character-tools-' + revision}
})

/**
 * The interpreter of the installed environment. Virtual environments contain absolute paths, so an
 * environment is never moved or changed: a file holds the name of the one that passed its check.
 */
async function installed(packages: string, folder: string): Promise<string | undefined> {
  const dir = join(packages, folder)
  const marker = join(dir, 'current')
  try {
    const file = await lstat(marker)
    if (!file.isFile() || file.size !== 9) return undefined
    const name = await readFile(marker, 'utf8')
    if (!/^py-[A-Za-z0-9]{6}$/.test(name)) return undefined
    const home = join(dir, name)
    if ((await realpath(home)) !== join(await realpath(packages), folder, name)) return undefined
    return interpreter(home)
  } catch {
    return undefined
  }
}

const passes = (python: string | undefined) =>
  python !== undefined && isAbsolute(python)
    ? runProcess(python, ['-IB', '-c', probe], {env: conversionEnv(tmpdir()), timeout: 120000}).pipe(
        Effect.match({onSuccess: () => true, onFailure: () => false}),
      )
    : Effect.succeed(false)

const make = Effect.gen(function* () {
  const downloads = yield* Downloads.Downloads
  const store = yield* PackageStore.PackageStore
  const decoder = yield* Decoder.Decoder
  /** The interpreter that passed its check in this process. */
  let ready: string | undefined

  const check = Effect.gen(function* () {
    const override = process.env.EXH_CHARACTER_PYTHON
    if (ready !== undefined && (!override || override === ready)) return ready
    const python =
      override || (yield* Effect.flatMap(plan, ({folder}) => Effect.promise(() => installed(store.packages, folder))))
    if (python === undefined || !(yield* passes(python)))
      return yield* new PythonMissing({reason: override ? 'override' : 'missing'})
    ready = python
    return python
  }).pipe(Effect.withSpan('Python.check'))

  /** Installs CPython and the wheels into `home` with uv, which itself goes away again. */
  const build = Effect.fnUntraced(function* (
    home: string,
    target: PythonTarget,
    requirements: string,
    report: (message: string) => void,
  ) {
    const root = join(home, 'env')
    const python = interpreter(home)
    const work = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: async () => {
          await mkdir(root, {recursive: true, mode: 0o700})
          return mkdtemp(join(root, '.setup-'))
        },
        catch: cause => new PythonInstallError({step: 'Preparing Python', reason: 'permission', cause}),
      }),
      removeFolder,
    )
    const env = installerEnv(work, join(root, 'python'))
    const failed = (step: string) => (failure: ProcessFailure) =>
      new PythonInstallError({
        step,
        reason: /no space|disk full|not enough space/i.test(failure.stderr)
          ? 'storage'
          : windows && step.startsWith('Checking')
            ? 'runtime'
            : 'connection',
        cause: failure.cause,
      })
    const command = (step: string, program: string, args: readonly string[], timeout = 300000) =>
      runProcess(program, args, {cwd: work, env, timeout}).pipe(Effect.mapError(failed(step)))

    let step = 'Downloading the Python installer'
    report(step)
    yield* downloads.receive(
      {file: target.archive, url: uvUrl(target), bytes: target.bytes, redirects: 'githubusercontent.com', minutes: 3},
      {
        partial: join(yield* store.folder('downloads'), target.archive + '.part'),
        accept: Effect.fnUntraced(function* (archive: Buffer) {
          if (!Downloads.matches(archive, target))
            return yield* new Downloads.DownloadError({file: target.archive, reason: 'digest'})
          yield* Effect.tryPromise({
            try: () => writeFile(join(work, target.archive), archive, {flag: 'wx', mode: 0o600}),
            catch: cause => new PythonInstallError({step, reason: 'permission', cause}),
          })
        }),
      },
    )
    const binary = windows ? 'uv.exe' : target.archive.slice(0, -'.tar.gz'.length) + '/uv'
    yield* command(step, join(systemFolder(), windows ? 'tar.exe' : 'tar'), ['-xf', target.archive, binary])
    const uv = join(work, binary)

    step = 'Installing Python ' + pythonVersion
    report(step)
    yield* command(step, uv, ['python', 'install', '--no-bin', '--no-registry', pythonVersion])
    const fresh = ['--managed-python', '--no-python-downloads', '--python', pythonVersion, '--allow-existing']
    yield* command(step, uv, ['venv', ...fresh, join(root, '.venv')])

    step = 'Installing NumPy, SciPy and Pillow'
    report(step)
    const pinned = ['--no-index', '--require-hashes', '--no-build', '--requirements', requirements]
    yield* command(step, uv, ['pip', 'install', '--python', python, ...pinned], 3600000)

    step = 'Checking the installed Python packages'
    report(step)
    yield* command(step, uv, ['pip', 'check', '--python', python])
    yield* command(step, python, ['-IB', '-c', probe])
  }, Effect.scoped)

  const install = Effect.fn('Python.install')(function* (report: (message: string) => void) {
    return yield* check.pipe(
      Effect.catchIf(
        error => error.reason === 'missing',
        () =>
          Effect.gen(function* () {
            const {target, requirements, folder} = yield* plan
            const base = yield* store.folder(folder)
            const unwritable = (cause: unknown) =>
              new PythonInstallError({step: 'Installing Python', reason: 'permission', cause})
            const home = yield* Effect.acquireUseRelease(
              Effect.tryPromise({try: () => mkdtemp(join(base, 'py-')), catch: unwritable}),
              fresh =>
                Effect.gen(function* () {
                  yield* build(fresh, target, requirements, report)
                  yield* Effect.uninterruptible(
                    Effect.tryPromise({
                      try: async () => {
                        await writeFile(fresh + '.ready', basename(fresh), {flag: 'wx', mode: 0o600})
                        await rename(fresh + '.ready', join(base, 'current'))
                      },
                      catch: unwritable,
                    }),
                  )
                  return fresh
                }),
              (fresh, exit) =>
                Exit.isSuccess(exit)
                  ? Effect.void
                  : Effect.andThen(removeFolder(fresh), removeFolder(fresh + '.ready')),
            )
            ready = interpreter(home)
            return ready
          }),
      ),
    )
  })

  const run = Effect.fn('Python.run')(function* (title: string, job: PythonRun) {
    const python = yield* check
    const inFolder = <A>(work: () => Promise<A>) =>
      Effect.tryPromise({try: work, catch: cause => new PythonFailed({title, host, reason: 'folder', cause})})
    const cwd = yield* Effect.acquireRelease(
      inFolder(() => mkdtemp(join(tmpdir(), 'exhuman-setup-'))),
      removeFolder,
    )
    const files = {
      ...job.files,
      ...(job.decoder ? {[windows ? 'decoder.dll' : 'decoder']: yield* decoder.library} : {}),
    }
    yield* inFolder(async () => {
      for (const [name, bytes] of Object.entries(files))
        await writeFile(join(cwd, name), bytes, {flag: 'wx', mode: 0o600})
    })
    // -I ignores the working folder, PYTHONPATH and the person's own packages; -B writes no cache.
    const stdout = yield* runProcess(python, ['-IB', job.script, ...(job.args ?? [])], {
      cwd,
      env: conversionEnv(cwd),
      timeout: job.timeout,
      maxOutput: job.maxOutput,
      input: job.input,
    }).pipe(
      Effect.mapError(({reason, code, stderr, cause}) => {
        const line = Array.from(stderr.matchAll(/convert\.py", line (\d+)/g)).at(-1)?.[1]
        return new PythonFailed({
          title,
          host,
          reason,
          ...(code === undefined ? {} : {code}),
          ...(line === undefined ? {} : {line: Number(line)}),
          cause,
        })
      }),
    )
    const results = yield* inFolder(() => Promise.all((job.results ?? []).map(name => readFile(join(cwd, name)))))
    return {stdout, files: results}
  }, Effect.scoped)

  return Python.of({check, install, run})
})

export const layer = Layer.effect(Python, make)
