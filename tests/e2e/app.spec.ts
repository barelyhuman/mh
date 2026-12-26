import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { lines, socketPath, type Hello } from '../../src/main/protocol'
import { launch, stopDaemon, stopDaemons, type Running } from './launch'

let running: Running | null = null
const start = async (options?: Parameters<typeof launch>[0]) => (running = await launch(options))
test.afterEach(async () => { await running?.app.close(); running = null; await stopDaemons() })

const ready = (page: Page) => expect(page.getByText('What should we work on?')).toBeVisible()
/** The reply can be on screen while the turn is still ending. */
const idle = (page: Page) => expect(page.getByRole('button', { name: /^Send/ })).toBeVisible()
async function switchTo(page: Page, path: string) {
  await page.keyboard.press('Meta+o')
  await page.getByRole('combobox', { name: 'Workspaces' }).fill(path)
  await page.keyboard.press('Enter')
  // Typing before the switch lands would go to the previous thread's draft.
  if (!path.startsWith('/no/')) await expect(page.getByLabel('Workspace', { exact: true })).toHaveText(path.split('/').at(-1)!)
}
async function send(page: Page, text: string) {
  await page.getByLabel('Prompt').fill(text)
  // Enter does nothing until the agent is ready.
  await expect(page.getByRole('button', { name: /^Send/ })).toBeEnabled()
  await page.getByLabel('Prompt').press('Enter')
}
const shot = (page: Page, name: string) => expect(page).toHaveScreenshot(`${name}.png`, { mask: [page.locator('.hint')] })

