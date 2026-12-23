import {randomUUID} from 'node:crypto'
import {join, dirname, basename} from 'node:path'
import {readFile, writeFile, rename, mkdir, mkdtemp, rm, lstat, realpath} from 'node:fs/promises'
import {type CharacterPackage, characterPackages, generatedKeys, managedFolder} from './character-catalog.ts'
import {privateDirectory, fetchSources, SetupError} from './character-download.ts'
import {managed} from './package-catalog.ts'
import {readPackFile, readMountedFile, readMountedModel} from './package-store.ts'
import type {Availability, Cancellable, ConvertJob, Progress} from './types.ts'

type InstallJob = Omit<ConvertJob, 'progress'> & {progress: (message: string) => void}
type Convert = (job: InstallJob) => Promise<void>

interface InstallOptions {
  /** A prepared pack, read before the installed packages and never written. */
  pack: string
  /** Where the installed packages live. */
  root: string
  progress: (event: Progress) => void
  signal: AbortSignal
  receivePack?: Parameters<typeof fetchSources>[2]['receivePack']
  prepareTools?: (options: {signal: AbortSignal; progress: (event: {message: string}) => void}) => Promise<void>
}

const bodyKey = 'Runtime/epic/form-v1.bin'
export async function inspectCharacter(pack: string | undefined, root: string, signal?: AbortSignal) {
  const present: string[] = []
  // Bound peak memory. No scripts, interpreters or network on a status check.
  for (const key of generatedKeys.keys()) {
    signal?.throwIfAborted()
    try {
      await readMountedFile(key, pack, root)
      present.push(key)
    } catch {}
  }
  const installed: string[] = []
  for (const id of Object.keys(managed)) {
    signal?.throwIfAborted()
    try {
      await readMountedModel(id, pack, root)
      installed.push(id)
    } catch {}
  }
  return {present, installed}
}

async function prepare(id: string, pack: string, root: string, signal: AbortSignal): Promise<Convert> {
  let check: ((options: Cancellable) => Promise<Availability>) | undefined, convert: Convert
  if (id === 'body') {
    const {convertBody} = await import('./character-body/index.ts')
    convert = job => convertBody({...job, source: job.sources['body_model.dna']!, output: job.outputs[bodyKey]!})
  } else if (id === 'head') {
    const mod = await import('./character-head/index.ts')
    check = mod.checkHead
    convert = job => mod.convertHead({...job, output: job.outputs['Runtime/head/model-v1.bin']!})
  } else if (id === 'maps') {
    const mod = await import('./character-maps/index.ts')
    let body: Buffer
    try {
      body = await readMountedFile(bodyKey, pack, root)
    } catch {
      throw new SetupError('Set up the body model before installing skin shading.')
    }
    check = mod.checkMaps
    convert = job => mod.convertMaps({...job, body})
  } else if (id === 'motion') {
    const mod = await import('./character-motion/index.ts')
    check = mod.checkMotion
    convert = mod.convertMotion
  } else if (id === 'handles') {
    const mod = await import('./character-dna/index.ts')
    check = mod.checkHandles
    convert = mod.convertHandles
  } else if (id === 'grooms') {
    const mod = await import('./character-grooms/convert.ts')
    let body: Buffer
    try {
      body = await readMountedFile(bodyKey, pack, root)
    } catch {
      throw new SetupError('Set up the body model before installing studio hairstyles.')
    }
    check = mod.checkGroom
    convert = async ({sources, outputs, progress}) => {
      for (const [key, path] of Object.entries(outputs)) {
        const cut = basename(key, '.bin')
        progress('Fitting ' + cut)
        const asset = await readFile(sources[cut + '.uasset']!)
        const bytes = await mod.convertGroom({cut, asset, body, signal})
        await writeFile(path, bytes, {flag: 'wx', mode: 0o600, signal})
      }
    }
  } else if (id === 'rig') {
    const mod = await import('./character-rig/index.ts')
    check = mod.checkRig
    convert = mod.convertRig
  } else if (id === 'surfaces') {
    const mod = await import('./character-surfaces/index.ts')
    check = mod.checkSurfaces
    convert = mod.convertSurfaces
  } else if (id === 'dna') {
    const mod = await import('./character-dna/index.ts')
    check = mod.checkDna
    convert = mod.convertDna
  } else if (id === 'materials') {
    const mod = await import('./character-materials/index.ts')
    check = mod.checkMaterials
    convert = mod.convertMaterials
  } else throw new SetupError('Unsupported package. Update Companion.')
  if (check) {
    const result = await check({signal})
    if (!result.available) throw new SetupError(result.reason || 'Install the required conversion tools first.')
  }
  return convert
}

