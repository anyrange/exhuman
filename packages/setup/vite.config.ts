import {defineConfig} from 'vite-plus'

export default defineConfig({
  test: {
    include: ['test/*.test.ts'],
    environment: 'node',
    // The limit is only for a test that hangs: a loaded machine passes the default 5 s.
    testTimeout: 30_000,
  },
})