for (const scheme of ['light', 'dark'] as const) {
  test(`screens: ${scheme}`, async () => {
    const { page, errors } = await start({ scheme })
    await ready(page)
    await shot(page, `${scheme}-empty`)

    await page.keyboard.press('Meta+k')
    await shot(page, `${scheme}-palette`)
    await page.keyboard.press('Escape')

    await send(page, 'markdown please')
    await expect(page.getByRole('cell', { name: '2' })).toBeVisible()
    await idle(page)
    await page.keyboard.press('Meta+b')
    await page.keyboard.press('Meta+j')
    await shot(page, `${scheme}-reply-with-panes`)

    await page.keyboard.press('Meta+b')
    await page.keyboard.press('Meta+j')
    await send(page, 'plan the work')
    await expect(page.getByRole('button', { name: 'Reject' })).toBeFocused()
    await shot(page, `${scheme}-plan-review`)
    expect(errors).toEqual([])
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`screens: workspaces and threads, ${scheme}`, async () => {
    const { page, project, errors } = await start({ scheme })
    await ready(page)
    await send(page, 'tidy my notes')
    await expect(page.locator('.agent')).toBeVisible()
    await idle(page)

    await switchTo(page, project)
    await ready(page)
    await expect(page.getByLabel('Workspace', { exact: true })).toHaveText('demo-project')
    await send(page, 'fix the login bug')
    await expect(page.locator('.agent')).toBeVisible()
    await idle(page)

    // A used thread shows no folder button; the keyboard still opens the list.
    await page.keyboard.press('Meta+o')
    await expect(page.getByRole('dialog', { name: 'Workspaces' })).toBeInViewport({ ratio: 1 })
    await shot(page, `${scheme}-selector`)
    await page.keyboard.press('Escape')

    await switchTo(page, '/no/such/folder')
    await expect(page.getByRole('alert')).toHaveText('No such folder: /no/such/folder')
    await shot(page, `${scheme}-bad-path`)

    // A second thread that needs approval, left in the background.
    await page.keyboard.press('Meta+n')
    await ready(page)
    await send(page, 'write the note')
    await expect(page.getByRole('button', { name: 'Reject' })).toBeFocused()
    await page.keyboard.press('Meta+n')
    await ready(page)
    await expect(page.getByRole('button', { name: '1 thread needs approval' })).toBeVisible()
    await page.keyboard.press('Meta+b')
    await expect(page.getByRole('img', { name: 'Waiting for approval' })).toBeVisible()
    await shot(page, `${scheme}-sidebar-waiting`)

    await page.getByRole('button', { name: '1 thread needs approval' }).click()
    await expect(page.getByRole('button', { name: 'Reject' })).toBeFocused()

    await page.getByRole('button', { name: /^fix the login bug/ }).click()
    await idle(page)
    await page.getByRole('button', { name: 'Delete thread fix the login bug' }).click()
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await shot(page, `${scheme}-confirm-delete`)
    expect(errors).toEqual([])
  })
}

// Hover is checked through styles; the picture uses keyboard focus, which paints reliably.
for (const scheme of ['light', 'dark'] as const) {
  test(`screen: row actions on hover and focus, ${scheme}`, async () => {
    const { page } = await start({ scheme })
    await ready(page)
    await send(page, 'fix the login bug')
    await idle(page)
    await page.keyboard.press('Meta+b')
    const remove = page.getByRole('button', { name: 'Delete thread fix the login bug' })
    await expect(remove).toHaveCSS('opacity', '0')
    await page.getByRole('button', { name: /^fix the login bug/ }).hover()
    await expect(remove).toHaveCSS('opacity', '1')
    await page.mouse.move(600, 300)
    await expect(remove).toHaveCSS('opacity', '0')
    // Tab from the row, so the browser treats it as keyboard focus.
    await page.getByRole('button', { name: /^fix the login bug/ }).focus()
    await page.keyboard.press('Tab')
    await expect(remove).toBeFocused()
    await expect(remove).toHaveCSS('opacity', '1')
    const sidebar = await page.screenshot({ clip: { x: 0, y: 0, width: 220, height: 130 } })
    expect(sidebar).toMatchSnapshot(`${scheme}-row-actions.png`, { maxDiffPixels: 40 })
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`screen: every element of a reply, ${scheme}`, async () => {
    const { page, errors } = await start({ scheme })
    await ready(page)
    // Tall enough to hold the whole reply in one picture.
    await page.setViewportSize({ width: 820, height: 1200 })
    await send(page, 'every element please')
    await expect(page.getByText('Where it comes from.')).toBeVisible()
    await idle(page)
    await shot(page, `${scheme}-every-element`)
    expect(errors).toEqual([])
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`screen: a prompt sent before the agent is ready, ${scheme}`, async () => {
    const { page, errors } = await start({ scheme, env: { FAKE_SLOW: '2500' } })
    await page.getByLabel('Prompt').fill('hello early')
    await page.getByLabel('Prompt').press('Enter')
    await expect(page.getByText('Your message goes next.')).toBeVisible()
    await shot(page, `${scheme}-queued`)
    await expect(page.getByText('You said: hello early')).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('screen: a workspace heading starts a thread there', async () => {
  const { page, project } = await start()
  await ready(page)
  await page.keyboard.press('Meta+b')
  await page.keyboard.press('Meta+o')
  await page.getByPlaceholder('Search or type a path…').fill(project)
  await page.keyboard.press('Enter')
  const chooser = page.getByRole('button', { name: 'Workspace', exact: true })
  await expect(chooser).toHaveText('demo-project')
  await send(page, 'fix the login bug')
  await idle(page)

  await page.getByRole('button', { name: 'New thread in home' }).click()
  await expect(chooser).toHaveText('home')
  await expect(page.getByLabel('Prompt')).toBeFocused()
  // Once the agent is ready the prompt takes focus again, which must be over before focus moves.
  await expect(page.getByRole('button', { name: /^Model:/ })).toContainText('Swift 2')

  const add = page.getByRole('button', { name: 'New thread in demo-project' })
  await expect(add).toHaveCSS('opacity', '0')
  const heading = page.locator('.heading', { hasText: 'demo-project' })
  await heading.hover()
  await expect(add).toHaveCSS('opacity', '1')
  // Neither button covers the name.
  const title = (await heading.locator('h3').boundingBox())!
  const padding = await heading.locator('h3').evaluate((h) => parseFloat(getComputedStyle(h).paddingRight))
  const remove = (await page.getByRole('button', { name: 'Remove workspace demo-project' }).boundingBox())!
  expect(title.x + title.width - padding).toBeLessThanOrEqual(remove.x)
  // Pictured with keyboard focus: the real pointer can take a hover away mid-shot.
  await add.focus()
  await expect(add).toHaveCSS('opacity', '1')
  const sidebar = await page.screenshot({ clip: { x: 0, y: 0, width: 220, height: 180 } })
  expect(sidebar).toMatchSnapshot('workspace-actions.png', { maxDiffPixels: 40 })
  await add.click()
  await expect(chooser).toHaveText('demo-project')
  await expect(page.getByText('What should we work on?')).toBeVisible()
})

test('screen: finished and refused tool calls', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'write the note')
  await page.getByRole('button', { name: 'Reject' }).click()
  await idle(page)
  await send(page, 'write it again')
  await page.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.getByText('Wrote note.txt.')).toBeVisible()
  await idle(page)
  await expect(page.getByRole('img', { name: 'completed' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'failed' })).toBeVisible()
  await shot(page, 'tool-states')
})

test('delete and remove ask first, and leave files alone', async () => {
  const { page, project } = await start()
  writeFileSync(join(project, 'keep.txt'), 'x')
  await ready(page)
  await switchTo(page, project)
  await ready(page)
  await send(page, 'hello')
  await expect(page.locator('.agent')).toBeVisible()
  await page.keyboard.press('Meta+b')
  const thread = page.getByRole('button', { name: 'Delete thread hello' })
  await thread.click()
  await page.keyboard.press('Enter') // Cancel has focus
  await expect(thread).toHaveCount(1)
  await thread.click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(thread).toHaveCount(0)
  await page.getByRole('button', { name: 'Remove workspace demo-project' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByRole('region', { name: 'demo-project' })).toHaveCount(0)
  await expect(page.getByLabel('Workspace', { exact: true })).toHaveText('home')
  expect(existsSync(join(project, 'keep.txt'))).toBe(true)
})

test('threads and workspaces come back after a restart, with context', async () => {
  const first = await start()
  await ready(first.page)
  await switchTo(first.page, first.project)
  await ready(first.page)
  await send(first.page, 'which session')
  await expect(first.page.locator('.agent')).toContainText('new s-')
  const session = (await first.page.locator('.agent').textContent())!.split(' ')[1]!
  await first.app.close()
  await stopDaemon(first.root)

  const { page } = await start({ root: first.root })
  await ready(page)
  await expect(page.getByLabel('Workspace', { exact: true })).toHaveText('home')
  await page.keyboard.press('Meta+b')
  await page.getByLabel('Sidebar').getByRole('button', { name: /^which session/ }).click()
  await expect(page.locator('.agent')).toContainText(session)
  await send(page, 'which session now')
  await expect(page.locator('.agent').last()).toHaveText(`resumed ${session}`)
})

test('a background turn finishes while you work elsewhere', async () => {
  const { page, project, folder } = await start()
  await ready(page)
  await send(page, 'write the note')
  await expect(page.getByRole('button', { name: 'Reject' })).toBeFocused()
  await switchTo(page, project)
  await ready(page)
  await page.getByRole('button', { name: /^1 thread needs approval/ }).click()
  await page.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.getByText('Wrote note.txt.')).toBeVisible()
  expect(existsSync(join(folder, 'note.txt'))).toBe(true)
})

test('Browse opens the chosen folder', async () => {
  const { app, page, project } = await start()
  await ready(page)
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, project)
  await page.getByLabel('Workspace', { exact: true }).click()
  await page.getByRole('option', { name: 'Browse…' }).click()
  await expect(page.getByLabel('Workspace', { exact: true })).toHaveText('demo-project')
})

test('screen: agent cannot start', async () => {
  const { page } = await start({ env: { FAKE_BOOT_FAIL: '1' } })
  await expect(page.getByRole('alert')).toContainText('not logged in')
  await expect(page.getByRole('button', { name: 'Restart the agent' })).toBeVisible()
  await shot(page, 'agent-error')
})

test('screen: smallest window with both panes', async () => {
  const { app, page, root } = await start()
  await ready(page)
  const size = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!
    window.setSize(100, 100) // clamped to the minimum
    return window.getSize()
  })
  expect(size).toEqual([820, 480])
  await send(page, 'markdown')
  await page.keyboard.press('Meta+b')
  await page.keyboard.press('Meta+j')
  await expect(page.getByRole('cell', { name: '2' })).toBeVisible()
  await idle(page)
  expect(await page.evaluate(() => document.querySelector('main')!.getBoundingClientRect().width)).toBeGreaterThanOrEqual(360)
  const fits = () => page.evaluate(() => {
    const row = document.querySelector('.controls')!
    const edge = row.getBoundingClientRect().right
    return [...row.children].every((child) => child.getBoundingClientRect().right <= edge)
  })
  expect(await fits()).toBe(true)
  await shot(page, 'smallest-window')

  const long = join(root, 'a-project-with-a-very-long-folder-name')
  mkdirSync(long)
  await switchTo(page, long)
  await ready(page)
  expect(await fits()).toBe(true)
  await expect(page.getByRole('button', { name: 'Model' })).toBeVisible()
  await shot(page, 'smallest-window-long-name')

  await page.keyboard.press('Meta+Shift+m')
  await expect(page.getByRole('dialog', { name: 'Choose model' })).toBeInViewport({ ratio: 1 })
  await shot(page, 'smallest-window-picker')
  await page.keyboard.press('Escape')

  // The selector's click-away layer still covers the whole window.
  await page.keyboard.press('Meta+o')
  await page.mouse.click(5, 5)
  await expect(page.getByRole('dialog', { name: 'Workspaces' })).toBeHidden()
})

