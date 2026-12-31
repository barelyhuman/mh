// Behaviour evals against real pi, through Plan Flow's gate. Graded on what
// happened on disk and in the thread, not on the model's wording.
// Saved threads: the model picked and the conversation, over a restart.
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentCommands } from '../../src/main/agent'
import { Store } from '../../src/main/store'
import { Threads } from '../../src/main/threads'
import './env'

/** The models that wrote the replies, from pi's session file. */
function answeredBy(sessionId: string): string[] {
  const root = join(homedir(), '.pi', 'agent', 'sessions')
  const file = (readdirSync(root, { recursive: true }) as string[]).find((f) => f.endsWith(`${sessionId}.jsonl`))
  return readFileSync(join(root, file!), 'utf8').split('\n').flatMap((line) => {
    const message = line ? (JSON.parse(line) as { message?: { role?: string; provider?: string; model?: string } }).message : undefined
    return message?.role === 'assistant' ? [`${message.provider}/${message.model}`] : []
  })
}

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

  it('answers from the part of a conversation moved into a side chat, leaving the parent whole', async () => {
    const root = mkdtempSync(join(tmpdir(), 'planflow-eval-home-'))
    const app = await launch(root)
    try {
      await app.threads.active!.prompt('The code word is otter. Reply only: noted.')
      const parentId = app.threads.state().activeId!
      const selected = app.threads.state().thread.items
        .flatMap((item) => item.kind === 'user' || item.kind === 'agent' ? [{ kind: item.kind, text: item.text }] : [])
      await app.threads.sideChat(selected)
      expect(app.threads.state().activeId).toBe(parentId)
      expect(app.threads.state().sideChat).not.toBeNull()
      await app.threads.side!.prompt('What is the code word? Reply with just the word.')
      expect(app.threads.state().sideChat!.thread.items.at(-1)).toMatchObject({ kind: 'agent', text: expect.stringMatching(/otter/i) })

      await app.threads.active!.prompt('What is the code word? Reply with just the word.')
      expect(app.threads.state().thread.items.at(-1)).toMatchObject({ kind: 'agent', text: expect.stringMatching(/otter/i) })
    } finally {
      app.quit()
    }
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
