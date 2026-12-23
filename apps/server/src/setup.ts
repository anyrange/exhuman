// `exh setup`: the private character files on this computer. packages/setup does the work; this is what
// the command, `exh status`, `exh doctor` and the daemon ask of it, and the terms a person accepts first.
import {mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import * as Effect from 'effect/Effect'
import * as Installer from '../../../packages/setup/services/Installer.ts'
import {engineRoot, paths} from './paths.ts'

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
  tools: Installer.InstallStatus['tools']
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

/** Runs `use` with the installer of the asset folders that the environment names now. */
const withInstaller = <A, E>(use: (installer: Installer.Installer['Service']) => Effect.Effect<A, E>) =>
  Effect.suspend(() =>
    Effect.flatMap(Installer.Installer, use).pipe(Effect.provide(Installer.layerLive(paths().roots))),
  )

const ensureRoots = Effect.promise(async () => {
  for (const folder of Object.values(paths().roots)) await mkdir(folder, {recursive: true, mode: 0o700})
})

/** Which character files are installed, and whether the conversion tools work. It installs nothing. */
export const setupStatus: Effect.Effect<SetupStatus> = ensureRoots.pipe(
  Effect.andThen(withInstaller(installer => installer.status)),
  Effect.map(({ready, groups, optional, tools}) => ({
    ready,
    root: paths().home,
    groups: groups.map(({item, missing}) => ({
      id: item.id,
      title: item.title,
      use: item.use,
      publisher: item.publisher,
      license: item.license,
      downloadBytes: item.bytes,
      ready: missing === 0,
      missing,
    })),
    optional: optional.map(({id, item, installed}) => ({
      id,
      title: item.title,
      publisher: item.publisher,
      license: item.license,
      installed,
    })),
    tools,
  })),
)

/** `setupStatus` for the callers outside the daemon. */
export const checkSetup = () => Effect.runPromise(setupStatus)

export interface SetupOptions {
  optional?: boolean
  /** Gets each line that tells the person what is happening. */
  progress?: (line: string) => void
  /** Stops the run. What it was building is removed; finished groups and downloaded bytes stay. */
  signal?: AbortSignal
}

/**
 * Installs every character group that is missing. Only the CLI calls this, after the person at the
 * terminal accepted the terms.
 */
export function runSetup({optional = false, progress = () => {}, signal}: SetupOptions = {}) {
  const started = Date.now()
  const run = ensureRoots.pipe(
    Effect.andThen(
      withInstaller(installer =>
        Effect.gen(function* () {
          const groups = yield* installer.install(progress)
          if (optional) yield* installer.installOptional(progress)
          return groups
        }),
      ),
    ),
    Effect.flatMap(groups =>
      Effect.map(setupStatus, status => ({seconds: (Date.now() - started) / 1000, groups, status})),
    ),
  )
  return Effect.runPromise(run, {signal})
}

export async function termsText(): Promise<string> {
  const license = await readFile(join(engineRoot, 'public/licenses/Unreal-Engine.txt'), 'utf8').catch(() => '')
  return (
    TERMS_NOTICE +
    (license ? `\n\nFirst lines of the Unreal Engine EULA:\n${license.split('\n').slice(0, 8).join('\n')}` : '')
  )
}
