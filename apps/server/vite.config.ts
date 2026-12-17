import {defineConfig} from 'vite-plus'

// Unit tests need no assets, Chrome or daemon. The integration project drives the
// real exh binary and daemon and skips cleanly when assets or Chrome are missing.
export default defineConfig({
  test: {
    projects: [
      {test: {name: 'unit', include: ['test/*.test.ts'], environment: 'node'}},
      {
        test: {
          name: 'integration',
          include: ['test/integration/*.test.ts'],
          environment: 'node',
          // One daemon at a time: the files share the user's exh daemon.
          fileParallelism: false,
          testTimeout: 600_000,
          hookTimeout: 180_000,
        },
      },
    ],
  },
})
