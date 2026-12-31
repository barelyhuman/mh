import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentCommands, type AgentCommand, type AgentCommands } from '../../src/main/agent'
import { Store } from '../../src/main/store'
import { Threads, type ThreadOptions } from '../../src/main/threads'
import { FAKE, folder } from './support'

const made: { threads: Threads; store: Store }[] = []
afterEach(() => made.splice(0).forEach(({ threads, store }) => { threads.dispose(); store.close() }))

async function app(root = folder(), commands?: AgentCommands, options?: ThreadOptions) {
  const store = new Store(root)
  const command = commands ?? agentCommands({ ...process.env, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath)
  const changes = vi.fn()
  const threads = new Threads(store, command, root, changes, options)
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

  it('starts a thread in the workspace named, and nowhere unlisted', async () => {
    const a = await app()
    const dir = project()
    await a.threads.openWorkspace(dir)
    await send(a, 'in the project')
    await a.threads.newThread(undefined, a.threads.home)
    expect(a.threads.state().thread).toMatchObject({ folder: a.threads.home, items: [] })
    const untouched = a.threads.state().activeId
    // An empty thread moves over, so what is typed for it stays.
    await a.threads.newThread(undefined, dir)
    expect(a.threads.state()).toMatchObject({ activeId: untouched, thread: { folder: dir, items: [] } })
    await a.threads.newThread(undefined, '/')
    expect(a.threads.state().thread.folder).toBe(dir)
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

  it('switching back shows the latest thread, with its agent still warm', async () => {
    const a = await app()
    await send(a, 'which session')
    const before = (reply(a) as { text: string }).text.split(' ')[1]
    await a.threads.openWorkspace(project())
    await a.threads.openWorkspace(a.threads.home)
    expect(a.threads.state().thread.items[0]).toMatchObject({ text: 'which session' })
    await send(a, 'which session again')
    expect(reply(a)).toMatchObject({ text: `new ${before}` })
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

  it('lets a running turn carry on in the background', async () => {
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

  it('keeps a used agent warm when you switch away, back in the asking mode', async () => {
    const a = await app()
    await send(a, 'which session')
    const session = a.threads.active!
    const id = a.threads.state().activeId!
    const dispose = vi.spyOn(session, 'dispose')
    await session.setMode('plan')
    await a.threads.newThread()
    await a.threads.openThread(id)
    expect(dispose).not.toHaveBeenCalled()
    expect(a.threads.active).toBe(session)
    await vi.waitFor(() => expect(session.state.mode).toBe('default'))
  })

  it('shows what waits for you to a window that has just appeared, else a fresh thread', async () => {
    const a = await app()
    await send(a, 'done already')
    const used = a.threads.state().activeId
    await a.threads.attach()
    expect(a.threads.state()).not.toMatchObject({ activeId: used })
    expect(a.threads.state().thread.items).toEqual([])
    expect(a.threads.busy).toBe(false)

    void send(a, 'write something')
    await vi.waitFor(() => expect(a.threads.state().thread.permissions).toHaveLength(1))
    const waiting = a.threads.state().activeId
    await a.threads.newThread()
    expect(a.threads.busy).toBe(true)
    await a.threads.attach()
    expect(a.threads.state().activeId).toBe(waiting)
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

describe('the model list while an agent starts', () => {
  const env = (extra: Record<string, string>) => agentCommands({ ...process.env, ...extra, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath)
  /** A first run that fills the cache, then a slow one that reads it. */
  async function cached(extra: Record<string, string> = {}) {
    const root = folder()
    const first = await app(root)
    await send(first, 'saved thread')
    first.threads.dispose(); first.store.close(); made.pop()
    const store = new Store(root)
    const threads = new Threads(store, env({ FAKE_SLOW: '300', ...extra }), root, () => {})
    made.push({ threads, store })
    const started = threads.start()
    return { root, store, threads, started }
  }
  const settings = (a: { threads: Threads }) => a.threads.state().thread.settings

  it('is the one offered last time', async () => {
    const a = await cached()
    expect(a.threads.state().thread.status).toBe('starting')
    expect(settings(a).model!.choices.length).toBeGreaterThan(30)
    expect(settings(a).model!.current).toBe('acme/swift')
    await a.started
    expect(a.threads.state().thread.status).toBe('ready')
  })

  it('takes a pick made before the agent is ready, and hides levels it does not know', async () => {
    const a = await cached()
    const picked = a.threads.setOption('model', 'acme/deep')
    expect(settings(a).model!.current).toBe('acme/deep')
    expect(settings(a).thinking).toBeNull()
    expect(await picked).toBeNull()
    expect(a.threads.state().thread).toMatchObject({ status: 'ready' })
    expect(settings(a).model!.current).toBe('acme/deep')
    await a.threads.active!.prompt('which model')
    expect(a.threads.state().thread.items.at(-1)).toMatchObject({ text: 'acme/deep high' })
    expect(a.store.lastChoice('pi').model).toBe('acme/deep')
  })

  it('takes a level picked before the agent is ready', async () => {
    const a = await cached()
    expect(await a.threads.setOption('thinking', 'low')).toBeNull()
    expect(settings(a).thinking!.current).toBe('low')
  })

  it('says when the picked model has gone, or will not switch', async () => {
    const gone = await cached({ FAKE_WITHOUT: 'acme/deep' })
    expect(await gone.threads.setOption('model', 'acme/deep')).toBe('That choice is no longer offered.')
    const broken = await cached()
    expect(await broken.threads.setOption('model', 'cloud/broken')).toBe('Could not switch: No API key for cloud')
    expect(await broken.threads.setOption('model', 'nothing')).toBe('That choice is no longer offered.')
  })

  it('leaves a thread deleted while its pick was waiting deleted', async () => {
    const a = await cached()
    await a.started
    const id = a.store.list()[0]!.threads[0]!.id
    void a.threads.openThread(id)
    const picked = a.threads.setOption('model', 'acme/deep')
    await a.threads.removeThread(id)
    await picked
    expect(a.store.load(id)).toBeNull()
    await a.threads.restoreThread()
    expect(a.store.load(id)).not.toBeNull()
  })

  it('never saves a remembered model over a thread’s own', async () => {
    const a = await cached({ FAKE_BOOT_FAIL: '1' })
    await a.started
    const id = a.store.list()[0]!.threads[0]!.id
    const before = a.store.load(id)!.chosen
    a.store.remember('pi', 'model', 'acme/deep')
    a.store.rememberOffered('pi', { model: { id: 'model', current: 'zoo/animal-1', choices: [] }, thinking: null })
    await a.threads.openThread(id)
    expect(a.threads.state().thread.status).toBe('error')
    expect(a.store.load(id)!.chosen).toEqual(before)
  })
})

describe('spare agents', () => {
  const pid = (s: { sessionId: string }) => s.sessionId
  const spares = (a: App) => (a.threads as unknown as { spares: Map<string, { session: { sessionId: string; state: { status: string } } }> }).spares
  const readySpare = (a: App, agent = 'pi') => vi.waitFor(() => {
    const spare = spares(a).get(agent)!
    expect(spare.session.state.status).toBe('ready')
    return spare.session
  })

  it('hands one to the next new thread, with the model last picked, and opens another', async () => {
    const a = await app(folder(), undefined, { spares: true })
    await send(a, 'first')
    const spare = await readySpare(a)
    await a.threads.setOption('model', 'acme/deep')
    await a.threads.newThread()
    expect(a.threads.active).toBe(spare)
    await vi.waitFor(() => expect(a.threads.state().thread.settings.model!.current).toBe('acme/deep'))
    await send(a, 'which model')
    expect(reply(a)).toMatchObject({ text: 'acme/deep high' })
    expect(pid(await readySpare(a))).not.toBe(pid(spare))
  })

  it('keeps an unused agent for later, so switching back and forth starts nothing', async () => {
    const a = await app(folder(), undefined, { spares: true })
    const pi = a.threads.active!
    await vi.waitFor(() => expect(pi.state.status).toBe('ready'))
    await a.threads.newThread('claude')
    const claude = a.threads.active!
    await vi.waitFor(() => expect(claude.state.status).toBe('ready'))
    await a.threads.newThread('pi')
    expect(a.threads.state().thread.status).toBe('ready')
    void a.threads.newThread('claude')
    expect(a.threads.state()).toMatchObject({ agent: 'claude', thread: { status: 'ready' } })
  })

  it('follows the folder, and drops a spare that fails', async () => {
    const a = await app(folder(), undefined, { spares: true })
    await readySpare(a)
    const dir = project()
    await a.threads.openWorkspace(dir)
    const spare = await readySpare(a)
    expect((spare as unknown as { state: { folder: string } }).state.folder).toBe(dir)
    await send(a, 'there')
    await a.threads.removeWorkspace(dir)
    expect(a.threads.state().thread.folder).toBe(a.threads.home)

    const failing = await app(folder(), env({ FAKE_BOOT_FAIL: '1' }), { spares: true })
    await vi.waitFor(() => expect(spares(failing).size).toBe(0))
  })
  const env = (extra: Record<string, string>) => agentCommands({ ...process.env, ...extra, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath)

  it('leaves old spares alone while nobody is there, and replaces them for a window that appears', async () => {
    let watched = false
    const a = await app(folder(), undefined, { spares: true, spareAge: 200, watched: () => watched })
    const spare = pid(await readySpare(a))
    const untouched = a.threads.active!
    await new Promise((done) => setTimeout(done, 500))
    expect(spares(a).get('pi')!.session.sessionId).toBe(spare)
    watched = true
    await a.threads.attach()
    expect(a.threads.active).not.toBe(untouched)
  })

  it('restarts a spare that has grown old', async () => {
    const a = await app(folder(), undefined, { spares: true, spareAge: 200 })
    const first = pid(await readySpare(a))
    await vi.waitFor(() => expect(spares(a).get('pi')!.session.sessionId).not.toBe(first), { timeout: 3000 })
  })
})

describe('a prompt sent while the agent is starting', () => {
  async function slow(root = folder()) {
    const store = new Store(root)
    const command = agentCommands({ ...process.env, FAKE_SLOW: '300', PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath)
    const threads = new Threads(store, command, root, () => {})
    made.push({ threads, store })
    const started = threads.start()
    await threads.active!.prompt('early bird')
    return { root, store, threads, started }
  }

  it('lists and saves the thread as working, before the agent is ready', async () => {
    const a = await slow()
    expect(a.threads.busy).toBe(true)
    expect(a.threads.state().workspaces[0]!.threads).toEqual([expect.objectContaining({ title: 'early bird', running: true })])
    await a.started
    await vi.waitFor(() => expect(a.threads.busy).toBe(false))
    expect(a.store.load(a.threads.state().activeId!)!.items).toHaveLength(2)
  })

  it('is saved as unsent if the agent is stopped first', async () => {
    const a = await slow()
    const id = a.threads.state().activeId!
    a.threads.dispose()
    expect(a.store.load(id)!.items.map((i) => i.kind)).toEqual(['user', 'notice'])
  })

  it('is kept as unsent through a delete and an undo', async () => {
    const a = await slow()
    const id = a.threads.state().activeId!
    await a.threads.removeThread(id)
    await a.threads.restoreThread()
    expect(a.store.load(id)!.items.map((i) => i.kind)).toContain('notice')
  })
})


describe('side chats', () => {
  const items = (a: App) => a.threads.state().thread.items
  const side = (a: App) => a.threads.state().sideChat!
  const sideReply = (a: App) => side(a).thread.items.filter((i) => i.kind === 'agent').at(-1)

  it('moves a selected excerpt into the right panel, leaving the parent active and whole', async () => {
    const a = await app()
    await a.threads.setOption('model', 'acme/deep')
    await send(a, 'first question')
    const parentId = a.threads.state().activeId!
    const before = items(a)
    const context = [
      { kind: 'user' as const, text: 'first question' },
      { kind: 'agent' as const, text: 'You said: first question' },
    ]
    await a.threads.sideChat(context)
    const state = a.threads.state()
    const sideId = state.sideChat!.id
    expect(state.activeId).toBe(parentId)
    expect(state.thread.items).toEqual(before)
    expect(state.sideChat).toMatchObject({ parentId, agent: 'pi', context, title: 'Side chat: first question' })
    expect(state.sideChat!.thread.items).toEqual([])
    expect(state.sideChat!.thread.settings.model?.current).toBe('acme/deep')
    expect(all(a).find((t) => t.id === sideId)).toMatchObject({ parentId, title: 'Side chat: first question' })
    expect(a.store.load(sideId)).toMatchObject({ parentId, title: 'Side chat: first question', items: [] })
    expect(a.store.load(sideId)!.context!.map(({ kind, text }) => ({ kind, text }))).toEqual(context)

    await a.threads.side!.prompt('why?')
    expect(sideReply(a)).toMatchObject({ text: expect.stringContaining('User: first question') })
    expect(sideReply(a)).toMatchObject({ text: expect.stringContaining('Assistant: You said: first question') })
    expect(sideReply(a)).toMatchObject({ text: expect.stringContaining('why?') })
    expect(a.store.load(sideId)!.context!.some((segment) => segment.pending)).toBe(false)

    await a.threads.side!.prompt('which model')
    expect(sideReply(a)).toMatchObject({ text: 'acme/deep high' })
    await send(a, 'main still works')
    expect(items(a).at(-1)).toMatchObject({ kind: 'agent', text: 'You said: main still works' })
    expect(a.threads.state().sideChat!.id).toBe(sideId)
  })

  it('appends a later selection to the current active side chat, sending it once on the next prompt', async () => {
    const a = await app()
    await send(a, 'parent')
    await a.threads.sideChat([{ kind: 'user', text: 'parent' }])
    const sideId = side(a).id
    await a.threads.side!.prompt('one')
    expect(sideReply(a)).toMatchObject({ text: expect.stringContaining('User: parent') })
    await a.threads.sideChat([{ kind: 'agent', text: 'later excerpt' }])
    expect(side(a).id).toBe(sideId)
    expect(side(a).context).toEqual([
      { kind: 'user', text: 'parent' }, { kind: 'agent', text: 'later excerpt' },
    ])
    expect(all(a).filter((t) => t.parentId)).toHaveLength(1)
    await a.threads.side!.prompt('two')
    expect(sideReply(a)).toMatchObject({ text: expect.stringContaining('Assistant: later excerpt') })
    expect(sideReply(a)).toMatchObject({ text: expect.stringContaining('two') })
    expect(sideReply(a)!.text).not.toContain('User: parent')
    await a.threads.side!.prompt('three')
    expect(sideReply(a)).toMatchObject({ text: 'You said: three' })
  })

  it('reopens the saved side chat when a selection is moved after closing the panel', async () => {
    const a = await app()
    await send(a, 'parent')
    await a.threads.sideChat([{ kind: 'user', text: 'first' }])
    const sideId = side(a).id
    a.threads.closeSideChat()
    expect(a.threads.state().sideChat).toBeNull()
    expect(a.threads.state().activeId).not.toBeNull()
    await a.threads.sideChat([{ kind: 'agent', text: 'second' }])
    expect(side(a).id).toBe(sideId)
    expect(side(a).context).toEqual([{ kind: 'user', text: 'first' }, { kind: 'agent', text: 'second' }])
  })

  it('ignores an empty or malformed selection', async () => {
    const a = await app()
    await send(a, 'one')
    const before = a.threads.state()
    await a.threads.sideChat([])
    await a.threads.sideChat([{ kind: 'nope' as never, text: 'x' }])
    await a.threads.sideChat([{ kind: 'user', text: '   ' }])
    expect(a.threads.state()).toEqual(before)
  })

  it('brings pending context back on its first prompt after a restart', async () => {
    const a = await app()
    await send(a, 'remember this')
    const parentId = a.threads.state().activeId!
    await a.threads.sideChat([{ kind: 'user', text: 'remember this' }])
    const sideId = side(a).id
    a.threads.dispose(); a.store.close(); made.pop()

    const b = await app(a.root)
    await b.threads.openThread(sideId)
    expect(b.threads.state().activeId).toBe(parentId)
    expect(side(b).id).toBe(sideId)
    expect(side(b).context).toEqual([{ kind: 'user', text: 'remember this' }])
    await b.threads.side!.prompt('follow up')
    expect(sideReply(b)).toMatchObject({ text: expect.stringContaining('User: remember this') })
    expect(sideReply(b)).toMatchObject({ text: expect.stringContaining('follow up') })
    expect(b.store.load(parentId)!.items).toHaveLength(2)
  })

  it('does not repeat context after its side chat has had a turn, across a restart', async () => {
    const root = folder()
    const a = await app(root)
    await send(a, 'parent')
    await a.threads.sideChat([{ kind: 'user', text: 'parent' }])
    const sideId = side(a).id
    await a.threads.side!.prompt('side')
    expect(sideReply(a)).toMatchObject({ text: expect.stringContaining('User: parent') })
    a.threads.dispose(); a.store.close(); made.pop()

    const b = await app(root)
    await b.threads.openThread(sideId)
    await b.threads.side!.prompt('again')
    expect(sideReply(b)).toMatchObject({ text: 'You said: again' })
  })

  it('closes the panel, keeping the saved chat, and disposes an idle agent', async () => {
    const a = await app()
    await send(a, 'parent')
    await a.threads.sideChat([{ kind: 'user', text: 'parent' }])
    const sideId = side(a).id
    const session = a.threads.side!
    const dispose = vi.spyOn(session, 'dispose')
    a.threads.closeSideChat()
    expect(a.threads.state().sideChat).toBeNull()
    expect(dispose).toHaveBeenCalled()
    expect(a.store.load(sideId)).not.toBeNull()
    await a.threads.openThread(sideId)
    expect(side(a).id).toBe(sideId)
  })

  it('lets a running side chat finish after its panel closes, then lets its agent go', async () => {
    const a = await app()
    await send(a, 'parent')
    await a.threads.sideChat([{ kind: 'user', text: 'parent' }])
    const session = a.threads.side!
    const dispose = vi.spyOn(session, 'dispose')
    const turn = session.prompt('write the note')
    await vi.waitFor(() => expect(session.state.permissions).toHaveLength(1))
    a.threads.closeSideChat()
    expect(a.threads.state().sideChat).toBeNull()
    expect(dispose).not.toHaveBeenCalled()
    session.answer(session.state.permissions[0]!.id, 'yes')
    await turn
    await vi.waitFor(() => expect(dispose).toHaveBeenCalled())
    expect(a.threads.state().workspaces[0]!.threads.find((t) => t.parentId)?.running).toBe(false)
  })

  it('switches a side chat’s model without changing the main one, and ignores it when closed', async () => {
    const a = await app()
    expect(await a.threads.setSideOption('model', 'acme/deep')).toBeNull()
    await send(a, 'parent')
    await a.threads.sideChat([{ kind: 'user', text: 'parent' }])
    expect(await a.threads.setSideOption('model', 'acme/deep')).toBeNull()
    expect(side(a).thread.settings.model?.current).toBe('acme/deep')
    expect(a.threads.state().thread.settings.model?.current).toBe('acme/swift')
    await a.threads.side!.setMode('plan')
    expect(side(a).thread.mode).toBe('plan')
    expect(a.threads.state().thread.mode).toBe('default')
    a.threads.closeSideChat()
    expect(await a.threads.setSideOption('model', 'acme/swift')).toBeNull()
  })

  it('removes side chats with their parent, and restores them on undo', async () => {
    const a = await app()
    await send(a, 'parent')
    const parentId = a.threads.state().activeId!
    await a.threads.sideChat([{ kind: 'user', text: 'parent' }])
    const sideId = side(a).id
    await a.threads.side!.prompt('side')
    await a.threads.removeThread(parentId)
    expect(all(a)).toEqual([])
    expect(a.threads.state().sideChat).toBeNull()
    expect(a.store.load(sideId)).toBeNull()
    await a.threads.restoreThread()
    expect(a.threads.state().activeId).toBe(parentId)
    expect(all(a).map((t) => t.id).sort()).toEqual([parentId, sideId].sort())
    expect(a.store.load(sideId)!.items).toHaveLength(2)
  })

  it('removes a side chat without touching its parent', async () => {
    const a = await app()
    await send(a, 'parent')
    const parentId = a.threads.state().activeId!
    await a.threads.sideChat([{ kind: 'user', text: 'parent' }])
    const sideId = side(a).id
    await a.threads.removeThread(sideId)
    expect(a.threads.state().sideChat).toBeNull()
    expect(a.threads.state().activeId).toBe(parentId)
    expect(a.store.load(parentId)).not.toBeNull()
    expect(a.store.load(sideId)).toBeNull()
  })
})
