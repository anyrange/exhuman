// The strongest check of the converters: every group again from the publisher files that a real setup left in
// its cache, compared with the installed files byte for byte. It reads the installation and writes to a
// temporary folder. It takes about a minute, so it runs on request: EXH_TEST_CONVERTERS=1.
import {readFileSync, readdirSync} from 'node:fs'
import {copyFile, constants, mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {expect, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import {assetRoots} from '../asset-roots.ts'
import {characterPackages, managedFolder} from '../character-catalog.ts'
import {readMountedFile, readPackFile} from '../package-store.ts'
import * as Installer from '../services/Installer.ts'
import {installerOn, offline, temporaryFolder} from './support.ts'

const installed = assetRoots()
const cache = join(installed.packages, managedFolder, 'sources')

/** The tools of the installation, named the way a person would name their own. */
function useInstalledTools() {
  const folder = (prefix: string) => {
    const name = readdirSync(installed.packages).find(entry => entry.startsWith(prefix))
    if (!name) throw Error('No installed ' + prefix)
    return join(installed.packages, name)
  }
  const python = folder('character-tools-')
  const environment = readFileSync(join(python, 'current'), 'utf8')
  const decoder = folder('decoder-')
  process.env.EXH_CHARACTER_PYTHON = join(python, environment, 'env/.venv/bin/python')
  process.env.EXH_GROOM_OODLE = join(decoder, readdirSync(decoder)[0] ?? '')
}

it.live.runIf(process.env.EXH_TEST_CONVERTERS === '1')(
  'every group converts to the installed bytes',
  () =>
    Effect.gen(function* () {
      useInstalledTools()
      const home = yield* temporaryFolder
      const roots = {pack: join(home, 'pack'), packages: join(home, 'packages')}
      const sources = join(roots.packages, managedFolder, 'sources')
      yield* Effect.promise(async () => {
        await mkdir(roots.pack)
        await mkdir(sources, {recursive: true, mode: 0o700})
        for (const {sha256} of Object.values(characterPackages).flatMap(item => item.sources))
          await copyFile(join(cache, sha256), join(sources, sha256), constants.COPYFILE_FICLONE)
      })
      yield* Effect.flatMap(Installer.Installer, installer => installer.install(() => {})).pipe(
        Effect.provide(installerOn(roots, offline)),
      )
      for (const {id, outputs} of Object.values(characterPackages))
        for (const key of outputs) {
          const made = yield* Effect.promise(() => readPackFile(key, join(roots.packages, managedFolder, id)))
          const original = yield* Effect.promise(() => readMountedFile(key, installed))
          expect(made.equals(original), key).toBe(true)
        }
    }),
  600_000,
)
