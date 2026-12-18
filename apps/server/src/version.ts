// Changesets updates the distribution manifest for both checkout and npm installs.
import manifest from '../../../packages/npm/package.json' with {type: 'json'}

export const VERSION = manifest.version
