import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  timeout: 30_000,
  reporter: 'list',
  snapshotPathTemplate: '{testDir}/screenshots/{arg}-{platform}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixels: 40, animations: 'disabled', caret: 'hide', stylePath: 'tests/e2e/screenshot.css' } },
})
