// The bundled terminal, through the built app. The screen is a canvas, so what
// the shell did is read from files it wrote. No model is called.
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launch, stopDaemons, type Running } from '../tests/e2e/launch'

let root: string
let running: Running | null = null

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'planflow-eval-term-')) })
afterEach(async () => {
  await running?.app.close()
  running = null
  await stopDaemons()
})

const at = (name: string) => join(root, name)
/** Null until something has been written: the shell makes the file before it fills it. */
const read = (name: string) => (existsSync(at(name)) ? readFileSync(at(name), 'utf8').trim() || null : null)
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const eventually = (test: () => unknown) => expect.poll(test, { timeout: 15_000 })

async function start(args?: string[]): Promise<Page> {
  running = await launch({ root, args, env: { PLANFLOW_SHELL: '/bin/sh', PS1: '$ ', BASH_SILENCE_DEPRECATION_WARNING: '1' } })
  await running.page.getByText('What should we work on?').waitFor()
  return running.page
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name })
const screen = (page: Page) => page.getByRole('tabpanel', { name: 'Terminal' })

async function open(page: Page): Promise<void> {
  await eventually(async () => {
    await page.keyboard.press('Control+Backquote')
    return screen(page).isVisible()
  }).toBe(true)
  await screen(page).locator('canvas').waitFor()
}

/** Typed once the shell is there to hear it. */
async function type(page: Page, line: string): Promise<void> {
  await page.keyboard.type(line)
  await page.keyboard.press('Enter')
}

/** Waits until the shell answers, and returns its pid. */
async function shell(page: Page): Promise<number> {
  await type(page, `echo $$ > ${at('pid')}`)
  await eventually(() => read('pid')).not.toBeNull()
  return Number(read('pid'))
}

