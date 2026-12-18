import {fileURLToPath} from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import {tanstackRouter} from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import {defineConfig, type Plugin} from 'vite-plus'
import {daemonProxy} from './vite/daemon'
import {noFakeInBuild} from './vite/noFake'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// The minifier writes "\u0000" in a string as a raw NUL byte, which makes the file look binary to
// the asset audit (and to git). Write the escape instead; it means the same in a string.
const escapeNul: Plugin = {
  name: 'exhuman:escape-nul',
  generateBundle(_options, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type === 'chunk') file.code = file.code.replaceAll('\0', '\\x00')
    }
  },
}

export default defineConfig(({command, mode}) => ({
  // The daemon serves the build here, next to the current UI at /.
  base: command === 'build' ? '/next/' : '/',
  plugins: [
    process.env.VITEST ? undefined : tanstackRouter({target: 'react', autoCodeSplitting: true, quoteStyle: 'double'}),
    react(),
    tailwindcss(),
    escapeNul,
    noFakeInBuild,
    mode === 'daemon' ? daemonProxy() : undefined,
  ],
  resolve: {
    alias: {'~': here('./src')},
    dedupe: ['effect', 'react', 'react-dom'],
  },
  server: {
    port: Number(process.env.PORT ?? 6420),
    strictPort: true,
    host: '127.0.0.1',
    fs: {allow: [here('.'), here('../../packages/contracts')]},
  },
  preview: {port: Number(process.env.PORT ?? 6421), strictPort: true, host: '127.0.0.1'},
  build: {
    target: 'es2023',
    // Maps would ship the sources of every dependency; debug with `vp dev` instead.
    sourcemap: false,
    rolldownOptions: {
      output: {
        // An entry-aware chunk is named after every screen that uses it; the first part is enough.
        chunkFileNames: ({name}) => `assets/${name.split('~')[0]}-[hash].js`,
        // Libraries change less often than the app, so they get files of their own that stay
        // cached. Entry-aware groups keep what only a later screen needs out of the first load.
        codeSplitting: {
          groups: [
            {name: 'react', test: /node_modules\/(react|react-dom|scheduler)\//, priority: 2},
            {
              name: 'effect',
              test: /node_modules\/(effect|@effect\/atom-react)\/|packages\/contracts\//,
              priority: 1,
              entriesAware: true,
              entriesAwareMergeThreshold: 20_000,
            },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}', 'vite/**/*.test.ts'],
    environment: 'node',
  },
}))
