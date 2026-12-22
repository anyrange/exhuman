// Builds the engine page, index.html, which the exh daemon serves to its headless Chrome.
// vite.config.js wraps this file for the vp tools; the daemon loads it as is, on plain Vite.
import {sourceHash} from './source-hash.mjs'

/** `virtual:dynamic-version`: what the page's caches of solved cloth, hair and motion are versioned by. */
function versionPlugin() {
  const id = 'virtual:dynamic-version'
  return {
    name: 'dynamic-version',
    resolveId: source => (source === id ? '\0' + id : undefined),
    load(source) {
      if (source !== '\0' + id) return
      const version = JSON.stringify(sourceHash())
      // exhuman ships without the native cloth solver, so its routes have no solver to version.
      const cloth = {'/api/clothing/nedo/garment': 'unavailable', '/api/clothing/bake': 'unavailable'}
      return `export default ${version}
export const bodyVersion = ${version}
export const lockVersion = ${version}
export const clothVersions = ${JSON.stringify(cloth)}`
    },
  }
}

export const engineConfig = () => ({
  base: './',
  plugins: () => [versionPlugin()],
  worker: {format: 'es', plugins: () => [versionPlugin()]},
  build: {
    // The daemon serves public/ itself, from where it is.
    copyPublicDir: false,
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {input: 'index.html'},
  },
})

/** The plain Vite config the daemon loads. */
export default () => {
  const config = engineConfig()
  return {...config, plugins: config.plugins()}
}
