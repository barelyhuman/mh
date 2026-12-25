import { defineConfig } from 'vitest/config'

// Real model calls: slow, costs usage, and run one at a time.
export default defineConfig({
  test: { include: ['evals/**/*.eval.ts'], testTimeout: 180_000, hookTimeout: 60_000, fileParallelism: false, retry: 0 },
})
