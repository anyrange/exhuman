import {defineConfig} from 'vite-plus'

// Unit tests need no assets, Chrome or daemon. The integration project drives the
// real exh binary and daemon and skips cleanly when assets or Chrome are missing.
export default defineConfig({
  test: {
    projects: [
      // The limit is only for a test that hangs: a loaded machine passes the default 5 s.
      {test: {name: 'unit', include: ['test/*.test.ts'], environment: 'node', testTimeout: 30_000}},
      {
        test: {
          name: 'integration',
          include: ['test/integration/*.test.ts'],
          environment: 'node',
          // Each file runs its own daemon in a temporary EXH_HOME; one at a time, and under
          // the machine's GPU lock, because they share the GPU.
          globalSetup: ['test/integration/gpu.ts'],
          setupFiles: ['test/integration/isolate.ts'],
          fileParallelism: false,
          testTimeout: 600_000,
          hookTimeout: 180_000,
        },
      },
    ],
  },
})
