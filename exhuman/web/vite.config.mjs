// Builds the exhuman web UI to exhuman/web/dist, which the daemon serves at its
// own origin (exhuman/src/daemon/ui.ts). `npm run build:ui`, or `exh ui`
// builds it on first use. The output is never committed.
import {defineConfig} from 'vite'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root,
  base: '/',
  // The UI has no public assets; do not copy the editor's public/ tree.
  publicDir: false,
  cacheDir: fileURLToPath(new URL('../../node_modules/.vite-exhuman-web', import.meta.url)),
  esbuild: {jsx: 'automatic'},
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
  },
  server: {host: '127.0.0.1', port: 5891, strictPort: false},
})
