// Only a release-pinned decoder can run. Neither a project nor the browser
// supplies the executable path, source URL or digest.
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync} from 'node:fs'
import {lstat, mkdir, readFile, writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {isAbsolute, join} from 'node:path'
import {fetchSources, privateDirectory, SetupError} from '../character-download.ts'
import {companionPaths} from '../companion-install.ts'
import {assetsDir} from '../exh-home.ts'
import {conversionEnv, verifiedPython} from '../character-tools/python.ts'
import {pythonFailure} from '../character-tools/results.ts'
import pins from './decoder-pins.json' with {type: 'json'}
import type {Availability, Cancellable, PinnedSource} from '../types.ts'

const win = process.platform === 'win32'
const folder = 'decoder-' + pins.version
const name = 'Oodle ' + pins.version
const mac = process.platform === 'darwin'
const record =
  process.arch === 'x64' || (mac && process.arch === 'arm64')
    ? (pins.inputs as Record<string, PinnedSource>)[process.platform]
    : null
const missing = 'Set EXH_GROOM_OODLE to the licensed ' + name + ' library or clear the override and retry Download.'
const pending = 'Choose Download in the editor to install and verify ' + name + ' after reviewing the publisher terms.'
const unsupported = 'The local texture and hairstyle decoder is unavailable for this platform.'

async function verifiedBytes(file: string, signal?: AbortSignal) {
  if (!file || !isAbsolute(file)) return
  const info = await lstat(file).catch(() => null)
  if (!info?.isFile() || info.size !== record!.bytes) return
  const bytes = await readFile(file, {signal})
  if (createHash('sha256').update(bytes).digest('hex') === record!.sha256) return bytes
}

async function localDecoder(signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (!record) throw new SetupError(unsupported)
  const override = process.env.EXH_GROOM_OODLE
  if (override) return verifiedBytes(override, signal)
  const dir = join(companionPaths().root, folder)
  const current = await lstat(dir).catch(() => null)
  const installed = current?.isDirectory() && (await verifiedBytes(join(dir, record.sha256), signal))
  if (installed || !mac) return installed
  // Keep previously configured machines working offline.
  return verifiedBytes(join(homedir(), 'Library', 'Caches', 'Forma', 'UE5.9', 'data', 'liboo2core.dylib'), signal)
}

export async function checkDecoder({signal}: Cancellable = {}): Promise<Availability> {
  try {
    if (await localDecoder(signal)) return {available: true}
  } catch {
    signal?.throwIfAborted()
  }
  if (!record) return {available: false, reason: unsupported}
  return {available: false, reason: process.env.EXH_GROOM_OODLE ? missing : pending}
}

// Only run from approved setup. Reuse the character downloader's bounded
// transfer, archive checks, per-file digest and atomic private cache.
export async function installDecoder({
  signal = new AbortController().signal,
  progress = () => {},
}: Cancellable & {progress?: (event: {message: string}) => void} = {}): Promise<Availability> {
  const status = await checkDecoder({signal})
  if (status.available) return status
  if (!record || process.env.EXH_GROOM_OODLE) throw new SetupError(status.reason)
  const {root} = companionPaths()
  try {
    signal.throwIfAborted()
    await mkdir(root, {recursive: true, mode: 0o700})
    const dir = await privateDirectory(root, folder)
    await fetchSources(dir, [{...record, name}], {
      signal,
      progress: ({message}) => {
        if (message) progress({message})
      },
    })
    if (!(await verifiedBytes(join(dir, record.sha256), signal))) throw new SetupError(missing)
    return {available: true}
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof SetupError) throw error
    throw new SetupError(
      'Could not download or verify ' + name + '. Retry Download or set EXH_GROOM_OODLE to the licensed library.',
    )
  }
}

export async function stageDecoder(dir: string) {
  const bytes = await localDecoder()
  if (!bytes) throw new SetupError(missing)
  // Load only a private copy of the bytes just checked, even if the
  // original installation is replaced while conversion is in progress.
  await writeFile(join(dir, win ? 'decoder.dll' : 'decoder'), bytes, {mode: 0o600, flag: 'wx'})
}

export function runCharacterPython(
  script: string,
  args: string[],
  {cwd, signal, input}: Cancellable & {cwd: string; input?: string},
): Promise<Buffer> {
  signal?.throwIfAborted()
  const configured = verifiedPython() || process.env.EXH_CHARACTER_PYTHON
  if (configured && !isAbsolute(configured)) throw Error('EXH_CHARACTER_PYTHON requires an absolute path.')
  const venv = join(assetsDir(), 'models', 'momentum', 'venv', win ? 'Scripts/python.exe' : 'bin/python')
  const python = configured || (existsSync(venv) ? venv : win ? 'python.exe' : 'python3')
  const env: NodeJS.ProcessEnv = {PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, LANG: 'en_US.UTF-8'}
  if (win) Object.assign(env, {SystemRoot: process.env.SystemRoot, USERPROFILE: cwd, TEMP: cwd, TMP: cwd})
  return new Promise((resolve, reject) => {
    const job = execFile(
      python,
      ['-IB', script, ...args],
      {
        cwd,
        env: conversionEnv(env),
        windowsHide: true,
        maxBuffer: 96 * 1024 * 1024,
        encoding: 'buffer',
        timeout: 300000,
      },
      (err, stdout, stderr) => {
        if (signal?.aborted) return reject(signal.reason)
        if (!err) return resolve(stdout)
        if (err.code === 'ENOENT' || stderr?.includes('ModuleNotFoundError'))
          return reject(
            Error(
              'Set EXH_CHARACTER_PYTHON to Python 3.12 or 3.13 with NumPy 2.5.5 and SciPy 1.18.1. Textures also require Pillow 13.0.0 with WebP.',
            ),
          )
        const group = script.includes('character-surfaces')
          ? 'Materials and makeup'
          : script.includes('character-dna')
            ? args[0] === 'handles'
              ? 'Sculpt handles'
              : 'DNA and posing'
            : 'Studio hairstyles'
        reject(pythonFailure(group, {...err, stderr}))
      },
    )
    // Wait for the child to exit before the caller removes its staging files.
    const abort = () => job.kill()
    signal?.addEventListener('abort', abort, {once: true})
    job.on('close', () => signal?.removeEventListener('abort', abort))
    job.stdin?.on('error', () => {}) // Child may exit before reading input.
    job.stdin?.end(input)
  })
}
