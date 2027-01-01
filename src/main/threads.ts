import { randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { DEFAULT_AGENT, initialState, sideChatContext, sideChatTitle, threadTitle, type AgentName, type AppState, type Chosen, type ContextKind, type ContextSegment, type OptionKind, type SideChatState, type ThreadState, type WorkspaceInfo } from '../shared/thread'
import type { AgentCommands } from './agent'
import { readMcpServers } from './mcp'
import { Session } from './session'
import type { RemovedThread, Store } from './store'
import { createWorktree, isGitRepo, removeWorktree } from './worktrees'

interface Live { session: Session; workspace: string; agent: AgentName; status: ThreadState['status']; queued?: string | null; born: number; settings?: ThreadState['settings']; parentId?: string; context?: ContextSegment[]; parentTitle?: string; worktreePath?: string }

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
  /** The side chat shown in the right pane, if any. */
  private sideId: string | null = null
  /** The last thread deleted, until another is or it is restored. */
  private removed: { title: string; thread: RemovedThread } | null = null
  private spares = new Map<AgentName, Spare>()
  private recycling: NodeJS.Timeout | null = null
  private readonly spareAge: number
  readonly home: string

  private readonly worktreesDir: string

  constructor(private store: Store, private commands: AgentCommands, private root: string, private onChange: () => void, private options: ThreadOptions = {}) {
    this.home = join(root, 'workspace')
    this.worktreesDir = join(root, 'worktrees')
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
    const found = entries.find(([, e]) => !e.parentId && e.session.state.permissions.length > 0)
      ?? entries.find(([, e]) => !e.parentId && working(e.session.state))
    if (found) {
      this.activate(found[0])
      const side = entries.find(([id, e]) => e.parentId === found[0] && (e.session.state.permissions.length > 0 || working(e.session.state)))
      if (side) await this.openSideChat(side[0])
      return
    }
    const side = entries.find(([, e]) => e.parentId && (e.session.state.permissions.length > 0 || working(e.session.state)))
    if (side) {
      await this.openThread(side[1].parentId!)
      await this.openSideChat(side[0])
      return
    }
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

  get side(): Session | null {
    return this.sideId ? this.live.get(this.sideId)?.session ?? null : null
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
        const liveEntry = this.live.get(thread.id)
        const state = liveEntry?.session.state
        const worktreePath = liveEntry?.worktreePath ?? thread.worktreePath
        return {
          ...thread,
          running: state !== undefined && working(state),
          waiting: (state?.permissions.length ?? 0) > 0,
          ...(worktreePath ? { branch: `planflow/${thread.id}` } : {}),
        }
      }),
    }))
    const agent = this.current?.agent ?? DEFAULT_AGENT
    const sideId = this.sideId
    const side = sideId ? this.live.get(sideId) : undefined
    const sideChat: SideChatState | null = sideId && side?.parentId ? {
      id: sideId,
      parentId: side.parentId,
      title: sideChatTitle(viewContext(side.context), side.parentTitle ?? 'the main thread'),
      agent: side.agent,
      context: viewContext(side.context),
      thread: side.session.state,
    } : null
    return {
      workspaces, activeId: this.activeId, agent, recent: this.store.recent(agent), thread: this.active?.state ?? initialState,
      deleted: this.removed && { id: String(this.removed.thread.row['id']), title: this.removed.title }, sideChat,
    }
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
    return this.setOptionFor(this.activeId, kind, value)
  }

  /** Switches the open side chat's model or thinking level. */
  async setSideOption(kind: OptionKind, value: string): Promise<string | null> {
    return this.setOptionFor(this.sideId, kind, value)
  }

  private async setOptionFor(id: string | null, kind: OptionKind, value: string): Promise<string | null> {
    const entry = id ? this.live.get(id) : undefined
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
    const live = this.live.get(id)
    if (live?.parentId) return this.openSideChat(id)
    const stored = this.store.load(id)
    if (stored?.parentId) return this.openSideChat(id, stored)
    const existing = live
    if (existing && existing.status !== 'error') {
      this.store.useWorkspace(existing.workspace)
      this.activate(id)
      return
    }
    if (!stored) return
    this.drop(id)
    this.store.useWorkspace(stored.workspace)
    const entry = this.add(id, stored.workspace, stored.agent)
    if (stored.worktreePath) entry.worktreePath = stored.worktreePath
    this.activate(id)
    // A thread keeps its own model, whatever was picked elsewhere since.
    const folder = stored.worktreePath ?? stored.workspace
    await entry.session.open(folder, { items: stored.items, sessionId: stored.sessionId }, stored.chosen, this.store.offered(stored.agent))
  }

  /** Opens a saved side chat in the right pane, keeping its parent as the active thread. */
  private async openSideChat(id: string, stored?: { parentId?: string; workspace: string; agent: AgentName; items: ThreadState['items']; sessionId: string; chosen?: Chosen; context?: ContextSegment[] }): Promise<void> {
    const live = this.live.get(id)
    if (live && live.status !== 'error') {
      if (live.parentId && this.activeId !== live.parentId) await this.openThread(live.parentId)
      this.sideId = id
      this.onChange()
      return
    }
    const data = stored ?? this.store.load(id)
    if (!data?.parentId) return
    if (this.activeId !== data.parentId) await this.openThread(data.parentId)
    const opened = this.live.get(id)
    if (opened && opened.status !== 'error') {
      this.sideId = id
      this.onChange()
      return
    }
    this.drop(id)
    this.store.useWorkspace(data.workspace)
    const entry = this.add(id, data.workspace, data.agent)
    entry.parentId = data.parentId
    entry.context = data.context ?? []
    entry.parentTitle = this.store.load(data.parentId)?.title ?? 'the main thread'
    this.sideId = id
    this.onChange()
    await entry.session.open(
      data.workspace, { items: data.items, sessionId: data.sessionId }, data.chosen,
      this.store.offered(data.agent), { context: pendingContext(entry.context), seed: data.parentId !== undefined && data.items.length === 0 },
    )
  }

  /** Moves a selected part of the active conversation into its side chat. */
  async sideChat(segments: ContextSegment[]): Promise<void> {
    const parentId = this.activeId
    const parent = this.current
    const clean = cleanContext(segments)
    if (!parentId || !parent || clean.length === 0) return
    let sideId = this.sideId && this.live.get(this.sideId)?.parentId === parentId ? this.sideId : null
    if (!sideId) {
      const existing = this.store.list().flatMap((w) => w.threads).find((t) => t.parentId === parentId)
      if (existing) {
        await this.openSideChat(existing.id)
        sideId = this.sideId
      }
    }
    if (!sideId) return this.createSideChat(parentId, parent, clean)
    const entry = this.live.get(sideId)
    if (!entry) return
    const pending = clean.map((segment) => ({ ...segment, pending: true }))
    entry.context = [...(entry.context ?? []), ...pending]
    entry.parentTitle = entry.parentTitle ?? threadTitle(parent.session.state)
    entry.session.appendContext(sideChatContext(clean))
    this.persist(sideId, entry, false)
    this.onChange()
  }

  private async createSideChat(parentId: string, parent: Live, segments: ContextSegment[]): Promise<void> {
    const workspace = parent.workspace
    const agent = parent.agent
    const settings = parent.session.state.settings
    const chosen: Chosen = parent.session.reported
      ? { ...(settings.model && { model: settings.model.current }), ...(settings.thinking && { thinking: settings.thinking.current }) }
      : this.store.lastChoice(agent)
    const id = randomUUID()
    const entry = this.add(id, workspace, agent)
    entry.parentId = parentId
    entry.parentTitle = threadTitle(parent.session.state)
    entry.context = segments.map((segment) => ({ ...segment, pending: true }))
    this.store.useWorkspace(workspace)
    this.dropSpares((spare) => spare.workspace !== workspace)
    this.sideId = id
    this.onChange()
    await entry.session.open(
      workspace, { items: [], sessionId: '' }, chosen, this.store.offered(agent),
      { context: sideChatContext(segments), seed: true },
    )
  }

  /** Closes the side chat pane, disposing its agent once no turn is running. */
  closeSideChat(): void {
    this.closeSide()
    this.onChange()
  }

  private closeSide(): void {
    const id = this.sideId
    if (!id) return
    this.sideId = null
    const entry = this.live.get(id)
    if (entry && !working(entry.session.state)) this.drop(id)
  }

  async removeThread(id: string): Promise<void> {
    const workspace = this.live.get(id)?.workspace ?? this.store.load(id)?.workspace
    // Its live side chats are closed too, before the store takes its snapshot for an undo.
    const subtree = new Set([id])
    for (;;) {
      const before = subtree.size
      for (const [child, live] of this.live) if (live.parentId && subtree.has(live.parentId)) subtree.add(child)
      if (subtree.size === before) break
    }
    // Collect worktree paths before entries are dropped from live and store.
    const worktreePaths: string[] = []
    for (const gone of subtree) {
      const wtPath = this.live.get(gone)?.worktreePath ?? this.store.load(gone)?.worktreePath
      if (wtPath) worktreePaths.push(wtPath)
    }
    // A running turn is only saved at its ends; keep what there is, in case of an undo.
    for (const gone of subtree) {
      const entry = this.live.get(gone)
      if (entry) this.close(gone, entry)
      this.drop(gone)
    }
    const thread = this.store.removeThread(id)
    const gone = thread ? removedIds(thread) : [id]
    if (this.sideId && gone.includes(this.sideId)) this.sideId = null
    if (thread) this.removed = { title: String(thread.row['title']), thread }
    const wasActive = gone.includes(this.activeId ?? '')
    for (const wtPath of worktreePaths) void removeWorktree(wtPath)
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
    if (this.sideId && this.live.get(this.sideId)?.workspace === path) this.sideId = null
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
    this.sideId = null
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
    // Create a git worktree for this thread if the workspace is a git repo.
    // Side chats share the parent's workspace and do not get their own worktree.
    let folder = workspace
    if (!entry.parentId && isGitRepo(workspace)) {
      try {
        const wtPath = await createWorktree(this.worktreesDir, workspace, id)
        entry.worktreePath = wtPath
        this.store.saveWorktreePath(id, workspace, agent, wtPath)
        folder = wtPath
      } catch {
        // Not a git repo or worktree creation failed — use the workspace directly.
      }
    }
    if (!spare) return entry.session.open(folder, undefined, choice, this.store.offered(agent))
    // A spare was opened with the workspace folder; re-open it in the worktree if one was created.
    if (entry.worktreePath) {
      return entry.session.open(folder, undefined, choice, this.store.offered(agent))
    }
    // Opened before the last pick, perhaps.
    this.changed(id, spare.session, spare.session.state)
    for (const kind of ['model', 'thinking'] as const) {
      const value = choice[kind]
      if (value && spare.session.state.settings[kind]?.current !== value) await spare.session.setOption(kind, value)
    }
  }

  private add(id: string, workspace: string, agent: AgentName, spare?: Spare): Live {
    const ready = spare?.session
    const session: Session = ready ?? this.opened(agent)
    session.onChange = (state) => this.changed(id, session, state)
    session.onContextSent = () => this.contextSent(id, session)
    const entry: Live = { session, workspace, agent, status: ready?.state.status ?? 'idle', born: spare?.born ?? Date.now() }
    this.live.set(id, entry)
    return entry
  }

  private activate(id: string): void {
    const previous = this.activeId
    if (previous && previous !== id) {
      this.closeSide()
      this.leave(previous)
    }
    this.activeId = id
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
    const session = this.opened(agent)
    this.keep(agent, { session, workspace, born: Date.now() })
    void session.open(workspace, undefined, this.store.lastChoice(agent), this.store.offered(agent))
  }

  /** A session joins what extensions registered, so its agent has their tools from its first turn. */
  private opened(agent: AgentName): Session {
    return new Session(this.commands[agent], () => {}, () => readMcpServers(this.root))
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
    // A side chat closed while it was working is let go once its turn ends.
    if (entry.parentId && id !== this.sideId && !working(state)) {
      this.drop(id)
      this.onChange()
    }
  }

  private contextSent(id: string, session: Session): void {
    const entry = this.live.get(id)
    if (!entry || entry.session !== session || !entry.context?.some((segment) => segment.pending)) return
    entry.context = entry.context.map(({ pending: _, ...segment }) => segment)
    this.persist(id, entry, false)
  }

  private persist(id: string, entry: Live, bump: boolean): void {
    const { items, settings: { model, thinking } } = entry.session.state
    const context = entry.parentId ? entry.context ?? [] : []
    if (items.length === 0 && context.length === 0) return
    // Until the agent answers, what is shown is remembered from elsewhere; the stored choice stands.
    const chosen = entry.session.reported && (model || thinking) ? { model: model?.current, thinking: thinking?.current } : undefined
    const title = entry.parentId ? sideChatTitle(viewContext(context), entry.parentTitle ?? 'the main thread') : threadTitle({ items })
    this.store.save({
      id, workspace: entry.workspace, agent: entry.agent, title, sessionId: entry.session.sessionId, items, chosen,
      ...(entry.parentId ? { parentId: entry.parentId, context } : {}),
      ...(entry.worktreePath ? { worktreePath: entry.worktreePath } : {}),
    }, bump)
  }
}

function viewContext(context: ContextSegment[] | undefined): ContextSegment[] {
  return (context ?? []).map(({ pending: _, ...segment }) => segment)
}

function pendingContext(context: ContextSegment[] | undefined): string | undefined {
  const pending = (context ?? []).filter((segment) => segment.pending).map((segment) => ({ kind: segment.kind, text: segment.text }))
  return pending.length ? sideChatContext(pending) : undefined
}

function cleanContext(segments: ContextSegment[]): ContextSegment[] {
  const kinds = new Set<ContextKind>(['user', 'agent', 'tool', 'notice'])
  return segments.flatMap((segment) => {
    if (!segment || !kinds.has(segment.kind) || typeof segment.text !== 'string') return []
    const text = segment.text.trim()
    return text ? [{ kind: segment.kind, text }] : []
  })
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

function removedIds(thread: RemovedThread): string[] {
  return [String(thread.row['id']), ...(thread.children ?? []).flatMap(removedIds)]
}
