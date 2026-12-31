import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    coverage: {
      include: ['src/**/*.{ts,tsx}', 'resources/**/*.ts'],
      // Electron wiring only runs inside Electron; tests/e2e covers it.
      exclude: ['src/main/index.ts', 'src/main/daemon.ts', 'src/main/extensions.ts', 'src/main/files.ts', 'src/preload/**', 'src/renderer/main.tsx', 'src/shared/api.ts'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
})