for (const scheme of ['light', 'dark'] as const) {
  test(`screen: model picker, ${scheme}`, async () => {
    const { page, errors } = await start({ scheme })
    await ready(page)
    const picker = page.getByRole('dialog', { name: 'Choose model' })
    const search = page.getByRole('combobox', { name: 'Search models' })
    await page.getByRole('button', { name: 'Model' }).click()
    await expect(picker).toBeInViewport({ ratio: 1 })
    await expect(search).toBeFocused()
    await shot(page, `${scheme}-picker`)

    // The active row stays in view in a long list.
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown')
    await expect(picker.getByRole('option', { selected: true })).toBeInViewport()

    await search.fill('animal 2')
    await shot(page, `${scheme}-picker-search`)
    await search.fill('llama')
    await expect(picker).toContainText('No models match')
    await shot(page, `${scheme}-picker-empty`)

    await search.fill('deep')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Model' })).toContainText('Deep 2')
    await expect(page.getByLabel('Prompt')).toBeFocused()

    await send(page, 'which model')
    await expect(page.locator('.agent')).toHaveText('acme/deep high')
    await idle(page)
    await page.keyboard.press('Meta+Shift+m')
    await expect(picker.getByRole('button', { name: 'New thread with Claude' })).toBeVisible()
    await shot(page, `${scheme}-picker-used-thread`)

    await picker.getByRole('option', { name: /Broken/ }).click()
    await expect(page.getByRole('alert')).toHaveText('Could not switch: No API key for cloud')
    await expect(page.getByRole('button', { name: 'Model' })).toContainText('Deep 2')
    await shot(page, `${scheme}-picker-failed`)

    await send(page, 'slow one')
    await expect(page.getByRole('button', { name: /Stop/ })).toBeVisible()
    await page.keyboard.press('Meta+Shift+m')
    await expect(picker).toContainText('Wait for the turn to finish')
    await shot(page, `${scheme}-picker-running`)
    expect(errors).toEqual([])
  })

  test(`screen: model picker while the agent starts, from the remembered list, ${scheme}`, async () => {
    const env = { FAKE_SLOW: '4000' }
    const first = await start({ scheme, env })
    await ready(first.page)
    await first.app.close()
    await stopDaemon(first.root)

    const { page } = await start({ scheme, env, root: first.root })
    await expect(page.getByRole('button', { name: 'Model' })).toContainText('Swift 2')
    await page.keyboard.press('Meta+Shift+m')
    const dialog = page.getByRole('dialog', { name: 'Choose model' })
    await expect(dialog).toContainText('Starting pi…')
    await expect(dialog.getByRole('option').first()).toBeVisible()
    await shot(page, `${scheme}-picker-starting-cached`)
    // Picked before the agent has answered, and used once it has.
    await dialog.getByRole('combobox', { name: 'Search models' }).fill('animal 7')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Model' })).toContainText('Animal 7')
    await send(page, 'which model')
    await expect(page.locator('.agent')).toHaveText('zoo/animal-7 medium')
  })

  test(`screen: model picker while the agent starts, ${scheme}`, async () => {
    const { page } = await start({ scheme, env: { FAKE_SLOW: '4000' } })
    await expect(page.getByRole('button', { name: 'Model' })).toBeVisible()
    await page.keyboard.press('Meta+Shift+m')
    await expect(page.getByRole('dialog', { name: 'Choose model' })).toContainText('Starting pi…')
    await shot(page, `${scheme}-picker-starting`)
  })
}

