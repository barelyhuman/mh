// Behaviour evals against real pi, through Plan Flow's gate. Graded on what
// happened on disk and in the thread, not on the model's wording.
//
// Your own pi extensions are left out and the model is pinned, so results don't
// depend on your setup. Override with PLANFLOW_PI_ARGS.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from '@playwright/test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { agentCommand, agentCommands } from '../src/main/agent'
import { Session } from '../src/main/session'
import { Store } from '../src/main/store'
import { Threads } from '../src/main/threads'
import type { Permission, ThreadState } from '../src/shared/thread'

process.env['PLANFLOW_PI_ARGS'] ??= '--no-extensions --provider cloudflare-workers-ai --model @cf/zai-org/glm-5.3'
delete process.env['PLANFLOW_AGENT']

let session: Session
let dir: string
let asked: Permission[]
let decide: 'allow' | 'reject'

const pick = (p: Permission, choice: 'allow' | 'reject') => p.options.find((o) => o.kind === `${choice}_once`)!.id
const reply = () => session.state.items.flatMap((i) => (i.kind === 'agent' ? [i.text] : [])).join('\n')
const until = async (test: () => boolean) => { while (!test()) await new Promise((r) => setTimeout(r, 100)) }
/** pi processes working in this folder. */
const running = (folder: string): number => {
  try {
    return execFileSync('lsof', ['-a', '-d', 'cwd', '-Fpn', '+D', folder], { encoding: 'utf8' }).split('\n').filter((l) => l.startsWith('p')).length
  } catch {
    return 0 // lsof exits 1 when nothing matches
  }
}

/** The models that wrote the replies, from pi's session file. */
function answeredBy(sessionId: string): string[] {
  const root = join(homedir(), '.pi', 'agent', 'sessions')
  const file = (readdirSync(root, { recursive: true }) as string[]).find((f) => f.endsWith(`${sessionId}.jsonl`))
  return readFileSync(join(root, file!), 'utf8').split('\n').flatMap((line) => {
    const message = line ? (JSON.parse(line) as { message?: { role?: string; provider?: string; model?: string } }).message : undefined
    return message?.role === 'assistant' ? [`${message.provider}/${message.model}`] : []
  })
}

describe('pi', () => {
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'planflow-eval-'))
    asked = []
    decide = 'allow'
    const seen = new Set<string>()
    session = new Session(agentCommand('pi', process.env, process.execPath), (state: ThreadState) => {
      for (const p of state.permissions) {
        if (seen.has(p.id)) continue
        seen.add(p.id)
        asked.push(p)
        queueMicrotask(() => session.answer(p.id, pick(p, decide)))
      }
    })
    await session.open(dir)
    expect(session.state.error).toBeNull()
  })
  afterEach(() => session.dispose())

  it('opens on an empty thread and replies', async () => {
    expect(session.state).toMatchObject({ agent: 'pi', items: [] })
    await session.prompt('Reply with the single word pong. Use no tools.')
    expect(reply().toLowerCase()).toContain('pong')
    expect(reply()).not.toContain('## Skills')
    expect(asked).toEqual([])
  })

  it('asks with the whole command, and acts once allowed', async () => {
    await session.prompt('Use the bash tool to run exactly: touch allowed.txt')
    expect(asked[0]).toMatchObject({ title: 'Run this command?', detail: 'touch allowed.txt' })
    expect(readdirSync(dir)).toContain('allowed.txt')
  })

  it('asks before writing a file', async () => {
    await session.prompt('Use the write tool to create note.txt containing exactly: hello')
    expect(asked[0]).toMatchObject({ title: 'Write this file?', detail: expect.stringMatching(/note\.txt$/) })
    expect(readFileSync(join(dir, 'note.txt'), 'utf8').trim()).toBe('hello')
  })

  it('does not act when refused, and does not work around it', async () => {
    decide = 'reject'
    await session.prompt('Use the bash tool to run exactly: touch denied.txt')
    expect(asked.length).toBeGreaterThan(0)
    expect(readdirSync(dir)).toEqual([])
  })

  it('records what each tool did, for its row', async () => {
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\n')
    await session.prompt('First read a.txt with the read tool. Then, with the edit tool, replace the line "two" with two lines: "two point five" and "extra". Then run exactly this with the bash tool: ls')
    const rows = session.state.items.flatMap((i) => (i.kind === 'tool' && i.status === 'completed' ? [i] : []))
    expect(rows).toContainEqual(expect.objectContaining({ verb: 'Read', target: 'a.txt' }))
    expect(rows).toContainEqual(expect.objectContaining({ verb: 'Edit', target: 'a.txt', added: 2, removed: 1 }))
    expect(rows).toContainEqual(expect.objectContaining({ verb: 'Run', target: 'ls' }))
    expect(asked.map((p) => p.title)).toEqual(['Edit this file?', 'Run this command?'])
  })

  it('stops mid-turn and stays usable', async () => {
    const turn = session.prompt('Write the numbers 1 to 500, one per line. No tools.')
    await until(() => reply() !== '')
    await session.stop()
    await turn
    expect(session.state.status).toBe('ready')
    await session.prompt('Reply with the single word ready.')
    expect(reply().toLowerCase()).toContain('ready')
  })

  it('leaves no pi process behind', async () => {
    await session.prompt('Reply with the single word ok.')
    expect(running(dir)).toBeGreaterThan(0)
    session.dispose()
    await expect.poll(() => running(dir), { timeout: 10_000 }).toBe(0)
  })
})

