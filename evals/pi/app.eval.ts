// Behaviour evals against real pi, through Plan Flow's gate. Graded on what
// happened on disk and in the thread, not on the model's wording.
// A real turn through the window.
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from '@playwright/test'
import { describe, expect, it } from 'vitest'
import { stopDaemon } from '../../tests/e2e/launch'
import './env'

describe('through the app', () => {
  it('a real turn: pi by default, ask, allow, write, screenshot', async () => {
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-ui-'))
    const folder = join(root, 'home', 'workspace')
    const env = { ...(process.env as Record<string, string>), PLANFLOW_HOME: join(root, 'home'), PLANFLOW_USER_DATA: join(root, 'data') }
    const app = await _electron.launch({ args: [resolve('out/main/index.js')], env })
    try {
      const page = await app.firstWindow()
      await page.getByText('What should we work on?').waitFor({ timeout: 60_000 })
      const model = page.getByRole('button', { name: 'Model' })
      expect(await model.innerText()).toMatch(/^pi/)
      await model.click()
      await page.getByRole('combobox', { name: 'Search models' }).fill('glm 5.3 cloudflare')
      await page.screenshot({ path: 'evals/results/pi-picker.png' })
      await page.keyboard.press('Enter')
      await page.screenshot({ path: 'evals/results/pi-empty.png' })
      await page.getByLabel('Prompt').fill('Use the write tool to create note.txt containing exactly: hello')
      await page.keyboard.press('Enter')
      await page.getByRole('group', { name: 'Permission request' }).waitFor({ timeout: 90_000 })
      await page.screenshot({ path: 'evals/results/pi-permission.png' })
      expect(existsSync(join(folder, 'note.txt'))).toBe(false)
      const send = page.getByRole('button', { name: /^Send/ })
      const allow = page.getByRole('button', { name: 'Allow once' })
      // The model may make more than one gated call, and each one asks.
      for (const end = Date.now() + 120_000; !(await send.isVisible()) && Date.now() < end; await page.waitForTimeout(250)) {
        if (!(await allow.isVisible())) continue
        console.log('asked:', await page.getByRole('group', { name: 'Permission request' }).innerText())
        await allow.click()
      }
      await send.waitFor({ timeout: 1000 })
      await page.screenshot({ path: 'evals/results/pi-done.png' })
      expect(readFileSync(join(folder, 'note.txt'), 'utf8').trim()).toBe('hello')
    } finally {
      await app.close()
      await stopDaemon(root)
    }
  })
})