test('screen: Ollama models go by their names', async () => {
  const { page } = await start({ env: { FAKE_OLLAMA: '1' } })
  await ready(page)
  await page.getByRole('button', { name: 'Model' }).click()
  const search = page.getByRole('combobox', { name: 'Search models' })
  await expect(page.getByRole('option', { name: /^glm-5\.3:cloud/ })).toContainText('Cloud via server · Vision')
  await search.fill('gemma4')
  await expect(page.getByRole('listbox').getByRole('option')).toHaveText(['gemma4:31bollama · local · Vision', 'gemma4:31bollama · Cloud · Vision'])
  await search.fill('vision')
  const option = page.getByRole('option', { name: /deepseek-v4\.1-flash:1214/ })
  // The name is whole; only what is said about it may be cut short.
  expect(await option.locator('.name').evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true)
  await shot(page, 'picker-ollama')
})

test('the picker fits and keeps the keyboard in the smallest window with a long draft', async () => {
  const { app, page } = await start()
  await ready(page)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(100, 100))
  const picker = page.getByRole('dialog', { name: 'Choose model' })
  await page.getByLabel('Prompt').fill(Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n'))
  await page.keyboard.press('Meta+Shift+m')
  await expect(picker).toBeInViewport({ ratio: 1 })
  await expect(picker.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 })
  await shot(page, 'smallest-window-picker-long-draft')
  // Over the header, which drags the window everywhere else.
  await expect(picker).toHaveCSS('-webkit-app-region', 'no-drag')
  await page.keyboard.press('Escape')

  await send(page, 'slow one')
  await expect(page.getByRole('button', { name: /Stop/ })).toBeVisible()
  await page.getByLabel('Prompt').fill(Array.from({ length: 10 }, (_, i) => `next ${i + 1}`).join('\n'))
  await page.keyboard.press('Meta+Shift+m')
  await expect(picker).toBeInViewport({ ratio: 1 })
  for (const spot of [picker.getByText('Wait for the turn'), picker.getByRole('option').first(), picker.getByRole('radio').first()]) {
    // Forced: these are disabled, and a person can still click them.
    await spot.click({ force: true })
    await expect(page.getByRole('combobox', { name: 'Search models' })).toBeFocused()
  }
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
})

test('a prompt sent straight after choosing uses the new model', async () => {
  const { page } = await start({ env: { FAKE_SLOW_SWITCH: '1500' } })
  await ready(page)
  await page.keyboard.press('Meta+Shift+m')
  await page.getByRole('combobox', { name: 'Search models' }).fill('deep')
  await page.keyboard.press('Enter')
  await send(page, 'which model')
  await expect(page.locator('.agent')).toHaveText('acme/deep high')
})

test('the model picked is used again after a restart', async () => {
  const first = await start()
  await ready(first.page)
  await first.page.keyboard.press('Meta+Shift+m')
  await first.page.getByRole('combobox', { name: 'Search models' }).fill('animal 7')
  await first.page.keyboard.press('Enter')
  await expect(first.page.getByRole('button', { name: 'Model' })).toContainText('Animal 7')
  await first.app.close()
  await stopDaemon(first.root)

  const { page } = await start({ root: first.root })
  await ready(page)
  await expect(page.getByRole('button', { name: 'Model' })).toContainText('Animal 7')
  await send(page, 'which model')
  await expect(page.locator('.agent')).toHaveText('zoo/animal-7 medium')
})

test('streams a reply', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'hello there')
  await expect(page.locator('.agent')).toHaveText('You said: hello there')
  await expect(page.locator('header h1')).toHaveText('hello there')
})

test('a stray Enter rejects, and Allow writes the file', async () => {
  const { page, folder } = await start()
  await ready(page)
  await send(page, 'write the note')
  await expect(page.getByRole('button', { name: 'Reject' })).toBeFocused()
  expect(existsSync(join(folder, 'note.txt'))).toBe(false)
  await page.keyboard.press('Enter')
  await expect(page.getByText('I did not write the file.')).toBeVisible()
  expect(existsSync(join(folder, 'note.txt'))).toBe(false)

  await send(page, 'write the note')
  await page.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.getByText('Wrote note.txt.')).toBeVisible()
  expect(readFileSync(join(folder, 'note.txt'), 'utf8')).toBe('hello\n')
})

test('Esc stops a running turn', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'slow job')
  await expect(page.getByText('Working on it.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Stopped.')).toBeVisible()
})

test('opening panes moves nothing vertically', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'hello')
  await expect(page.locator('.agent')).toBeVisible()
  // "Working…" going away moves the conversation, which is not what this is about.
  await idle(page)
  const tops = () => page.evaluate(() => ['header', '.thread', '.user', '.composer'].map((s) => document.querySelector(s)!.getBoundingClientRect().top))
  const before = await tops()
  await page.keyboard.press('Meta+b')
  await page.keyboard.press('Meta+j')
  expect(await tops()).toEqual(before)
})

