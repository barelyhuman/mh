// Extensions through the built app, driven only by files in the extensions folder
// and by the window. No model is called: loading does not depend on one.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launch, stopDaemons, type Running } from '../tests/e2e/launch'

let root: string
let log: string
let running: Running | null = null

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'planflow-eval-ext-'))
  log = join(root, 'ran.log')
})
afterEach(async () => {
  await running?.app.close()
  running = null
  await stopDaemons()
})

const folder = (name: string) => join(root, 'home', 'extensions', name)

/** Writes, or saves over, one extension. */
function extension(name: string, files: { ui?: string; main?: string }, manifest: object = {}): void {
  mkdirSync(folder(name), { recursive: true })
  const entries = { ...(files.ui !== undefined && { ui: 'ui.tsx' }), ...(files.main !== undefined && { main: 'main.ts' }) }
  if (files.ui !== undefined) writeFileSync(join(folder(name), 'ui.tsx'), files.ui)
  if (files.main !== undefined) writeFileSync(join(folder(name), 'main.ts'), files.main)
  writeFileSync(join(folder(name), 'package.json'), JSON.stringify({ name, apiVersion: 1, ...entries, ...manifest }))
}

/** The Node side of the fixtures: what ran is written where the eval can read it. */
const recorder = () => `
  import { appendFileSync } from 'node:fs'
  import type { PlanFlowMain } from 'planflow'
  export default function activate(app: PlanFlowMain) {
    app.handle('record', (line: string) => { appendFileSync(${JSON.stringify(log)}, line + '\\n'); return line.length })
  }`

/** An extension with one command that records `says`. */
const command = (name: string, title: string, says: string, key?: string) => extension(name, {
  main: recorder(),
  ui: `
    import type { PlanFlow } from 'planflow'
    export default function activate(app: PlanFlow) {
      app.commands.add({ id: 'go', title: ${JSON.stringify(title)}, ${key ? `key: '${key}',` : ''} run: () => app.main.call('record', ${JSON.stringify(says)}) })
    }`,
})

const ran = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])
const expectRan = (lines: string[]) => expect.poll(ran, { timeout: 10_000 }).toEqual(lines)

async function start(args?: string[]): Promise<Page> {
  running = await launch({ root, args })
  await running.page.getByText('What should we work on?').waitFor()
  return running.page
}

/** The titles ⌘K offers for a search. */
async function offered(page: Page, query: string): Promise<string[]> {
  await page.keyboard.press('Meta+k')
  await page.getByRole('combobox', { name: 'Command' }).fill(query)
  // Every loaded extension can also be turned off; only turning one on is of interest here.
  const titles = (await page.getByRole('option').locator('span').allInnerTexts()).filter((t) => !t.startsWith('Disable extension:'))
  await page.keyboard.press('Escape')
  return titles
}
const expectOffered = (page: Page, query: string, titles: string[]) => expect.poll(() => offered(page, query), { timeout: 10_000 }).toEqual(titles)

async function run(page: Page, title: string): Promise<void> {
  await expectOffered(page, title, [title])
  await page.keyboard.press('Meta+k')
  await page.getByRole('combobox', { name: 'Command' }).fill(title)
  await page.keyboard.press('Enter')
}

async function send(page: Page, text: string): Promise<void> {
  await page.getByLabel('Prompt').fill(text)
  await expect.poll(() => page.getByRole('button', { name: /^Send/ }).isEnabled()).toBe(true)
  await page.getByLabel('Prompt').press('Enter')
}

const notice = (page: Page, name: string) => page.getByRole('alert').filter({ hasText: name })

describe('a working extension', () => {
  it('adds a command to the palette, run from there and by its key', async () => {
    command('hello', 'Say hello', 'hello', 'mod+shift+h')
    const page = await start()
    await run(page, 'Say hello')
    await expectRan(['hello'])
    await page.keyboard.press('Meta+Shift+h')
    await expectRan(['hello', 'hello'])
  })

  it('gives a command the thread on screen', async () => {
    extension('copy', {
      main: recorder(),
      ui: `
        export default function activate(app) {
          app.commands.add({ id: 'last', title: 'Record last reply', run: ({ thread }) =>
            app.main.call('record', thread.items.filter((i) => i.kind === 'agent').at(-1).text) })
        }`,
    })
    const page = await start()
    await send(page, 'ping')
    await page.getByText('You said: ping').waitFor()
    await run(page, 'Record last reply')
    await expectRan(['You said: ping'])
  })

  it('adds an action to thread rows, run on that row, by pointer and by key', async () => {
    extension('archive', {
      main: recorder(),
      ui: `
        export default function activate(app) {
          app.rowActions.add('thread', { id: 'archive', title: 'Archive', key: 'a', run: (thread) => app.main.call('record', thread.title) })
        }`,
    })
    const page = await start()
    await send(page, 'first thread')
    await page.getByText('You said: first thread').waitFor()
    await page.keyboard.press('Meta+n')
    await send(page, 'second thread')
    await page.getByText('You said: second thread').waitFor()
    await page.keyboard.press('Meta+b')

    // Not the thread on screen: the row decides.
    await page.getByRole('button', { name: 'Actions for first thread' }).click()
    await page.getByRole('option', { name: 'Archive' }).click()
    await expectRan(['first thread'])

    await page.getByLabel('Sidebar').getByRole('button', { name: /^first thread/ }).focus()
    await page.keyboard.press('a')
    await expectRan(['first thread', 'first thread'])

    // The same letter typed into the prompt is only a letter.
    await page.getByLabel('Prompt').focus()
    await page.keyboard.press('a')
    expect(await page.getByLabel('Prompt').inputValue()).toBe('a')
    await expectRan(['first thread', 'first thread'])
  })

  it('returns what its Node side answers', async () => {
    extension('length', {
      main: recorder(),
      ui: `
        export default function activate(app) {
          app.commands.add({ id: 'len', title: 'Measure', run: async () => {
            const length = await app.main.call('record', 'four')
            await app.main.call('record', 'was ' + length)
          } })
        }`,
    })
    const page = await start()
    await run(page, 'Measure')
    await expectRan(['four', 'was 4'])
  })
})

