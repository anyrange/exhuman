// `exh setup`: prepare the private character files on this computer by reusing
// upstream's verified download and conversion pipeline (packages/setup). No browser,
// no Companion pairing. Progress goes to stderr; results are returned as data.
import {mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {applyAssetEnvironment, engineRoot, paths} from './paths.ts'

export interface SetupGroup {
  id: string
  title: string
  use: string
  publisher: string
  license: string
  downloadBytes: number
  ready: boolean
  missing: number
}

export interface SetupStatus {
  ready: boolean
  root: string
  groups: SetupGroup[]
  optional: {id: string; title: string; publisher: string; license: string; installed: boolean}[]
  tools: {python: string | null; decoder: string; reason?: string}
}

export const TERMS_NOTICE = [
  'exhuman setup downloads publisher files to this computer and converts them locally.',
  '',
  'Character editor files (body, head, rig, DNA, materials, motion, studio hairstyles)',
  '  Publisher: Epic Games · License: Unreal Engine EULA (UE 5.9 dependency archives)',
  '  Source: https://cdn.unrealengine.com/dependencies and raw.githubusercontent.com/UnrealEngine',
  '  Terms: https://www.unrealengine.com/eula/unrealengine (copy in public/licenses/Unreal-Engine.txt)',
  'Texture and hairstyle decoder: Oodle 2.9.10 from the same Epic dependency archives (same terms).',
  'Conversion tools: uv + Python 3.12 with NumPy, SciPy and Pillow from GitHub/PyPI (their own licenses).',
  '',
  'Files stay private under the exhuman state root. Never commit, publish or bundle them,',
  'or renders/exports derived from them, unless the Epic terms permit it.',
  'By passing --accept-terms (or answering "yes") you agree to these terms on your own behalf.',
].join('\n')

type Progress = (message: string) => void

async function services() {
  applyAssetEnvironment()
  const catalog = await import('../../../packages/setup/character-catalog.mjs')
  const store = await import('../../../packages/setup/package-store.mjs')
  const install = await import('../../../packages/setup/character-install.mjs')
  const tools = await import('../../../packages/setup/character-tools/setup.mjs')
  const pkg = await import('../../../packages/setup/package-catalog.mjs')
  return {catalog, store, install, tools, pkg}
}

async function ensureRoots() {
  const p = paths()
  await mkdir(p.packages, {recursive: true, mode: 0o700})
  await mkdir(p.epic, {recursive: true, mode: 0o700})
  return p
}

export async function checkSetup(): Promise<SetupStatus> {
  const p = await ensureRoots()
  const {catalog, install, tools, pkg} = await services()
  const state = (await install.inspectCharacter(p.epic, p.packages, undefined)) as {
    present: string[]
    installed: string[]
  }
  const present = new Set(state.present)
  const groups: SetupGroup[] = Object.values(catalog.characterPackages as Record<string, any>).map(item => {
    const missing = (item.outputs as string[]).filter(key => !present.has(key)).length
    return {
      id: item.id,
      title: item.title,
      use: item.use,
      publisher: item.publisher,
      license: item.license,
      downloadBytes: item.bytes,
      ready: missing === 0,
      missing,
    }
  })
  const optional = Object.entries(pkg.managed as Record<string, any>).map(([id, item]) => ({
    id,
    title: item.title,
    publisher: item.publisher,
    license: item.license,
    installed: state.installed.includes(id),
  }))
  let toolState: SetupStatus['tools'] = {python: null, decoder: 'missing'}
  try {
    const result = (await tools.checkCharacterTools({withDecoder: true})) as {python: string; decoder: string}
    toolState = {python: result.python, decoder: result.decoder}
  } catch (error) {
    toolState = {python: null, decoder: 'missing', reason: (error as Error).message}
  }
  const ready = catalog.missingCharacter(state.present).length === 0
  return {ready, root: p.home, groups, optional, tools: toolState}
}

export interface SetupOptions {
  optional?: boolean
  progress?: Progress
  signal?: AbortSignal
}

// Runs every missing character group in catalog order (body first). Verified
// downloads are cached by SHA-256, so an interrupted run resumes where it stopped.
export async function runSetup({
  optional = false,
  progress = () => {},
  signal = new AbortController().signal,
}: SetupOptions = {}) {
  const p = await ensureRoots()
  const {catalog, install, tools} = await services()
  const started = Date.now()
  let toolsReady = false
  const prepareTools = async (options: any) => {
    if (toolsReady) return
    await tools.setupCharacterTools({...options, withDecoder: true})
    toolsReady = true
  }
  const results: {id: string; seconds: number}[] = []
  for (const item of Object.values(catalog.characterPackages as Record<string, any>)) {
    const t0 = Date.now()
    let last = ''
    progress(`[${item.id}] ${item.title}`)
    await install.installCharacter(item.id, {
      pack: p.epic,
      root: p.packages,
      signal,
      prepareTools,
      receivePack: undefined,
      progress: ({bytes, message}: {bytes: number; message?: string}) => {
        const text = message ?? `${(bytes / 1e6).toFixed(1)} / ${(item.bytes / 1e6).toFixed(1)} MB`
        if (text !== last) progress(`[${item.id}] ${text}`)
        last = text
      },
    })
    results.push({id: item.id, seconds: (Date.now() - t0) / 1000})
  }
  if (optional) await installOptional(progress, signal)
  return {seconds: (Date.now() - started) / 1000, groups: results, status: await checkSetup()}
}

async function installOptional(progress: Progress, signal: AbortSignal) {
  // MediaPipe landmark models (reference photos), BodyParts3D skull atlas, lip relief.
  const service = await import('../../../packages/setup/package-service.mjs')
  for (const id of ['face', 'pose', 'anatomy', 'lips']) {
    progress(`[optional:${id}] installing`)
    try {
      await (service as any).installManaged(id, {
        signal,
        progress: (bytes: number) => progress(`[optional:${id}] ${bytes} bytes`),
      })
    } catch (error) {
      progress(`[optional:${id}] skipped: ${(error as Error).message}`)
    }
  }
}

export async function termsText(): Promise<string> {
  const license = await readFile(join(engineRoot, 'public/licenses/Unreal-Engine.txt'), 'utf8').catch(() => '')
  return (
    TERMS_NOTICE +
    (license ? `\n\nFirst lines of the Unreal Engine EULA:\n${license.split('\n').slice(0, 8).join('\n')}` : '')
  )
}