test('links cannot navigate the app away', async () => {
  const { app, page } = await start()
  await ready(page)
  await app.evaluate(({ shell }) => { shell.openExternal = async (url) => { (globalThis as Record<string, unknown>)['opened'] = url } })
  await send(page, 'markdown')
  const url = page.url()
  // The navigation is cancelled on purpose, so don't wait for it.
  await page.getByRole('link', { name: 'link' }).click({ noWaitAfter: true })
  await expect.poll(() => app.evaluate(() => (globalThis as Record<string, unknown>)['opened'])).toBe('https://example.com/')
  expect(page.url()).toBe(url)
  expect(app.windows()).toHaveLength(1)
})

test('the page has no Node access', async () => {
  const { page } = await start()
  expect(await page.evaluate(() => [typeof (globalThis as Record<string, unknown>)['require'], typeof (globalThis as Record<string, unknown>)['process']])).toEqual(['undefined', 'undefined'])
})

const alive = (pid: number) => { try { process.kill(pid, 0); return 'alive' } catch { return 'gone' } }

test('quitting leaves the agents running, and a relaunch finds them warm', async () => {
  const first = await start()
  await ready(first.page)
  await send(first.page, 'which session')
  await idle(first.page)
  const session = (await first.page.locator('.agent').textContent())!.split(' ')[1]!
  const agent = Number(session.slice(2))
  await first.app.close()
  expect(alive(agent)).toBe('alive')

  const { page, errors } = await start({ root: first.root })
  await ready(page)
  await page.keyboard.press('Meta+b')
  await page.getByLabel('Sidebar').getByRole('button', { name: /^which session/ }).click()
  await send(page, 'which session now')
  // The same process, never resumed.
  await expect(page.locator('.agent').last()).toHaveText(`new ${session}`)
  expect(errors).toEqual([])
})

test('a turn finishes while the app is closed', async () => {
  const first = await start()
  await ready(first.page)
  await send(first.page, 'write the note')
  await expect(first.page.getByRole('button', { name: 'Reject' })).toBeFocused()
  await first.app.close()
  expect(existsSync(join(first.folder, 'note.txt'))).toBe(false)

  // The question is what is shown, and nothing was approved in the meantime.
  const { page } = await start({ root: first.root })
  await page.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.getByText('Wrote note.txt.')).toBeVisible()
  expect(existsSync(join(first.folder, 'note.txt'))).toBe(true)
})

test('a daemon that dies is started again, with the thread still there', async () => {
  const { page, root } = await start()
  await ready(page)
  await send(page, 'remember this')
  await expect(page.locator('.agent')).toContainText('You said: remember this')
  await idle(page)
  const socket = socketPath(join(root, 'home'))
  const pid = await new Promise<number>((done) => {
    const connection = connect(socket)
    connection.setEncoding('utf8')
    connection.on('data', lines((message) => {
      const { hello } = message as { hello?: Hello }
      if (hello) { done(hello.pid); connection.destroy() }
    }))
  })
  process.kill(pid, 'SIGKILL')
  await expect.poll(() => alive(pid)).toBe('gone')
  await expect(page.locator('.agent')).toContainText('You said: remember this')
  await send(page, 'still here')
  await expect(page.locator('.agent').last()).toContainText('You said: still here')
})

test('restarting background agents asks first while a turn runs, then stops them', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'slow one')
  await expect(page.getByText('Working on it.')).toBeVisible()
  await page.keyboard.press('Meta+k')
  await page.getByRole('combobox', { name: 'Command' }).fill('restart background')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('A turn is running')
  await dialog.getByRole('button', { name: 'Restart' }).click()
  await expect(page.getByRole('button', { name: /^Send/ })).toBeVisible()
  await expect(page.getByText('Working on it.')).toBeVisible()
})

/** Like pi: thinking levels for modes, and a banner it sends as if it were a reply. */
const PI_LIKE = { FAKE_THINKING: '1', FAKE_BANNER: '1' }

for (const scheme of ['light', 'dark'] as const) {
  test(`screens: agents, ${scheme}`, async () => {
    const { page, errors } = await start({ scheme, env: PI_LIKE })
    await ready(page)
    await expect(page.getByRole('button', { name: 'Model' })).toHaveText('piSwift 2medium')
    // Levels offered as modes too get no second control.
    await expect(page.getByLabel('Thinking', { exact: true })).toHaveCount(0)
    await page.keyboard.press('Meta+j')
    await shot(page, `${scheme}-thinking`)
    await page.keyboard.press('Meta+j')

    await page.keyboard.press('Meta+k')
    await page.getByRole('combobox', { name: 'Command' }).fill('new thread')
    await shot(page, `${scheme}-agent-commands`)
    await page.keyboard.press('Escape')

    await send(page, 'run the script')
    await expect(page.getByRole('button', { name: 'Reject' })).toBeFocused()
    await expect(page.getByRole('heading', { name: 'Run this command?' })).toBeVisible()
    await expect(page.getByLabel('What will happen')).toContainText('rm -rf build')
    await shot(page, `${scheme}-long-command`)
    // The end of the command is reachable, not cut off.
    await page.getByLabel('What will happen').focus()
    await page.keyboard.press('End')
    await expect.poll(() => page.getByLabel('What will happen').evaluate((h) => h.scrollHeight - h.scrollTop - h.clientHeight)).toBeLessThan(2)
    await page.getByRole('button', { name: 'Reject' }).click()
    await idle(page)
    await send(page, 'notify me')
    await expect(page.getByText('Done.')).toBeVisible()
    await idle(page)
    await shot(page, `${scheme}-used-thread`)
    expect(errors).toEqual([])
  })
}

