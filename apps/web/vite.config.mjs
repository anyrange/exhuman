// Builds the exhuman web UI to apps/web/dist, which the daemon serves at its
// own origin (apps/server/src/daemon/ui.ts). `vp run build`, or `exh ui`
// builds it on first use. The output is never committed.
import {defineConfig} from 'vite-plus'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root,
  base: '/',
  // The UI has no public assets; do not copy the editor's public/ tree.
  publicDir: false,
  cacheDir: fileURLToPath(new URL('./node_modules/.vite', import.meta.url)),
  oxc: {jsx: {runtime: 'automatic'}},
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
  },
  server: {host: '127.0.0.1', port: 5891, strictPort: false},
  test: {include: ['test/*.test.ts'], environment: 'node'},
})
