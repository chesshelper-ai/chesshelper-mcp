import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Engine searches and the end-to-end server test start child processes.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
})