test('the agent is chosen before the first prompt, and stays with the thread', async () => {
  const { page } = await start()
  await ready(page)
  await page.getByLabel('Prompt').fill('hello claude')
  const model = page.getByRole('button', { name: 'Model' })
  await model.click()
  await page.getByRole('tab', { name: 'Claude' }).click()
  await expect(page.getByRole('tab', { name: 'Claude' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('dialog').getByRole('option').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Prompt')).toHaveValue('hello claude')
  await ready(page)
  await send(page, 'hello claude')
  await expect(model).toContainText('Claude')
  await page.keyboard.press('Meta+n')
  await expect(model).toContainText('pi')
  await page.keyboard.press('Meta+b')
  await page.getByLabel('Sidebar').getByRole('button', { name: /^hello claude/ }).click()
  await expect(model).toContainText('Claude')
})

test('screen: smallest window with pi’s wider choosers', async () => {
  const { app, page } = await start({ env: PI_LIKE })
  await ready(page)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(100, 100))
  await page.keyboard.press('Meta+b')
  await page.keyboard.press('Meta+j')
  const inside = () => page.evaluate(() => {
    const row = document.querySelector('.controls')!
    const edge = row.getBoundingClientRect().right
    return [...row.children].every((child) => child.getBoundingClientRect().right <= edge)
  })
  await expect.poll(inside).toBe(true)
  await expect(page.getByRole('button', { name: /^Send/ })).toBeVisible()
  await shot(page, 'smallest-window-pi')
})

for (const scheme of ['light', 'dark'] as const) {
  test(`screen: tool rows, approval and sidebar, ${scheme}`, async () => {
    const { page, project, errors } = await start({ scheme })
    await ready(page)
    await send(page, 'tidy my notes')
    await idle(page)
    await switchTo(page, project)
    await ready(page)
    await page.keyboard.press('Meta+b')
    await shot(page, `${scheme}-new-thread`)

    await send(page, 'toolrows')
    const card = page.getByRole('group', { name: 'Permission request' })
    await expect(card.getByRole('button', { name: 'Reject' })).toBeFocused()
    await shot(page, `${scheme}-approval`)
    // The shortcut answers from inside the card.
    await page.keyboard.press('Meta+Enter')
    await expect(card).toBeHidden()
    await idle(page)
    await shot(page, `${scheme}-tool-rows`)
    expect(errors).toEqual([])
  })

  test(`screen: stopped turn and expired login, ${scheme}`, async () => {
    const { page, errors } = await start({ scheme })
    await ready(page)
    await send(page, 'toolrows and stop')
    await expect(page.getByText('Running')).toBeVisible()
    await shot(page, `${scheme}-running`)
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(page.getByText('Not run')).toBeVisible()
    await send(page, 'signin')
    await expect(page.getByRole('group', { name: 'Sign-in failed' })).toBeVisible()
    await shot(page, `${scheme}-sign-in`)
    await page.getByRole('button', { name: 'Choose model' }).click()
    await expect(page.getByRole('dialog', { name: 'Choose model' })).toBeInViewport({ ratio: 1 })
    expect(errors).toEqual([])
  })
}

test('the approval card keeps its buttons and the composer in the smallest window', async () => {
  const { app, page } = await start()
  await ready(page)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(100, 100))
  for (const prompt of ['script', 'plan the work']) {
    await send(page, prompt)
    const card = page.getByRole('group', { name: 'Permission request' })
    await expect(card.getByRole('button', { name: 'Reject' })).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Stop' })).toBeInViewport({ ratio: 1 })
    await expect(page.getByLabel('Prompt')).toBeInViewport({ ratio: 1 })
    await shot(page, `smallest-window-${prompt.split(' ')[0]}`)
    await card.getByRole('button', { name: 'Reject' }).click()
    await idle(page)
  }
})

test('popovers open where there is room, on a new thread and a used one', async () => {
  const { app, page } = await start()
  await ready(page)
  for (const size of [[1100, 720], [820, 480]]) {
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setSize(w!, h!), size)
    for (const [key, name] of [['Meta+Shift+m', 'Choose model'], ['Meta+o', 'Workspaces']] as const) {
      await page.keyboard.press(key)
      await expect(page.getByRole('dialog', { name })).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Escape')
    }
  }
  await send(page, 'hello')
  await idle(page)
  await page.keyboard.press('Meta+o')
  await expect(page.getByRole('dialog', { name: 'Workspaces' })).toBeInViewport({ ratio: 1 })
})

test('a follow-up stays one line while it fits, and becomes a card when it wraps', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'hello')
  await idle(page)
  const box = page.locator('.composer .box')
  await page.getByLabel('Prompt').pressSequentially('and the tests')
  await expect(box).toHaveClass(/pill/)
  await shot(page, 'follow-up-typed')
  await page.getByLabel('Prompt').fill('a follow-up long enough that it cannot possibly fit beside the choosers on one line of this window')
  await expect(box).not.toHaveClass(/pill/)
  await shot(page, 'follow-up-wrapped')
})

test('the title stays clear of the window buttons with only the info pane open', async () => {
  const { app, page } = await start()
  await ready(page)
  await page.keyboard.press('Meta+j')
  for (const width of [820, 950, 1100]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setSize(w, 600), width)
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
    expect((await page.getByRole('heading', { level: 1 }).boundingBox())!.x).toBeGreaterThanOrEqual(80)
  }
})

