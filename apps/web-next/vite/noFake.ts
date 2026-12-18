// The fake daemon is for `vp dev` and the tests. A build that serves real people must not carry
// it, nor a way to switch to it, so the build fails when any of its modules reaches the bundle.
import {sep} from 'node:path'
import type {Plugin} from 'vite-plus'

interface BundleChunk {
  readonly type: string
  readonly fileName: string
  readonly moduleIds?: ReadonlyArray<string> | undefined
}

const FAKE = `${sep}src${sep}fake${sep}`

/** Each output file that holds a module of src/fake, with the first such module. */
export const fakeModulesIn = (bundle: Record<string, BundleChunk>) =>
  Object.values(bundle).flatMap(chunk => {
    const found = chunk.type === 'chunk' ? chunk.moduleIds?.find(id => id.includes(FAKE)) : undefined
    return found === undefined ? [] : [`${chunk.fileName} (${found})`]
  })

export const noFakeInBuild: Plugin = {
  name: 'exhuman:no-fake-in-build',
  apply: 'build',
  generateBundle(_options, bundle) {
    const found = fakeModulesIn(bundle)
    if (found.length > 0) this.error(`The build contains the fake daemon: ${found.join(', ')}`)
  },
}
