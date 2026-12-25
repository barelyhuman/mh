import { randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { DEFAULT_AGENT, initialState, threadTitle, type AgentName, type AppState, type OptionKind, type ThreadState, type WorkspaceInfo } from '../shared/thread'
import type { AgentCommands } from './agent'
import { Session } from './session'
import type { RemovedThread, Store } from './store'

interface Live { session: Session; workspace: string; agent: AgentName; status: ThreadState['status']; queued?: string | null; born: number; settings?: ThreadState['settings'] }

/** An agent opened ahead of time, so that the next new thread does not wait. */
interface Spare { session: Session; workspace: string; born: number }

export interface ThreadOptions {
  /** Keep a spare agent per agent for the current folder. */
  spares?: boolean
  /** How old a spare may get before it is restarted, so that it does not go stale. */
  spareAge?: number
  /** Whether a window is there to use what is kept ready. */
  watched?: () => boolean
}

/** All threads: the stored ones, and those that have an agent process. */
export class Threads {
  private live = new Map<string, Live>()
  private activeId: string | null = null
  /** The last thread deleted, until another is or it is restored. */
  private removed: { title: string; thread: RemovedThread } | null = null
  private spares = new Map<AgentName, Spare>()
  private recycling: NodeJS.Timeout | null = null
  private readonly spareAge: number
  readonly home: string

  constructor(private store: Store, private commands: AgentCommands, root: string, private onChange: () => void, private options: ThreadOptions = {}) {
    this.home = join(root, 'workspace')
    mkdirSync(this.home, { recursive: true })
    this.spareAge = options.spareAge ?? 30 * 60_000
    if (options.spares) {
      // With no window, nothing is restarted: it would go on for ever, unused.
      this.recycling = setInterval(() => { if (options.watched?.() ?? true) this.recycle() }, Math.min(this.spareAge, 60_000))
      this.recycling.unref()
    }
  }

  /** A fresh thread in the home workspace. */
  async start(): Promise<void> {
    await this.create(this.home)
  }

  /** What a window that has just appeared is shown: what waits for it, or a fresh thread. */
  async attach(): Promise<void> {
    if (this.options.spares) this.recycle()
    const entries = [...this.live]
    const found = entries.find(([, e]) => e.session.state.permissions.length > 0) ?? entries.find(([, e]) => working(e.session.state))
    if (found) return this.activate(found[0])
    const current = this.current
    // An unused agent that has sat for long is as stale as an old spare.
    if (current && this.options.spares && current.session.state.items.length === 0 && Date.now() - current.born >= this.spareAge) {
      this.drop(this.activeId!)
      this.activeId = null
    }
    if (!this.current) return this.start()
    await this.newThread(DEFAULT_AGENT, this.home)
  }

  /** Whether stopping now would cut a turn off. */
  get busy(): boolean {
    return [...this.live.values()].some((e) => working(e.session.state))
  }

  get active(): Session | null {
    return this.activeId ? this.live.get(this.activeId)?.session ?? null : null
  }

  state(): AppState {
    const stored = this.store.list()
    const paths = [this.home, ...stored.map((w) => w.path).filter((p) => p !== this.home)]
    const workspaces: WorkspaceInfo[] = paths.map((path) => ({
      path,
      name: path === this.home ? 'home' : basename(path) || path,
      label: tilde(path),
      home: path === this.home,
      threads: (stored.find((w) => w.path === path)?.threads ?? []).map((thread) => {
        const state = this.live.get(thread.id)?.session.state
        return { ...thread, running: state !== undefined && working(state), waiting: (state?.permissions.length ?? 0) > 0 }
      }),
    }))
    const agent = this.current?.agent ?? DEFAULT_AGENT
    return { workspaces, activeId: this.activeId, agent, recent: this.store.recent(agent), thread: this.active?.state ?? initialState, deleted: this.removed && { id: String(this.removed.thread.row['id']), title: this.removed.title } }
  }

  async newThread(agent: AgentName = DEFAULT_AGENT, workspace?: string): Promise<void> {
    const current = this.current
    const target = workspace ?? current?.workspace ?? this.home
    // Only somewhere already listed: opening a folder is what openWorkspace is for.
    if (target !== this.home && !this.store.list().some((w) => w.path === target)) return
    const untouched = current && current.session.state.items.length === 0
    // An untouched thread is already new, if it has the agent asked for.
    if (untouched && current.workspace === target && current.agent === agent && current.status !== 'error') return
    // Changing its agent or workspace keeps the id, so what is typed in the composer stays.
    await this.create(target, agent, untouched ? this.activeId! : undefined)
  }

  /** Switches the active thread's model or thinking level. Returns why it could not, or null. */
  async setOption(kind: OptionKind, value: string): Promise<string | null> {
    const id = this.activeId
    const entry = this.current
    if (!id || !entry) return null
    const problem = await entry.session.setOption(kind, value)
    if (problem) return problem
    this.store.remember(entry.agent, kind, value)
    // A pick made while starting can outlast its thread, which must stay deleted.
    if (this.live.get(id) === entry) this.persist(id, entry, false)
    this.onChange()
    return null
  }

  private get current(): Live | undefined {
    return this.activeId ? this.live.get(this.activeId) : undefined
  }

  /** Returns why it could not, or null. */
  async openWorkspace(input: string): Promise<string | null> {
    const typed = input.trim()
    if (!typed) return 'Enter a folder path.'
    const expanded = typed === '~' || typed.startsWith('~/') ? join(homedir(), typed.slice(1)) : typed
    if (!expanded.startsWith('/')) return `Use a full path or one starting with ~: ${typed}`
    let path = resolve(expanded)
    try {
      if (!statSync(path).isDirectory()) return `Not a folder: ${typed}`
    } catch {
      return `No such folder: ${typed}`
    }
    // Two spellings of one folder are one workspace.
    if (same(path, this.home)) path = this.home
    else path = this.store.list().find((w) => same(w.path, path))?.path ?? path

    if (this.activeId && this.live.get(this.activeId)?.workspace === path) return null
    this.store.useWorkspace(path)
    await this.showLatest(path)
    return null
  }

  async openThread(id: string): Promise<void> {
    const existing = this.live.get(id)
    if (existing && existing.status !== 'error') {
      this.store.useWorkspace(existing.workspace)
      this.activate(id)
      return
    }
    const stored = this.store.load(id)
    if (!stored) return
    this.drop(id)
    this.store.useWorkspace(stored.workspace)
    const entry = this.add(id, stored.workspace, stored.agent)
    this.activate(id)
    // A thread keeps its own model, whatever was picked elsewhere since.
    await entry.session.open(stored.workspace, { items: stored.items, sessionId: stored.sessionId }, stored.chosen, this.store.offered(stored.agent))
  }

  async removeThread(id: string): Promise<void> {
    const workspace = this.live.get(id)?.workspace ?? this.store.load(id)?.workspace
    const wasActive = id === this.activeId
    // A running turn is only saved at its ends; keep what there is, in case of an undo.
    const entry = this.live.get(id)
    if (entry) this.close(id, entry)
    this.drop(id)
    const thread = this.store.removeThread(id)
    if (thread) this.removed = { title: String(thread.row['title']), thread }
    if (wasActive) {
      this.activeId = null
      await this.showLatest(workspace ?? this.home)
    } else this.onChange()
  }

  async restoreThread(): Promise<void> {
    if (!this.removed) return
    const { thread } = this.removed
    this.removed = null
    // Its workspace may have been removed since.
    this.store.useWorkspace(String(thread.row['workspace']))
    this.store.restoreThread(thread)
    await this.openThread(String(thread.row['id']))
    this.onChange()
  }

  /** Forgets the workspace and its threads. Files in the folder are not touched. */
  async removeWorkspace(path: string): Promise<void> {
    if (path === this.home) return
    const wasActive = this.activeId !== null && this.live.get(this.activeId)?.workspace === path
    for (const [id, entry] of this.live) if (entry.workspace === path) this.drop(id)
    this.dropSpares((spare) => spare.workspace === path)
    this.store.removeWorkspace(path)
    if (wasActive) {
      this.activeId = null
      await this.showLatest(this.home)
    } else this.onChange()
  }

  /** Saves what is in flight and stops every agent. */
  dispose(): void {
    if (this.recycling) clearInterval(this.recycling)
    this.dropSpares(() => true)
    for (const [id, entry] of this.live) {
      this.close(id, entry)
      this.drop(id)
    }
  }

  /** Saves a thread about to lose its agent, saying so if a prompt was still waiting for it. */
  private close(id: string, entry: Live): void {
    if (entry.session.state.queued !== null) void entry.session.stop()
    this.persist(id, entry, false)
  }

  private async showLatest(path: string): Promise<void> {
    const latest = this.store.list().find((w) => w.path === path)?.threads[0]
    if (latest) return this.openThread(latest.id)
    await this.create(path)
  }

  private async create(workspace: string, agent: AgentName = DEFAULT_AGENT, id: string = randomUUID()): Promise<void> {
    this.store.useWorkspace(workspace)
    this.dropSpares((spare) => spare.workspace !== workspace)
    const spare = this.spares.get(agent)
    this.spares.delete(agent)
    // A thread changing its agent or workspace leaves an unused agent behind, which may serve later.
    const old = this.live.get(id)
    if (old) {
      this.live.delete(id)
      this.shelve(old, workspace)
    }
    const entry = this.add(id, workspace, agent, spare)
    this.activate(id)
    const choice = this.store.lastChoice(agent)
    if (!spare) return entry.session.open(workspace, undefined, choice, this.store.offered(agent))
    // Opened before the last pick, perhaps.
    this.changed(id, spare.session, spare.session.state)
    for (const kind of ['model', 'thinking'] as const) {
      const value = choice[kind]
      if (value && spare.session.state.settings[kind]?.current !== value) await spare.session.setOption(kind, value)
    }
  }

  private add(id: string, workspace: string, agent: AgentName, spare?: Spare): Live {
    const ready = spare?.session
    const session: Session = ready ?? new Session(this.commands[agent], () => {})
    session.onChange = (state) => this.changed(id, session, state)
    const entry: Live = { session, workspace, agent, status: ready?.state.status ?? 'idle', born: spare?.born ?? Date.now() }
    this.live.set(id, entry)
    return entry
  }

  private activate(id: string): void {
    const previous = this.activeId
    this.activeId = id
    if (previous && previous !== id) this.leave(previous)
    this.replenish()
    this.onChange()
  }

  /** A thread that is left stays warm. One that was never used becomes a spare. */
  private leave(id: string): void {
    const entry = this.live.get(id)
    if (!entry || entry.status === 'running') return
    if (entry.session.state.items.length > 0) return this.askAgain(entry.session)
    this.live.delete(id)
    this.shelve(entry, this.current?.workspace)
  }

  /** Nobody is watching, so it goes back to asking. */
  private askAgain(session: Session): void {
    if (session.state.mode !== 'default') void session.setMode('default').catch(() => {})
  }

  private shelve(entry: Live, folder: string | undefined): void {
    const { session, workspace, agent, status } = entry
    const other = this.spares.get(agent)
    // A ready one is worth more than one that is still starting.
    const wanted = !other || (status === 'ready' && other.session.state.status !== 'ready')
    const fits = this.options.spares && workspace === folder && status !== 'error' && wanted && session.state.items.length === 0
    if (!fits) return session.dispose()
    other?.session.dispose()
    this.askAgain(session)
    this.keep(agent, { session, workspace, born: entry.born })
  }

  private keep(agent: AgentName, spare: Spare): void {
    spare.session.onChange = (state) => {
      if (this.spares.get(agent) !== spare) return
      // A spare that fails is forgotten; the thread that needs one opens as usual.
      if (state.status === 'error') {
        this.spares.delete(agent)
        spare.session.dispose()
      } else if (spare.session.reported) this.store.rememberOffered(agent, state.settings)
    }
    this.spares.set(agent, spare)
  }

  /** One for the default agent and for each agent used before, in the current folder. */
  private replenish(): void {
    const folder = this.current?.workspace
    if (!this.options.spares || !folder) return
    this.dropSpares((spare) => spare.workspace !== folder)
    const used = new Set<AgentName>([DEFAULT_AGENT, ...this.store.list().flatMap((w) => w.threads.map((t) => t.agent)), ...[...this.live.values()].map((e) => e.agent)])
    for (const agent of used) if (!this.spares.has(agent)) this.warm(agent, folder)
  }

  private warm(agent: AgentName, workspace: string): void {
    const session = new Session(this.commands[agent], () => {})
    this.keep(agent, { session, workspace, born: Date.now() })
    void session.open(workspace, undefined, this.store.lastChoice(agent), this.store.offered(agent))
  }

  private recycle(): void {
    const stale = [...this.spares].filter(([, spare]) => Date.now() - spare.born >= this.spareAge && spare.session.state.status === 'ready')
    for (const [agent, spare] of stale) {
      this.spares.delete(agent)
      spare.session.dispose()
      this.warm(agent, spare.workspace)
    }
  }

  private dropSpares(which: (spare: Spare) => boolean): void {
    for (const [agent, spare] of this.spares) {
      if (!which(spare)) continue
      this.spares.delete(agent)
      spare.session.dispose()
    }
  }

  private drop(id: string): void {
    const entry = this.live.get(id)
    if (!entry) return
    this.live.delete(id)
    entry.session.dispose()
  }

  private changed(id: string, session: Session, state: ThreadState): void {
    const entry = this.live.get(id)
    if (entry?.session !== session) return
    const before = entry.status
    entry.status = state.status
    // Only what the agent itself said is worth remembering.
    if (session.reported && entry.settings !== state.settings) {
      entry.settings = state.settings
      this.store.rememberOffered(entry.agent, state.settings)
    }
    // Save when a turn starts or ends, not for every streamed chunk.
    // A waiting prompt is saved too: it is already in the thread.
    const queued = state.queued !== entry.queued
    entry.queued = state.queued
    if (before !== state.status || queued) this.persist(id, entry, state.status === 'running' || before === 'running' || Boolean(state.queued))
    if (id !== this.activeId && before === 'running' && state.status === 'ready') this.askAgain(session)
    this.onChange()
  }

  private persist(id: string, entry: Live, bump: boolean): void {
    const { items, settings: { model, thinking } } = entry.session.state
    if (items.length === 0) return
    // Until the agent answers, what is shown is remembered from elsewhere; the stored choice stands.
    const chosen = entry.session.reported && (model || thinking) ? { model: model?.current, thinking: thinking?.current } : undefined
    this.store.save({ id, workspace: entry.workspace, agent: entry.agent, title: threadTitle({ items }), sessionId: entry.session.sessionId, items, chosen }, bump)
  }
}

/** A turn is under way, or about to be. */
function working(state: ThreadState): boolean {
  return state.status === 'running' || Boolean(state.queued)
}

function same(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b)
  } catch {
    return a === b
  }
}

function tilde(path: string): string {
  const home = homedir()
  return path === home ? '~' : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}