async function existing(item: CharacterPackage, pack: string, root: string, signal: AbortSignal) {
  for (const key of item.outputs) {
    signal.throwIfAborted()
    try {
      await readMountedFile(key, pack, root)
    } catch {
      return false
    }
  }
  return true
}

// Build into a private directory. Only an entire verified group becomes
// visible. Never modify an imported directory or replace its files.
export async function installCharacter(
  id: string,
  {pack, root, progress, signal, receivePack, prepareTools}: InstallOptions,
) {
  const item = characterPackages[id]!
  if (!Object.hasOwn(characterPackages, id)) throw new SetupError('Unknown character package.')
  progress({bytes: 0, message: 'Checking local files…'})
  if (await existing(item, pack, root, signal)) return
  // A reviewed editor setup covers the complete character queue. Check its
  // dependencies before fetching any inputs. An offline converter supplies
  // its own tools and never starts a separate network installation.
  if (id !== 'maps') await prepareTools?.({signal, progress: ({message}) => progress({bytes: 0, message})})
  const convert = await prepare(id, pack, root, signal)
  await mkdir(root, {recursive: true, mode: 0o700})
  const base = await privateDirectory(root, managedFolder)
  const cache = await privateDirectory(base, 'sources')
  const sources = await fetchSources(cache, item.sources, {progress, signal, receivePack})
  const temp = await mkdtemp(join(base, '.prepare-'))
  const message = (text: string) => progress({bytes: item.bytes, message: String(text).slice(0, 120)})
  try {
    const outputs: Record<string, string> = {}
    for (const key of item.outputs) {
      const path = join(temp, key)
      await mkdir(dirname(path), {recursive: true, mode: 0o700})
      outputs[key] = path
    }
    signal.throwIfAborted()
    message('Converting on this computer…')
    let phase = 'starting conversion'
    try {
      await convert({
        sources,
        outputs,
        signal,
        progress: text => {
          phase = text
          message(text)
        },
      })
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof SetupError) throw error
      const code = ['EPERM', 'EACCES', 'ENOSPC', 'ENAMETOOLONG', 'EBUSY', 'EROFS', 'ENOENT', 'EEXIST'].includes(
        (error as NodeJS.ErrnoException).code!,
      )
        ? ' (' + (error as NodeJS.ErrnoException).code + ')'
        : ''
      throw new SetupError(
        'Conversion failed for ' + item.title + ' during “' + phase + '”' + code + '. Verified sources were kept.',
      )
    }
    message('Checking generated files…')
    for (const key of item.outputs) {
      try {
        await readPackFile(key, temp)
      } catch {
        throw new SetupError('Incompatible output for ' + key + '. Your existing files were preserved.')
      }
    }
    const target = join(base, id),
      previous = target + '.previous-' + randomUUID()
    const current = await lstat(target).catch(e => {
      if (e.code !== 'ENOENT') throw e
    })
    signal.throwIfAborted()
    if (current) {
      if (!current.isDirectory() || (await realpath(target)) !== target)
        throw new SetupError('Unexpected character package destination.')
      await rename(target, previous)
    }
    try {
      await rename(temp, target)
    } catch (error) {
      if (current) await rename(previous, target)
      throw error
    }
  } finally {
    await rm(temp, {recursive: true, force: true})
  }
}