describe('live reload', () => {
  it('loads what is added, swaps what is saved and drops what is deleted', async () => {
    command('steady', 'Steady', 'steady')
    const page = await start()
    command('hello', 'Say hello', 'one')
    await run(page, 'Say hello')
    await expectRan(['one'])

    command('hello', 'Say goodbye', 'two')
    await expectOffered(page, 'say', ['Say goodbye'])
    await run(page, 'Say goodbye')
    await expectRan(['one', 'two'])
    await run(page, 'Steady')
    await expectRan(['one', 'two', 'steady'])

    rmSync(folder('hello'), { recursive: true })
    await expectOffered(page, 'say', [])
    await expectOffered(page, 'steady', ['Steady'])
  })

  it('leaves a running turn alone', async () => {
    command('hello', 'Say hello', 'one')
    const page = await start()
    await send(page, 'slow')
    await page.getByText('Working on it.').waitFor()
    command('hello', 'Say goodbye', 'two')
    await expectOffered(page, 'say', ['Say goodbye'])
    expect(await page.getByRole('button', { name: 'Stop' }).isVisible()).toBe(true)
  })
})

describe('a broken extension is named, and the app carries on', () => {
  const broken: [string, () => void][] = [
    ['does not compile', () => extension('broken', { ui: 'export default (' })],
    ['throws while activating', () => extension('broken', {
      ui: `export default (app) => { app.commands.add({ id: 'x', title: 'Half done', run() {} }); throw new Error('no') }`,
    })],
    ['has a Node side that throws', () => extension('broken', { main: `export default () => { throw new Error('no') }` })],
    ['was written for another API', () => extension('broken', { ui: 'export default () => {}' }, { apiVersion: 99 })],
  ]

  it.each(broken)('one that %s', async (_case, write) => {
    command('steady', 'Steady', 'steady')
    write()
    const page = await start()
    await notice(page, 'broken').waitFor({ timeout: 10_000 })
    await expectOffered(page, 'half done', [])
    await run(page, 'Steady')
    await expectRan(['steady'])
  })

  it.each([
    ['throws', `() => { throw new Error('boom') }`],
    ['rejects', `async () => { throw new Error('boom') }`],
    ['calls a handler that is not there', `() => app.main.call('nothing')`],
    ['takes its Node side down', `() => app.main.call('exit')`],
  ])('a command that %s', async (_case, body) => {
    extension('broken', {
      main: `export default (app) => app.handle('exit', () => process.exit(1))`,
      ui: `export default (app) => app.commands.add({ id: 'x', title: 'Break', run: ${body} })`,
    })
    const page = await start()
    await run(page, 'Break')
    await notice(page, 'broken').waitFor({ timeout: 10_000 })
    await send(page, 'still here')
    await page.getByText('You said: still here').waitFor()
  })

  it('until it is disabled, which a relaunch remembers, or enabled again', async () => {
    extension('broken', { ui: `export default (app) => app.commands.add({ id: 'x', title: 'Break', run: () => { throw new Error('boom') } })` })
    let page = await start()
    await run(page, 'Break')
    await notice(page, 'broken').getByRole('button', { name: 'Disable' }).click()
    await expectOffered(page, 'break', [])

    await running!.app.close()
    page = await start()
    await expectOffered(page, 'broken', ['Enable extension: broken'])
    await expectOffered(page, 'break', [])
    await run(page, 'Enable extension: broken')
    await expectOffered(page, 'break', ['Break'])
  })
})

describe('built-ins win', () => {
  it('keeps a taken key, and says which command went without', async () => {
    command('greedy', 'Greedy', 'greedy', 'mod+k')
    const page = await start()
    await notice(page, 'greedy').waitFor({ timeout: 10_000 })
    await page.keyboard.press('Meta+k')
    await page.getByRole('dialog', { name: 'Commands' }).waitFor()
    await page.keyboard.press('Escape')
    expect(ran()).toEqual([])
    await run(page, 'Greedy')
    await expectRan(['greedy'])
  })

  it('keeps escape while there is nothing to stop', async () => {
    command('greedy', 'Greedy', 'greedy', 'escape')
    const page = await start()
    await notice(page, 'greedy').waitFor({ timeout: 10_000 })
    await page.getByLabel('Prompt').press('Escape')
    await run(page, 'Greedy')
    await expectRan(['greedy'])
  })
})

describe('safe mode', () => {
  it('loads none', async () => {
    command('hello', 'Say hello', 'hello')
    const page = await start(['--safe-mode'])
    await page.getByText('Safe mode').waitFor()
    // Long enough for a load that should not happen.
    await page.waitForTimeout(1000)
    await expectOffered(page, 'say', [])
  })
})