describe('the terminal', () => {
  it('opens a shell in the thread’s folder, as a tab beside the chat', async () => {
    const page = await start()
    await open(page)
    expect(await tab(page, 'Chat').isVisible()).toBe(true)
    expect(await tab(page, 'Terminal').getAttribute('aria-selected')).toBe('true')
    await type(page, `pwd -P > ${at('pwd')}`)
    await eventually(() => read('pwd')).toBe(realpathSync(running!.folder))
  })

  it('keeps the shell while you are elsewhere', async () => {
    const page = await start()
    await open(page)
    const pid = await shell(page)
    await type(page, 'KEPT=yes')
    await page.keyboard.press('Meta+1')
    await page.getByLabel('Prompt').waitFor()
    // The keyboard comes back with the chat.
    await page.keyboard.type('hello')
    await eventually(() => page.getByLabel('Prompt').inputValue()).toBe('hello')
    await page.keyboard.press('Control+Backquote')
    await type(page, `echo "$KEPT $$" > ${at('kept')}`)
    await eventually(() => read('kept')).toBe(`yes ${pid}`)
  })

  it('sends control keys and its size to the shell', async () => {
    const page = await start()
    await open(page)
    await shell(page)
    await type(page, 'sleep 30')
    await page.waitForTimeout(500)
    await page.keyboard.press('Control+c')
    await type(page, `stty size > ${at('size')}`)
    await eventually(() => read('size')).toMatch(/^\d+ \d+$/)
    const [rows, cols] = read('size')!.split(' ').map(Number)
    await page.setViewportSize({ width: 820, height: 500 })
    await page.waitForTimeout(500)
    await type(page, `stty size > ${at('smaller')}`)
    await eventually(() => read('smaller')).toMatch(/^\d+ \d+$/)
    const [fewer, narrower] = read('smaller')!.split(' ').map(Number)
    expect(fewer).toBeLessThan(rows!)
    expect(narrower).toBeLessThan(cols!)
  })

  it('keeps Escape and the focus while the agent works', async () => {
    const page = await start()
    await page.getByLabel('Prompt').fill('slow')
    await eventually(() => page.getByRole('button', { name: /^Send/ }).isEnabled()).toBe(true)
    await page.keyboard.press('Enter')
    await page.getByText('Working on it.').waitFor()
    await open(page)
    await shell(page)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Meta+1')
    // Escape went to the shell: the turn is still going.
    await page.getByRole('button', { name: 'Stop' }).waitFor()
  })

  it('says when the thread is waiting for approval', async () => {
    const page = await start()
    await page.getByLabel('Prompt').fill('write the note')
    await eventually(() => page.getByRole('button', { name: /^Send/ }).isEnabled()).toBe(true)
    await page.keyboard.press('Enter')
    await page.getByRole('group', { name: 'Permission request' }).waitFor()
    await page.keyboard.press('Control+Backquote')
    await screen(page).waitFor()
    await page.getByRole('button', { name: 'Approval needed' }).click()
    await page.getByRole('group', { name: 'Permission request' }).waitFor()
  })

  it.each(['on screen', 'minimised'])('takes in a flood of output while %s', async (where) => {
    const page = await start()
    await open(page)
    await shell(page)
    if (where === 'minimised') await running!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.minimize())
    // Far more than the shell may run ahead: it finishes only if the screen keeps taking it in.
    await type(page, `yes | head -c 5000000; echo done > ${at('flood')}`)
    await eventually(() => read('flood')).toBe('done')
  })

  it('leaves other Control keys to the program', async () => {
    const page = await start()
    await open(page)
    await shell(page)
    await type(page, 'sleep 60')
    await page.waitForTimeout(500)
    await page.keyboard.press('Control+c')
    await type(page, `echo free > ${at('stopped')}`)
    await eventually(() => read('stopped')).toBe('free')
  })

  it('copies what is selected', async () => {
    const page = await start()
    await open(page)
    await shell(page)
    // Only text can be put back.
    const held = await running!.app.evaluate(({ clipboard }) => clipboard.readText())
    try {
      await type(page, 'clear; echo copyme')
      await page.waitForTimeout(500)
      await screen(page).locator('canvas').dblclick({ position: { x: 15, y: 7 } })
      // Selecting copies, and so does ⌘C.
      await eventually(() => running!.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('copyme')
      await running!.app.evaluate(({ clipboard }) => clipboard.writeText('sentinel'))
      await page.keyboard.press('Meta+c')
      await eventually(() => running!.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('copyme')
    } finally {
      await running!.app.evaluate(({ clipboard }, before) => clipboard.writeText(before), held)
    }
  })

  it('leaves the chat where it was, at its end', async () => {
    const page = await start()
    await page.setViewportSize({ width: 820, height: 480 })
    await page.getByLabel('Prompt').fill('every element please')
    await eventually(() => page.getByRole('button', { name: /^Send/ }).isEnabled()).toBe(true)
    await page.keyboard.press('Enter')
    await page.getByText('Where it comes from.').waitFor()
    const below = () => page.locator('.thread').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
    await eventually(below).toBeLessThan(40)
    await open(page)
    await page.keyboard.press('Meta+1')
    await eventually(below).toBeLessThan(40)
  })

  it('takes a paste as text, even one made to end the paste early', async () => {
    const page = await start()
    await open(page)
    await shell(page)
    await type(page, `printf '\\033[?2004h'; cat > ${at('pasted')}`)
    await page.waitForTimeout(500)
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.setData('text/plain', 'one\u001b[201~two')
      document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await page.keyboard.press('Enter')
    await page.keyboard.press('Control+d')
    // Once, inside one pair of markers, with its own escape gone.
    await eventually(() => read('pasted')).toBe('\u001b[200~one[201~two\u001b[201~')
  })

  it.each([
    ['its tab is closed', async (page: Page) => page.keyboard.press('Meta+w')],
    ['the extension is disabled', async (page: Page) => {
      await page.keyboard.press('Meta+k')
      await page.getByRole('combobox', { name: 'Command' }).fill('disable extension: terminal')
      await page.keyboard.press('Enter')
    }],
    ['the app quits', async () => { await running!.app.close(); running = null }],
  ])('ends the shell when %s', async (_case, close) => {
    const page = await start()
    await open(page)
    const pid = await shell(page)
    expect(alive(pid)).toBe(true)
    await close(page)
    await eventually(() => alive(pid)).toBe(false)
  })

  it('is not there in safe mode', async () => {
    const page = await start(['--safe-mode'])
    await page.waitForTimeout(1000)
    await page.keyboard.press('Control+Backquote')
    expect(await screen(page).count()).toBe(0)
  })
})
