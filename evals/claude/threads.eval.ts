// Behaviour evals against real Claude. Graded on what happened on disk and in
// the thread, not on the model's wording.
// Saved threads and workspaces.
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentCommands } from '../../src/main/agent'
import { Store } from '../../src/main/store'
import { Threads } from '../../src/main/threads'
import type { Permission } from '../../src/shared/thread'

const pick = (p: Permission, choice: 'allow' | 'reject') => p.options.find((o) => o.kind === `${choice}_once`)!.id

describe('workspaces and saved threads', () => {
  const launchThreads = async (root: string) => {
    const store = new Store(root)
    const threads = new Threads(store, agentCommands(process.env, process.execPath), root, () => {})
    await threads.newThread('claude')
    return { store, threads, quit: () => { threads.dispose(); store.close() } }
  }

  it('remembers a code word after a restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-home-'))
    const first = await launchThreads(root)
    await first.threads.active!.prompt('The code word is heron. Reply only: noted.')
    first.quit()

    const second = await launchThreads(root)
    try {
      await second.threads.openThread(second.store.list()[0]!.threads[0]!.id)
      await second.threads.active!.prompt('What is the code word? Reply with just the word.')
      const state = second.threads.state().thread
      expect(state.items.some((i) => i.kind === 'notice')).toBe(false)
      expect(state.items.at(-1)).toMatchObject({ kind: 'agent', text: expect.stringMatching(/heron/i) })
    } finally {
      second.quit()
    }
  })

  it('switches model, keeps asking first, keeps it over a restart, and leaves your settings alone', async () => {
    const file = join(homedir(), '.claude', 'settings.json')
    const settings = () => (existsSync(file) ? readFileSync(file, 'utf8') : null)
    const before = settings()
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-home-'))
    const first = await launchThreads(root)
    // A level first, on a model that has levels, so that it too is inside the settings comparison.
    expect(await first.threads.setOption('model', 'sonnet')).toBeNull()
    expect(await first.threads.setOption('thinking', 'low')).toBeNull()
    expect(first.threads.state().thread.settings.thinking!.current).toBe('low')
    expect(await first.threads.setOption('model', 'haiku')).toBeNull()
    expect(first.threads.state().thread.mode).toBe('default')
    await first.threads.active!.prompt('Which Claude model are you? Reply with the family name only: Opus, Sonnet, Haiku or Fable.')
    expect(first.threads.state().thread.items.at(-1)).toMatchObject({ text: expect.stringMatching(/haiku/i) })
    first.quit()

    const second = await launchThreads(root)
    try {
      expect(second.threads.state().thread.settings.model!.current).toBe('haiku') // a new thread
      await second.threads.openThread(second.store.list()[0]!.threads[0]!.id)
      expect(second.threads.state().thread).toMatchObject({ mode: 'default', settings: { model: { current: 'haiku' } } })
    } finally {
      second.quit()
    }
    expect(settings()).toBe(before)
  })

  it('works in whichever workspace you switch to', async () => {
    const app = await launchThreads(mkdtempSync(join(tmpdir(), 'planflow-eval-home-')))
    const project = mkdtempSync(join(tmpdir(), 'planflow-eval-project-'))
    try {
      expect(await app.threads.openWorkspace(project)).toBeNull()
      // A new folder starts on the default agent.
      await app.threads.newThread('claude')
      const active = app.threads.active!
      const turn = active.prompt('Use the Write tool to create here.txt in the current directory containing: yes')
      while (!active.state.permissions.length && active.state.status === 'running') await new Promise((r) => setTimeout(r, 100))
      const permission = active.state.permissions[0]!
      active.answer(permission.id, pick(permission, 'allow'))
      await turn
      expect(readdirSync(project)).toContain('here.txt')
      expect(readdirSync(app.threads.home)).toEqual([])
    } finally {
      app.quit()
    }
  })
})