test('a row’s action never covers its title', async () => {
  const { page, project } = await start()
  await ready(page)
  await switchTo(page, project)
  await ready(page)
  await send(page, 'a thread with a very long title that will certainly need to be cut short')
  await idle(page)
  await page.keyboard.press('Meta+b')
  const row = page.getByLabel('Sidebar').getByRole('button', { name: /^a thread with/ })
  await row.hover()
  await expect(page.getByRole('button', { name: /^Delete thread/ })).toHaveCSS('opacity', '1')
  const title = (await row.locator('.title').boundingBox())!
  const action = (await page.getByRole('button', { name: /^Delete thread/ }).boundingBox())!
  expect(title.x + title.width).toBeLessThanOrEqual(action.x)
  // Capturing drops the hover; keyboard focus lays the row out the same way.
  await row.focus()
  await shot(page, 'row-focus-long-title')
})

test('mod+enter approves from the focused Reject button', async () => {
  const { page, folder } = await start()
  await ready(page)
  await send(page, 'write the note')
  await expect(page.getByRole('button', { name: 'Reject' })).toBeFocused()
  await page.keyboard.press('Meta+Enter')
  await idle(page)
  expect(readFileSync(join(folder, 'note.txt'), 'utf8')).toBeTruthy()
})

test('the delete dialog keeps the keyboard, closes on Escape, and a delete can be undone', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'hello')
  await idle(page)
  await page.getByRole('button', { name: 'Toggle sidebar' }).click()
  const sidebar = page.getByLabel('Sidebar')
  await sidebar.getByRole('button', { name: 'Delete thread hello' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await shot(page, 'delete-dialog')
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement!.closest('dialog') !== null)).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await sidebar.getByRole('button', { name: 'Delete thread hello' }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(sidebar.getByRole('button', { name: /^hello/ })).toBeHidden()
  await shot(page, 'deleted-with-undo')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(sidebar.getByRole('button', { name: /^hello/ })).toBeVisible()
  await expect(page.getByText('You said: hello')).toBeVisible()
})

test('a dialog is in the middle of the window, with the rest dimmed', async () => {
  running = await launch()
  const { app, page } = running
  await ready(page)
  await send(page, 'hello')
  await idle(page)
  await page.keyboard.press('Meta+b')
  await page.getByRole('button', { name: /^Delete thread/ }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Delete thread?' })
  for (const [width, height] of [[1100, 720], [820, 480]] as const) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setSize(size[0]!, size[1]!), [width, height])
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
    const box = (await dialog.boundingBox())!
    const view = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    expect(box.x + box.width / 2).toBeCloseTo(view.width / 2, 0)
    expect(box.y + box.height / 2).toBeCloseTo(view.height / 2, 0)
  }
  expect(await dialog.evaluate((d) => getComputedStyle(d, '::backdrop').backgroundColor)).toBe('rgba(0, 0, 0, 0.25)')
})

test('the menu bar and row menus run the app’s commands', async () => {
  const { app, page } = await start()
  await ready(page)
  const click = (id: string) => app.evaluate(({ Menu }, at) => Menu.getApplicationMenu()!.getMenuItemById(at)!.click(), id)
  const isEnabled = (id: string) => app.evaluate(({ Menu }, at) => Menu.getApplicationMenu()!.getMenuItemById(at)!.enabled, id)
  await click('sidebar')
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
  await click('sidebar')
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeHidden()
  await expect.poll(() => isEnabled('stop')).toBe(false)
  await send(page, 'hello')
  await idle(page)
  await expect.poll(() => isEnabled('thread.delete')).toBe(true)
  await click('sidebar')
  // Capture the row menu in place of showing it on the real screen.
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function (this: Electron.Menu) { (globalThis as unknown as { popped: Electron.Menu }).popped = this }
  })
  await page.getByLabel('Sidebar').getByRole('button', { name: /^hello/ }).click({ button: 'right' })
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { popped?: Electron.Menu }).popped?.items.map((i) => i.label).filter(Boolean))).toEqual(['Open Thread', 'Delete Thread…'])
  await app.evaluate(() => (globalThis as unknown as { popped: Electron.Menu }).popped.getMenuItemById('row.delete')!.click())
  await expect(page.getByRole('alertdialog')).toBeVisible()
})

test('the sidebar button clears the window buttons and the title', async () => {
  const { app, page } = await start()
  await ready(page)
  const toggle = page.getByRole('button', { name: 'Toggle sidebar' })
  for (const info of [false, true]) {
    if (info) await page.keyboard.press('Meta+j')
    for (const width of [820, 950, 1100]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setSize(w, 600), width)
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
      const button = (await toggle.boundingBox())!
      expect(button.x).toBeGreaterThanOrEqual(78)
      expect((await page.getByRole('heading', { level: 1 }).boundingBox())!.x).toBeGreaterThanOrEqual(button.x + button.width)
    }
  }
})

test('the pane buttons keep their places as panes open and close', async () => {
  running = await launch()
  const { app, page } = running
  const box = async (name: string) => (await page.getByRole('button', { name }).boundingBox())!
  for (const [width, height] of [[1400, 800], [820, 480]] as const) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setSize(size[0]!, size[1]!), [width, height])
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
    for (const key of ['Meta+b', 'Meta+j', 'Meta+b', 'Meta+j']) {
      await page.keyboard.press(key)
      const main = (await page.locator('main').boundingBox())!
      const info = await box('Toggle info pane')
      expect(main.x + main.width - (info.x + info.width)).toBeCloseTo(10, 0)
      const sidebar = await box('Toggle sidebar')
      for (const button of [info, sidebar]) expect(button.y + button.height / 2).toBeCloseTo(24, 0)
      const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!
      expect(title.x + title.width).toBeLessThanOrEqual(info.x)
    }
  }
})