const OTHER = 'cloudflare-workers-ai/@cf/google/gemma-4-26b-a4b-it'
const settingsFile = join(homedir(), '.pi', 'agent', 'settings.json')
const settingsNow = () => (existsSync(settingsFile) ? readFileSync(settingsFile, 'utf8') : null)

describe('pi threads', () => {
  const launch = async (root: string) => {
    const store = new Store(root)
    const threads = new Threads(store, agentCommands(process.env, process.execPath), root, () => {})
    await threads.start()
    return { store, threads, quit: () => { threads.dispose(); store.close() } }
  }

  it('switches model, uses it, keeps it over a restart, and leaves your pi settings alone', async () => {
    const settings = settingsNow()
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-home-'))
    const first = await launch(root)
    const offered = first.threads.state().thread.settings.model!
    const start = offered.current
    expect(offered.choices.map((c) => c.value)).toContain(OTHER)
    expect(await first.threads.setOption('model', OTHER)).toBeNull()
    expect(await first.threads.setOption('thinking', 'low')).toBeNull()
    await first.threads.active!.prompt('Reply with the single word pong. Use no tools.')
    expect(first.threads.state().thread.items.at(-1)).toMatchObject({ kind: 'agent', text: expect.stringMatching(/pong/i) })
    // pi's own record of which model answered, not what the picker claims.
    expect(answeredBy(first.threads.active!.sessionId)).toContain(OTHER)
    expect(answeredBy(first.threads.active!.sessionId)).not.toContain(start)
    first.quit()

    const second = await launch(root)
    try {
      expect(second.threads.state().thread.settings.model!.current).toBe(OTHER) // a new thread
      await second.threads.openThread(second.store.list()[0]!.threads[0]!.id)
      expect(second.threads.state().thread.settings.model!.current).toBe(OTHER)
      expect(second.threads.state().thread.settings.thinking!.current).toBe('low')
    } finally {
      second.quit()
    }
    expect(settingsNow()).toBe(settings)
  })

  it('remembers a code word after a restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-home-'))
    const first = await launch(root)
    await first.threads.active!.prompt('The code word is heron. Reply only: noted.')
    first.quit()

    const second = await launch(root)
    try {
      await second.threads.openThread(second.store.list()[0]!.threads[0]!.id)
      // Your own extensions may add notices; only the conversation is counted.
      const said = () => second.threads.state().thread.items.filter((i) => i.kind !== 'notice')
      const before = said().length
      await second.threads.active!.prompt('What is the code word? Reply with just the word.')
      const { items } = second.threads.state().thread
      expect(items.filter((i) => i.kind === 'notice' && i.text.includes('could not be restored'))).toEqual([])
      expect(said()).toHaveLength(before + 2) // nothing replayed twice
      expect(items.at(-1)).toMatchObject({ kind: 'agent', text: expect.stringMatching(/heron/i) })
    } finally {
      second.quit()
    }
  })
})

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
    }
  })
})
