// The SHA-256 of everything the engine page is built from. The daemon names a checkout's build by it
// (apps/server/src/daemon/engine-bundle.ts), and the page versions its solved-cloth and hair caches with it.
import {createHash} from 'node:crypto'
import {readdirSync, readFileSync, statSync} from 'node:fs'
import {join, relative} from 'node:path'
import {fileURLToPath} from 'node:url'

const repo = fileURLToPath(new URL('../../', import.meta.url))
export const inputs = [
  'packages/engine/index.html',
  'packages/engine/package.json',
  'packages/engine/shipped',
  'packages/engine/src',
  'packages/engine/vite.engine.js',
  'packages/contracts/src',
  'packages/setup',
  'pnpm-lock.yaml',
]

function* files(path) {
  if (!statSync(path).isDirectory()) return yield path
  for (const name of readdirSync(path).sort()) if (name !== 'node_modules') yield* files(join(path, name))
}

export function sourceHash(root = repo) {
  const hash = createHash('sha256')
  for (const input of inputs)
    for (const file of files(join(root, input))) {
      const bytes = readFileSync(file)
      hash.update(relative(root, file) + '\0' + bytes.length + '\0').update(bytes)
    }
  return hash.digest('hex')
}
