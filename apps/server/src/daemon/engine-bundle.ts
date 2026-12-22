// The built engine page. The npm package ships it as packages/engine/dist. A checkout builds it when
// the engine's sources change, into a folder named after their hash, so a running daemon keeps the
// files it started with and daemons that start together do not disturb each other.
import {existsSync} from 'node:fs'
import {mkdir, readdir, rename, rm, stat} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {ExhError} from '../errors.ts'
import {engineRoot} from '../paths.ts'

const CACHE = join(engineRoot, 'node_modules', '.cache', 'engine-page')
const CONFIG = join(engineRoot, 'vite.engine.js')
/** A build that no daemon has started from for this long is removed. */
const KEEP_MS = 24 * 60 * 60 * 1000

/** The folder with the built page, built first when it has to be. */
export async function engineBundle(log: (line: string) => void): Promise<string> {
  if (!existsSync(CONFIG)) return join(engineRoot, 'dist')
  const {sourceHash} = (await import(pathToFileURL(join(engineRoot, 'source-hash.mjs')).href)) as {
    sourceHash: () => string
  }
  const dir = join(CACHE, sourceHash().slice(0, 32))
  if (!existsSync(join(dir, 'index.html'))) {
    const started = Date.now()
    await build(dir)
    log(`engine page built in ${Date.now() - started} ms`)
    await removeOldBuilds(dir).catch((error: Error) => log(`engine page cleanup: ${error.message}`))
  }
  return dir
}

async function build(dir: string): Promise<void> {
  const vite = await import('vite').catch(() => {
    throw new ExhError(
      'setup_required',
      'The engine page is not built and Vite is not installed.',
      'Run `vp install` in the exhuman checkout.',
    )
  })
  const staging = `${dir}.${process.pid}`
  const nodeEnv = process.env.NODE_ENV
  // Vite keeps a NODE_ENV that is already set, and a test run's "test" would make a development build.
  process.env.NODE_ENV = 'production'
  try {
    await mkdir(CACHE, {recursive: true})
    await vite.build({
      configFile: CONFIG,
      root: engineRoot,
      logLevel: 'error',
      build: {outDir: staging, emptyOutDir: true},
    })
    await rename(staging, dir).catch((error: unknown) => {
      // Another daemon finished the same build first.
      if (!existsSync(join(dir, 'index.html'))) throw error
    })
  } finally {
    if (nodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnv
    await rm(staging, {recursive: true, force: true})
  }
}

async function removeOldBuilds(current: string): Promise<void> {
  for (const name of await readdir(CACHE)) {
    const dir = join(CACHE, name)
    if (dir !== current && Date.now() - (await stat(dir)).mtimeMs > KEEP_MS)
      await rm(dir, {recursive: true, force: true})
  }
}
