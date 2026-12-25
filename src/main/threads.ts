import { randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { DEFAULT_AGENT, initialState, threadTitle, type AgentName, type AppState, type OptionKind, type ThreadState, type WorkspaceInfo } from '../shared/thread'
import type { AgentCommands } from './agent'
import { Session } from './session'
import type { RemovedThread, Store } from './store'

interface Live { session: Session; workspace: string; agent: AgentName; status: ThreadState['status'] }

/** All threads: the stored ones, and the few that have an agent process. */
export class Threads {
  private live = new Map<string, Live>()
  private activeId: string | null = null
  /** The last thread deleted, until another is or it is restored. */
  private removed: { title: string; thread: RemovedThread } | null = null
  readonly home: string

  constructor(private store: Store, private commands: AgentCommands, root: string, private onChange: () => void) {
    this.home = join(root, 'workspace')
    mkdirSync(this.home, { recursive: true })
  }

  /** A fresh thread in the home workspace. */
  async start(): Promise<void> {
    await this.create(this.home)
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
        return { ...thread, running: state?.status === 'running', waiting: (state?.permissions.length ?? 0) > 0 }
      }),
    }))
    const agent = this.current?.agent ?? DEFAULT_AGENT
    return { workspaces, activeId: this.activeId, agent, recent: this.store.recent(agent), thread: this.active?.state ?? initialState, deleted: this.removed && { id: String(this.removed.thread.row['id']), title: this.removed.title } }
  }

  async newThread(agent: AgentName = DEFAULT_AGENT): Promise<void> {
    const current = this.current
    const untouched = current && current.session.state.items.length === 0
    // An untouched thread is already new, if it has the agent asked for.
    if (untouched && current.agent === agent && current.status !== 'error') return
    // Changing its agent keeps the id, so what is typed in the composer stays.
    await this.create(current?.workspace ?? this.home, agent, untouched ? this.activeId! : undefined)
  }

  /** Switches the active thread's model or thinking level. Returns why it could not, or null. */
  async setOption(kind: OptionKind, value: string): Promise<string | null> {
    const id = this.activeId
    const entry = this.current
    if (!id || !entry) return null
    const problem = await entry.session.setOption(kind, value)
    if (problem) return problem
    this.store.remember(entry.agent, kind, value)
    this.persist(id, entry, false)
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
    await entry.session.open(stored.workspace, { items: stored.items, sessionId: stored.sessionId }, stored.chosen)
  }

  async removeThread(id: string): Promise<void> {
    const workspace = this.live.get(id)?.workspace ?? this.store.load(id)?.workspace
    const wasActive = id === this.activeId
    // A running turn is only saved at its ends; keep what there is, in case of an undo.
    const entry = this.live.get(id)
    if (entry) this.persist(id, entry, false)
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
    this.store.removeWorkspace(path)
    if (wasActive) {
      this.activeId = null
      await this.showLatest(this.home)
    } else this.onChange()
  }

  /** Saves what is in flight and stops every agent. */
  dispose(): void {
    for (const [id, entry] of this.live) {
      this.persist(id, entry, false)
      this.drop(id)
    }
  }

  private async showLatest(path: string): Promise<void> {
    const latest = this.store.list().find((w) => w.path === path)?.threads[0]
    if (latest) return this.openThread(latest.id)
    await this.create(path)
  }

  private async create(workspace: string, agent: AgentName = DEFAULT_AGENT, id: string = randomUUID()): Promise<void> {
    this.store.useWorkspace(workspace)
    this.drop(id)
    const entry = this.add(id, workspace, agent)
    this.activate(id)
    await entry.session.open(workspace, undefined, this.store.lastChoice(agent))
  }

  private add(id: string, workspace: string, agent: AgentName): Live {
    const session: Session = new Session(this.commands[agent], (state) => this.changed(id, session, state))
    const entry: Live = { session, workspace, agent, status: 'idle' }
    this.live.set(id, entry)
    return entry
  }

  private activate(id: string): void {
    const previous = this.activeId
    this.activeId = id
    if (previous && previous !== id) this.retire(previous)
    this.onChange()
  }

  /** Stops an agent nobody is waiting on. Its thread is stored and can resume. */
  private retire(id: string): void {
    const entry = this.live.get(id)
    if (entry && entry.status !== 'running') this.drop(id)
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
    // Save when a turn starts or ends, not for every streamed chunk.
    if (before !== state.status) this.persist(id, entry, state.status === 'running' || before === 'running')
    if (id !== this.activeId && before === 'running' && state.status !== 'running') this.drop(id)
    this.onChange()
  }

  private persist(id: string, entry: Live, bump: boolean): void {
    const { items, settings: { model, thinking } } = entry.session.state
    if (items.length === 0) return
    const chosen = model || thinking ? { model: model?.current, thinking: thinking?.current } : undefined
    this.store.save({ id, workspace: entry.workspace, agent: entry.agent, title: threadTitle({ items }), sessionId: entry.session.sessionId, items, chosen }, bump)
  }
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
