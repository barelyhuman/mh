// Real agents behind the background daemon: quit the app, come back, and carry on.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type Page } from '@playwright/test'
import { describe, expect, it } from 'vitest'
import { stopDaemon } from '../tests/e2e/launch'

process.env['PLANFLOW_PI_ARGS'] ??= '--no-extensions --provider cloudflare-workers-ai --model @cf/zai-org/glm-5.3'
delete process.env['PLANFLOW_AGENT']

/** How long after `from` until a typed prompt could be sent. */
async function untilSendable(page: Page, text: string, from: number): Promise<number> {
  await page.getByLabel('Prompt').fill(text)
  const send = page.getByRole('button', { name: /^Send/ })
  while (!(await send.isEnabled().catch(() => false))) await page.waitForTimeout(25)
  return Math.round(performance.now() - from)
}

describe.each(['pi', 'Claude'])('%s behind the daemon', (agent) => {
  it('stays warm over a relaunch, and a new thread does not wait', async () => {
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-daemon-'))
    const env = { ...(process.env as Record<string, string>), PLANFLOW_HOME: join(root, 'home'), PLANFLOW_USER_DATA: join(root, 'data') }
    const launch = async () => {
      const app = await _electron.launch({ args: [resolve('out/main/index.js')], env })
      const page = await app.firstWindow()
      await page.getByText('What should we work on?').waitFor({ timeout: 60_000 })
      return { app, page }
    }
    try {
      let from = performance.now()
      const first = await launch()
      if (agent === 'Claude') {
        await first.page.keyboard.press('Meta+k')
        await first.page.getByRole('combobox', { name: 'Command' }).fill('new thread with claude')
        await first.page.keyboard.press('Enter')
        await first.page.getByLabel('Mode', { exact: true }).waitFor({ timeout: 60_000 })
      }
      const cold = await untilSendable(first.page, 'The code word is heron. Reply only: noted.', from)
      await first.page.getByLabel('Prompt').press('Enter')
      await first.page.locator('.agent').waitFor({ timeout: 90_000 })
      await first.page.getByRole('button', { name: /^Send/ }).waitFor({ timeout: 90_000 })
      await first.app.close()

      from = performance.now()
      const second = await launch()
      const relaunched = Math.round(performance.now() - from)
      await second.page.keyboard.press('Meta+b')
      from = performance.now()
      await second.page.getByLabel('Sidebar').getByRole('button', { name: /^The code word/ }).click()
      await second.page.locator('.agent').waitFor()
      const reopened = await untilSendable(second.page, 'What is the code word? Reply with just the word.', from)
      await second.page.getByLabel('Prompt').press('Enter')
      await expect.poll(() => second.page.locator('.agent').last().innerText(), { timeout: 90_000 }).toMatch(/heron/i)
      await second.page.getByRole('button', { name: /^Send/ }).waitFor({ timeout: 90_000 })
      expect(await second.page.getByText('could not be restored').count()).toBe(0)
      await second.page.screenshot({ path: `evals/results/${agent.toLowerCase()}-reattached.png` })

      // Long enough for the spare to be ready, as it is after any real turn.
      await second.page.waitForTimeout(8000)
      from = performance.now()
      await second.page.keyboard.press(agent === 'pi' ? 'Meta+n' : 'Meta+k')
      if (agent === 'Claude') {
        await second.page.getByRole('combobox', { name: 'Command' }).fill('new thread with claude')
        await second.page.keyboard.press('Enter')
      }
      await second.page.getByText('What should we work on?').waitFor()
      const fresh = await untilSendable(second.page, 'hello', from)
      console.log(`${agent}: first launch ${cold} ms, relaunch ${relaunched} ms, reopen thread ${reopened} ms, new thread ${fresh} ms`)
      expect(reopened).toBeLessThan(1000)
      expect(fresh).toBeLessThan(1500)
      await second.app.close()
    } finally {
      await stopDaemon(root)
    }
  })
})
