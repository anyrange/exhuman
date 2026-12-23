// Conversion tools live in Companion's private store. Only the local installer
// and a reviewed package install may download them. A check stays offline.
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises'
import {release} from 'node:os'
import {basename, isAbsolute, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {companionPaths} from '../companion-install.ts'
import {privateDirectory, SetupError} from '../character-download.ts'
import {checkDecoder, installDecoder} from '../character-grooms/decoder.ts'
import {checkSurfaces} from '../character-surfaces/index.ts'
import {
  type PythonTarget,
  version,
  pythonVersion,
  pythonTargets,
  managedPython,
  installManagedPython,
} from '../managed-python.ts'
import {conversionEnv, useCharacterPython} from './python.ts'
import type {Cancellable} from '../types.ts'

interface ToolOptions extends Cancellable {
  /** Download what is missing. Only after the person accepted the terms. */
  install: boolean
  withDecoder?: boolean
  progress?: (event: {message: string}) => void
}

const run = promisify(execFile)
const probe = [
  'import sys,numpy,scipy,PIL',
  'from PIL import Image,features',
  'from scipy.ndimage import map_coordinates',
  'from scipy.spatial.transform import Rotation',
  'from scipy.cluster.vq import kmeans2',
  'from scipy.interpolate import RBFInterpolator',
  'sys.version_info>=(3,10) and features.check("webp") or sys.exit(1)',
].join('; ')
const overrideHelp =
  'Set EXH_CHARACTER_PYTHON to an absolute Python path with NumPy, SciPy and WebP-enabled Pillow, or clear it to use automatic setup.'

async function verify(python: string | undefined, signal?: AbortSignal): Promise<boolean> {
  signal?.throwIfAborted()
  if (!python || !isAbsolute(python)) return false
  try {
    await run(python, ['-IB', '-c', probe], {signal, env: conversionEnv(), timeout: 120000, windowsHide: true})
    return true
  } catch {
    signal?.throwIfAborted()
    return false
  }
}

async function plan() {
  const target = (pythonTargets as Record<string, PythonTarget>)[process.platform + '-' + process.arch]
  if (!target)
    throw new SetupError(
      'Automatic Python setup supports Apple silicon, Intel Mac, Windows x64 and Linux x64. ' + overrideHelp,
    )
  if (process.platform === 'darwin' && parseInt(release()) < 23)
    throw new SetupError('Automatic Python setup requires macOS 14 or newer. ' + overrideHelp)
  const requirements = fileURLToPath(new URL(target.wheels + '.txt', import.meta.url))
  const revision = createHash('sha256')
    .update(JSON.stringify([version, pythonVersion, target]))
    .update(await readFile(requirements))
    .digest('hex')
    .slice(0, 16)
  return {requirements, folder: 'character-tools-' + revision}
}

// Virtual environments contain absolute paths. Publish only the name of a
// verified environment, never move the environment or overwrite a working one.
async function current(root: string, folder: string) {
  const dir = join(root, folder)
  const marker = join(dir, 'current')
  try {
    const file = await lstat(marker)
    if (!file.isFile() || file.size !== 9) return
    const name = await readFile(marker, 'utf8')
    if (!/^py-[A-Za-z0-9]{6}$/.test(name)) return
    const home = join(dir, name)
    if ((await realpath(home)) !== join(await realpath(root), folder, name)) return
    return managedPython(home)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function pythonFor({
  install,
  progress,
  signal,
}: ToolOptions & Required<Pick<ToolOptions, 'progress'>>): Promise<string> {
  const override = process.env.EXH_CHARACTER_PYTHON
  if (override) {
    if (await verify(override, signal)) return override
    throw new SetupError(overrideHelp)
  }
  const {requirements, folder} = await plan()
  const {root} = companionPaths()
  const python = await current(root, folder)
  if (await verify(python, signal)) return python!
  if (!install) throw new SetupError('Python conversion tools are missing or incomplete. Run `exh setup`.')
  await mkdir(root, {recursive: true, mode: 0o700})
  const base = await privateDirectory(root, folder)
  const home = await mkdtemp(join(base, 'py-'))
  const marker = home + '.ready'
  try {
    await installManagedPython(home, {
      signal,
      progress,
      wheels: () => ({requirements, message: 'Installing NumPy, SciPy and Pillow'}),
      check: ({python, run}) => run(python, ['-IB', '-c', probe]),
    })
    signal?.throwIfAborted()
    await writeFile(marker, basename(home), {flag: 'wx', mode: 0o600})
    await rename(marker, join(base, 'current'))
    return managedPython(home)
  } catch (error) {
    await rm(home, {recursive: true, force: true, maxRetries: 3})
    await rm(marker, {force: true})
    signal?.throwIfAborted()
    throw new SetupError(
      (error as NodeJS.ErrnoException).code
        ? 'Cannot write the local Python environment. Check permissions and free disk space.'
        : (error as Error).message,
    )
  }
}

async function prepare({install, withDecoder = false, signal, progress = () => {}}: ToolOptions) {
  signal?.throwIfAborted()
  progress({message: 'Checking character conversion tools'})
  const python = await pythonFor({install, signal, progress})
  useCharacterPython(python)
  if (!withDecoder) return {python, decoder: 'deferred'}
  const decoder = install
    ? await installDecoder({signal, progress: ({message}) => progress({message})})
    : await checkDecoder({signal})
  if (!decoder.available) throw new SetupError(decoder.reason)
  progress({message: 'Testing the local texture decoder'})
  const check = await checkSurfaces({signal})
  if (!check.available) throw new SetupError(check.reason)
  return {python, decoder: 'ready'}
}

export function setupCharacterTools(options: Omit<ToolOptions, 'install'> = {}) {
  return prepare({...options, install: true})
}

export function checkCharacterTools(options: Omit<ToolOptions, 'install'> = {}) {
  return prepare({...options, install: false})
}
