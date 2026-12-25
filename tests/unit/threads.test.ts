import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentCommands, type AgentCommand, type AgentCommands } from '../../src/main/agent'
import { Store } from '../../src/main/store'
import { Threads } from '../../src/main/threads'
import { FAKE, folder } from './support'

const made: { threads: Threads; store: Store }[] = []
afterEach(() => made.splice(0).forEach(({ threads, store }) => { threads.dispose(); store.close() }))

async function app(root = folder(), commands?: AgentCommands) {
  const store = new Store(root)
  const command = commands ?? agentCommands({ ...process.env, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath)
  const changes = vi.fn()
  const threads = new Threads(store, command, root, changes)
  made.push({ threads, store })
  await threads.start()
  return { root, store, threads, changes }
}
type App = Awaited<ReturnType<typeof app>>

const send = (a: App, text: string) => a.threads.active!.prompt(text)
const all = (a: App) => a.threads.state().workspaces.flatMap((w) => w.threads)
const find = (a: App, title: string) => all(a).find((t) => t.title === title)!
const reply = (a: App) => a.threads.state().thread.items.filter((i) => i.kind === 'agent').at(-1)
const project = (name = 'proj') => { const dir = join(folder(), name); mkdirSync(dir); return dir }

describe('threads', () => {
  it('starts with an empty thread in the home workspace, saving nothing', async () => {
    const a = await app()
    expect(existsSync(join(a.root, 'workspace'))).toBe(true)
    const state = a.threads.state()
    expect(state.thread).toMatchObject({ status: 'ready', folder: a.threads.home })
    expect(state.workspaces).toEqual([expect.objectContaining({ name: 'home', home: true, threads: [] })])
    const id = state.activeId
    await a.threads.newThread()
    expect(a.threads.state().activeId).toBe(id)
  })

  it('lists a thread once it has a prompt, and keeps each workspace’s own', async () => {
    const a = await app()
    await send(a, 'at home')
    const dir = project()
    expect(await a.threads.openWorkspace(dir)).toBeNull()
    expect(a.threads.state().thread).toMatchObject({ folder: dir, items: [] })
    await send(a, 'in the project')
    expect(a.threads.state().workspaces.map((w) => [w.name, w.threads.map((t) => t.title)]))
      .toEqual([['home', ['at home']], ['proj', ['in the project']]])
  })

  it('switching back shows the latest thread, and resumes its context', async () => {
    const a = await app()
    await send(a, 'which session')
    const before = (reply(a) as { text: string }).text.split(' ')[1]
    await a.threads.openWorkspace(project())
    await a.threads.openWorkspace(a.threads.home)
    expect(a.threads.state().thread.items[0]).toMatchObject({ text: 'which session' })
    await send(a, 'which session again')
    expect(reply(a)).toMatchObject({ text: `resumed ${before}` })
  })

  it('survives a restart', async () => {
    const a = await app()
    await send(a, 'remember me')
    a.threads.dispose(); a.store.close(); made.pop()
    const b = await app(a.root)
    expect(b.threads.state().thread.items).toEqual([])
    await b.threads.openThread(find(b, 'remember me').id)
    expect(reply(b)).toMatchObject({ text: 'You said: remember me' })
  })

  it('lets a running turn carry on in the background, then lets the agent go', async () => {
    const a = await app()
    const turn = send(a, 'write something')
    await vi.waitFor(() => expect(a.threads.state().thread.permissions).toHaveLength(1))
    const session = a.threads.active!
    const id = a.threads.state().activeId!
    await a.threads.newThread()
    expect(a.threads.state().activeId).not.toBe(id)
    expect(find(a, 'write something')).toMatchObject({ running: true, waiting: true })
    await a.threads.openThread(id)
    expect(a.threads.active).toBe(session)
    await a.threads.newThread()
    await a.threads.openThread(id)
    session.answer(session.state.permissions[0]!.id, 'yes')
    await turn
    expect(existsSync(join(a.threads.home, 'note.txt'))).toBe(true)
  })

  it('saves a turn that finishes while you are elsewhere', async () => {
    const a = await app()
    const turn = send(a, 'slow one')
    const session = a.threads.active!
    await vi.waitFor(() => expect(a.threads.state().thread.items.length).toBeGreaterThan(1))
    await a.threads.newThread()
    await session.stop()
    await turn
    expect(find(a, 'slow one')).toMatchObject({ running: false })
    expect(a.store.load(find(a, 'slow one').id)!.items.at(-1)).toMatchObject({ text: 'Stopped.' })
  })

  it('stops an idle agent when you switch away', async () => {
    const a = await app()
    await send(a, 'idle')
    const session = a.threads.active!
    const dispose = vi.spyOn(session, 'dispose')
    await a.threads.newThread()
    expect(dispose).toHaveBeenCalled()
  })

  it('saves a turn cut off by quitting', async () => {
    const a = await app()
    void send(a, 'slow one')
    await vi.waitFor(() => expect(a.threads.state().thread.items.length).toBeGreaterThan(1))
    a.threads.dispose()
    expect(a.store.load(a.store.list()[0]!.threads[0]!.id)!.items).toHaveLength(2)
  })

  it('reopens a crashed thread with a fresh agent', async () => {
    const a = await app()
    await send(a, 'hello')
    void send(a, 'crash')
    await vi.waitFor(() => expect(a.threads.state().thread.status).toBe('error'))
    await a.threads.openThread(a.threads.state().activeId!)
    expect(a.threads.state().thread).toMatchObject({ status: 'ready', error: null })
    expect(a.threads.state().thread.items).toHaveLength(3)
  })

  it.each([
    ['', 'Enter a folder path.'],
    ['relative/dir', 'Use a full path'],
    ['/no/such/place', 'No such folder'],
  ])('refuses %j and changes nothing', async (input, why) => {
    const a = await app()
    const before = a.threads.state()
    expect(await a.threads.openWorkspace(input)).toContain(why)
    expect(a.threads.state()).toEqual(before)
  })

  it('refuses a file', async () => {
    const a = await app()
    const file = join(folder(), 'f')
    writeFileSync(file, '')
    expect(await a.threads.openWorkspace(file)).toContain('Not a folder')
  })

  it('expands ~ and treats two spellings of a folder as one workspace', async () => {
    const a = await app()
    expect(await a.threads.openWorkspace('~')).toBeNull()
    expect(a.threads.state().thread.folder).toBe(homedir())
    expect(a.threads.state().workspaces[1]!.label).toBe('~')
    const dir = project()
    const link = join(folder(), 'link')
    symlinkSync(dir, link)
    await a.threads.openWorkspace(dir)
    await send(a, 'one')
    const id = a.threads.state().activeId
    await a.threads.openWorkspace(`${link}/`)
    expect(a.threads.state().activeId).toBe(id)
    await a.threads.openWorkspace(a.threads.home)
    await a.threads.openWorkspace(link)
    expect(a.threads.state().workspaces.filter((w) => w.name === 'proj')).toHaveLength(1)
  })

  it('deletes threads, falling back to the next one, then to a new one', async () => {
    const a = await app()
    await send(a, 'first')
    await a.threads.newThread()
    await send(a, 'second')
    await a.threads.removeThread(find(a, 'second').id)
    expect(a.threads.state().thread.items[0]).toMatchObject({ text: 'first' })
    await a.threads.newThread()
    await a.threads.removeThread(find(a, 'first').id)
    expect(all(a)).toEqual([])
    await a.threads.removeThread(a.threads.state().activeId!)
    expect(a.threads.state().thread).toMatchObject({ items: [], status: 'ready' })
  })

  it('removes a workspace without touching its files, but never home', async () => {
    const a = await app()
    const dir = project()
    writeFileSync(join(dir, 'keep.txt'), 'x')
    await a.threads.openWorkspace(dir)
    await send(a, 'there')
    await a.threads.removeWorkspace(a.threads.home)
    expect(a.threads.state().workspaces).toHaveLength(2)
    await a.threads.removeWorkspace(dir)
    expect(a.threads.state().workspaces).toHaveLength(1)
    expect(a.threads.state().thread.folder).toBe(a.threads.home)
    expect(existsSync(join(dir, 'keep.txt'))).toBe(true)
  })

  it('removes a background workspace without leaving the current thread', async () => {
    const a = await app()
    const dir = project()
    await a.threads.openWorkspace(dir)
    void send(a, 'slow there')
    await a.threads.openWorkspace(a.threads.home)
    const id = a.threads.state().activeId
    await a.threads.removeWorkspace(dir)
    expect(a.threads.state().activeId).toBe(id)
    expect(all(a)).toEqual([])
    await a.threads.openThread('gone')
    expect(a.threads.state().activeId).toBe(id)
  })
})

describe('an agent per thread', () => {
  /** Two fake agents that can tell you which one they are. */
  const tagged = () => {
    const made = agentCommands({ ...process.env, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath)
    return Object.fromEntries((Object.entries(made) as [string, AgentCommand][]).map(([tag, c]) => [tag, { ...c, env: { ...c.env, FAKE_TAG: tag } }])) as unknown as AgentCommands
  }
  const said = async (a: App) => { await send(a, 'which agent'); return (reply(a) as { text: string }).text }

  it('uses pi unless asked, and keeps a thread’s agent across a restart', async () => {
    const root = folder()
    const first = await app(root, tagged())
    expect(first.threads.state().agent).toBe('pi')
    expect(await said(first)).toBe('pi')
    await first.threads.newThread('claude')
    expect(first.threads.state().agent).toBe('claude')
    await send(first, 'hello from the other one')
    first.threads.dispose()

    const second = await app(root, tagged())
    await second.threads.openThread(find(second, 'hello from the other one').id)
    expect(second.threads.state().agent).toBe('claude')
    expect(await said(second)).toBe('claude')
  })

  it('swaps the agent of an untouched thread, and New thread goes back to pi', async () => {
    const a = await app(folder(), tagged())
    const first = a.threads.state().activeId
    await a.threads.newThread('claude')
    // The same thread, so the composer keeps its draft.
    expect(a.threads.state()).toMatchObject({ activeId: first, agent: 'claude' })
    const claude = a.threads.state().activeId
    await a.threads.newThread('claude')
    expect(a.threads.state().activeId).toBe(claude)
    await a.threads.newThread()
    expect(a.threads.state().agent).toBe('pi')
    expect(all(a)).toEqual([])
  })
})

describe('the chosen model', () => {
  const model = (a: App) => a.threads.state().thread.settings.model?.current

  it('carries to new threads of the same agent, and is listed as recent', async () => {
    const a = await app()
    expect(await a.threads.setOption('model', 'zoo/animal-1')).toBeNull()
    expect(await a.threads.setOption('model', 'acme/deep')).toBeNull()
    expect(await a.threads.setOption('thinking', 'max')).toBeNull()
    expect(a.threads.state().recent).toEqual(['acme/deep', 'zoo/animal-1'])
    await send(a, 'one')
    await a.threads.newThread()
    expect(model(a)).toBe('acme/deep')
    expect(a.threads.state().thread.settings.thinking?.current).toBe('max')
    await a.threads.newThread('claude')
    expect(model(a)).toBe('acme/swift')
    expect(a.threads.state().recent).toEqual([])
  })

  it('stays with its thread across a restart, whatever was picked since', async () => {
    const a = await app()
    await a.threads.setOption('model', 'zoo/animal-2')
    await send(a, 'keeps animal two')
    await a.threads.newThread()
    await a.threads.setOption('model', 'zoo/animal-3')
    a.threads.dispose(); a.store.close(); made.pop()

    const b = await app(a.root)
    expect(model(b)).toBe('zoo/animal-3') // the new thread
    await b.threads.openThread(find(b, 'keeps animal two').id)
    expect(model(b)).toBe('zoo/animal-2')
    await send(b, 'which model')
    expect(reply(b)).toMatchObject({ text: 'zoo/animal-2 medium' })
  })

  it('is kept when a used thread changes model without another turn', async () => {
    const a = await app()
    await send(a, 'first')
    await a.threads.setOption('model', 'zoo/animal-4')
    expect(a.store.load(find(a, 'first').id)!.chosen).toEqual({ model: 'zoo/animal-4', thinking: 'medium' })
  })

  it('remembers nothing from a switch that failed', async () => {
    const a = await app()
    expect(await a.threads.setOption('model', 'cloud/broken')).toMatch(/Could not switch/)
    expect(a.store.lastChoice('pi')).toEqual({ model: undefined, thinking: undefined })
    expect(all(a)).toEqual([])
  })

  it('keeps only the last three', async () => {
    const a = await app()
    for (const n of [1, 2, 3, 4, 2]) await a.threads.setOption('model', `zoo/animal-${n}`)
    expect(a.threads.state().recent).toEqual(['zoo/animal-2', 'zoo/animal-4', 'zoo/animal-3'])
  })
})

describe('undoing a delete', () => {
  it('brings back a thread deleted mid-turn with what it had said, even after its workspace went', async () => {
    const a = await app()
    const dir = project()
    await a.threads.openWorkspace(dir)
    const turn = send(a, 'slow one')
    await vi.waitFor(() => expect(reply(a)).toBeTruthy())
    const id = a.threads.state().activeId!
    await a.threads.removeThread(id)
    await turn
    expect(a.threads.state().deleted).toEqual({ id, title: 'slow one' })
    await a.threads.removeWorkspace(dir)
    await a.threads.restoreThread()
    const state = a.threads.state()
    expect([state.activeId, state.deleted, state.thread.folder]).toEqual([id, null, dir])
    expect(state.thread.items.map((i) => i.kind)).toContain('agent')
    await a.threads.restoreThread()
    expect(a.threads.state().activeId).toBe(id)
  })
})
