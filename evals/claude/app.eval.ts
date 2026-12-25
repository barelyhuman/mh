// Behaviour evals against real Claude. Graded on what happened on disk and in
// the thread, not on the model's wording.
// A real turn through the window.
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from '@playwright/test'
import { describe, expect, it } from 'vitest'
import { stopDaemon } from '../../tests/e2e/launch'

describe('through the app', () => {
  it('a real turn: ask, allow, write, screenshot', async () => {
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-ui-'))
    const folder = join(root, 'home', 'workspace')
    const env = { ...(process.env as Record<string, string>), PLANFLOW_HOME: join(root, 'home'), PLANFLOW_USER_DATA: join(root, 'data') }
    delete (env as Record<string, string | undefined>)['PLANFLOW_AGENT']
    const app = await _electron.launch({ args: [resolve('out/main/index.js')], env })
    try {
      const page = await app.firstWindow()
      await page.getByText('What should we work on?').waitFor({ timeout: 60_000 })
      await page.getByRole('button', { name: 'Model' }).click()
      await page.getByRole('tab', { name: 'Claude' }).click()
      // "Mode" appears only once Claude's thread has taken over from pi's.
      await page.getByLabel('Mode', { exact: true }).waitFor({ timeout: 60_000 })
      await page.getByRole('option', { name: /Sonnet/ }).first().waitFor({ timeout: 60_000 })
      await page.screenshot({ path: 'evals/results/claude-picker.png' })
      await page.keyboard.press('Escape')
      await page.getByText('What should we work on?').waitFor({ timeout: 60_000 })
      await page.getByLabel('Prompt').fill('Use the Write tool to create note.txt containing exactly: hello')
      await page.keyboard.press('Enter')
      await page.getByRole('group', { name: 'Permission request' }).waitFor({ timeout: 90_000 })
      await page.screenshot({ path: 'evals/results/claude-permission.png' })
      expect(existsSync(join(folder, 'note.txt'))).toBe(false)
      await page.locator('.choices button').filter({ hasText: /allow|yes/i }).first().click()
      await page.getByRole('button', { name: /Send/ }).waitFor({ timeout: 90_000 })
      await page.screenshot({ path: 'evals/results/claude-done.png' })
      expect(readFileSync(join(folder, 'note.txt'), 'utf8').trim()).toBe('hello')
    } finally {
      await app.close()
      await stopDaemon(root)
    }
  })
})