test('both panes at their widest still leave room to work, and are remembered', async () => {
  const { app, page } = await start()
  await ready(page)
  await page.keyboard.press('Meta+b')
  await page.keyboard.press('Meta+j')
  for (const name of ['Resize sidebar', 'Resize info pane']) {
    await page.getByRole('separator', { name }).focus()
    await page.keyboard.press('End')
  }
  await shot(page, 'panes-widest')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(820, 480))
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(820)
  expect((await page.locator('main').boundingBox())!.width).toBeGreaterThanOrEqual(360)
  await expect(page.getByRole('button', { name: 'Send' })).toBeInViewport({ ratio: 1 })
  await shot(page, 'panes-widest-small')
  await page.reload()
  await expect(page.getByRole('separator', { name: 'Resize sidebar' })).toHaveAttribute('aria-valuenow', '320')
})

test('a long command and a long draft in the smallest window still leave Allow clickable', async () => {
  const { app, page } = await start()
  await ready(page)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(820, 480))
  await send(page, 'script')
  const card = page.getByRole('group', { name: 'Permission request' })
  await expect(card).toBeVisible()
  await page.getByLabel('Prompt').fill(Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n'))
  await expect(card.getByText(/Scroll to read all/)).toBeVisible()
  await shot(page, 'approval-long-draft')
  // A real click fails if anything lies over the button.
  await card.getByRole('button', { name: /^(Allow|Yes)/ }).click({ timeout: 3000 })
  await expect(card).toBeHidden()
})

test('a long plan says there is more to read', async () => {
  const { page } = await start()
  await ready(page)
  await send(page, 'longplan')
  await expect(page.getByText('Scroll to read all of it.')).toBeVisible()
  await shot(page, 'long-plan')
})

for (const scheme of ['light', 'dark'] as const) {
  test(`screen: increased contrast, ${scheme}`, async () => {
    const { page } = await start({ scheme })
    await ready(page)
    await page.emulateMedia({ colorScheme: scheme, contrast: 'more' })
    await send(page, 'hello')
    await idle(page)
    await page.keyboard.press('Meta+b')
    await shot(page, `${scheme}-contrast`)
  })
}

test('the built daemon finds the pi launcher', async () => {
  // A stand-in pi on the PATH: the real pi.sh and adapter run, not the fake agent.
  const bin = mkdtempSync(join(tmpdir(), 'planflow-bin-'))
  const ran = join(bin, 'ran')
  writeFileSync(join(bin, 'pi'), `#!/bin/sh\necho "$@" > '${ran}'\nexit 1\n`, { mode: 0o755 })
  await start({ env: { PLANFLOW_AGENT: '', PATH: `${bin}:${process.env['PATH']}` } })
  await expect.poll(() => existsSync(ran)).toBe(true)
  expect(readFileSync(ran, 'utf8')).toContain('gate.ts')
})

/** An extension with a row action, and one that fails as it activates. */
function extensions(root: string): void {
  const write = (name: string, ui: string): void => {
    const folder = join(root, 'home', 'extensions', name)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'ui.tsx'), ui)
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ apiVersion: 1, ui: 'ui.tsx' }))
  }
  write('archive', "export default (app) => app.rowActions.add('thread', { id: 'archive', title: 'Archive', key: 'a', run() {} })")
  write('broken', "export default () => { throw new Error('Could not read its settings.') }")
}

for (const scheme of ['light', 'dark'] as const) {
  test(`screens: extensions, ${scheme}`, async () => {
    const root = mkdtempSync(join(tmpdir(), 'planflow-e2e-'))
    extensions(root)
    const { page, errors } = await start({ root, scheme })
    await ready(page)
    await expect(page.getByRole('alert')).toContainText('Could not read its settings.')
    await shot(page, `${scheme}-extension-failed`)
    await page.getByRole('button', { name: 'Dismiss broken notice' }).click()

    await send(page, 'fix the login bug')
    await expect(page.locator('.agent')).toBeVisible()
    await idle(page)
    await page.keyboard.press('Meta+b')
    const actions = page.getByRole('button', { name: 'Actions for fix the login bug' })
    await page.getByLabel('Sidebar').getByRole('button', { name: /^fix the login bug/ }).focus()
    await page.keyboard.press('Tab')
    await expect(actions).toBeFocused()
    await expect(actions).toHaveCSS('opacity', '1')
    const sidebar = await page.screenshot({ clip: { x: 0, y: 0, width: 220, height: 130 } })
    expect(sidebar).toMatchSnapshot(`${scheme}-extension-row.png`, { maxDiffPixels: 40 })

    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Thread actions' })).toBeVisible()
    await shot(page, `${scheme}-extension-actions`)
    expect(errors).toEqual([])
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test(`screen: terminal, ${scheme}`, async () => {
    // A fixed prompt: a real one would put this machine's name into the picture.
    const { page, errors } = await start({ scheme, env: { PLANFLOW_SHELL: '/bin/sh', PS1: '$ ', BASH_SILENCE_DEPRECATION_WARNING: '1' } })
    await ready(page)
    const panel = page.getByRole('tabpanel', { name: 'Terminal' })
    await expect.poll(async () => { await page.keyboard.press('Control+Backquote'); return panel.isVisible() }).toBe(true)
    await expect(panel.locator('canvas')).toBeVisible()
    // For the shell's first prompt, which a canvas cannot be asked about.
    await page.waitForTimeout(1500)
    await page.keyboard.type("printf 'plain \\033[31mred\\033[0m \\033[32mgreen\\033[0m \\033[1mbold\\033[0m\\n'")
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
    await shot(page, `${scheme}-terminal`)
    expect(errors).toEqual([])
  })
}
