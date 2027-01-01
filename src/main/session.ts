import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { Readable, Writable } from 'node:stream'
import {
  client, methods, ndJsonStream, PROTOCOL_VERSION,
  type ClientConnection, type NewSessionResponse, type RequestPermissionRequest, type RequestPermissionResponse, type SessionConfigOption, type SessionUpdate,
} from '@agentclientprotocol/sdk'
import { initialState, modeKind, reduce, type Chosen, type Event, type Item, type OptionKind, type Settings, type SignIn, type ThreadState } from '../shared/thread'
import type { AgentCommand } from './agent'
import { settings } from './options'
import { detail, merge, type Call } from './tools'
import { acpServers, type McpServers } from './mcp'

interface Live {
  child: ChildProcessWithoutNullStreams
  connection: ClientConnection
  sessionId: string
  stderr: string
  /** Until the first prompt, anything the agent says is its own preamble or a replay. */
  prompted: boolean
  /** A startup banner some adapters send as if it were a reply. */
  banner: string | null
}

/** What a stored thread needs to carry on. */
export interface Saved { items: Item[]; sessionId: string }

/** What a side chat needs when it opens. */
export interface OpenOptions {
  /** Context waiting to go ahead of the next prompt. */
  context?: string
  /** The items are a side chat's seed, not lost history. */
  seed?: boolean
}

/** One thread backed by one ACP agent process. */
export class Session {
  state: ThreadState = initialState
  private live: Live | null = null
  private waiting = new Map<string, (response: RequestPermissionResponse) => void>()
  /** The agent's own id for this conversation, used to resume it. */
  sessionId = ''
  private stopped = false
  private commandCalls = new Set<string>()
  private calls = new Map<string, Call>()
  /** A model or level change still on its way to the agent. */
  private switching: Promise<unknown> | null = null
  /** The model and level to have once ready. A pick made while starting is added here. */
  private wanted: Chosen = {}
  private refused: Chosen = {}
  private opening: Promise<void> = Promise.resolve()
  private known: Settings | undefined
  /** Context waiting to go ahead of the next prompt. */
  private pendingContext: string[] = []
  private seed = false
  /** Called once the waiting context has been put in front of a prompt. */
  onContextSent?: () => void
  /** Whether the settings in the state are the agent's own, not remembered ones. */
  reported = false

  constructor(private command: AgentCommand, public onChange: (state: ThreadState) => void, private registered: () => McpServers = () => ({})) {}

  private emit(event: Event): void {
    this.state = reduce(this.state, event)
    this.onChange(this.state)
  }

  private nextId(): string {
    // Unique across restarts, because restored items keep their ids.
    return randomUUID()
  }

  /** `wanted` is applied before the thread is ready, where the agent still offers it. `known` is shown until then. */
  open(folder: string, saved?: Saved, wanted: Chosen = {}, known?: Settings, options: OpenOptions = {}): Promise<void> {
    this.dispose()
    this.sessionId = saved?.sessionId ?? ''
    this.wanted = { ...wanted }
    this.refused = {}
    this.known = known
    this.reported = false
    this.pendingContext = options.context ? [options.context] : []
    this.seed = options.seed ?? false
    this.opening = this.connect(folder, saved)
    return this.opening
  }

  private async connect(folder: string, saved?: Saved): Promise<void> {
    this.emit({ type: 'open', folder, items: saved?.items, settings: preview(this.known, this.wanted) })
    if (!existsSync(folder)) return this.emit({ type: 'fail', error: `This folder no longer exists: ${folder}` })
    const child = spawn(this.command.command, this.command.args, { cwd: folder, env: this.command.env, stdio: 'pipe' })
    const live: Live = { child, connection: null as unknown as ClientConnection, sessionId: '', stderr: '', prompted: false, banner: null }
    this.live = live
    child.stderr.on('data', (data) => { live.stderr = (live.stderr + data).slice(-2000) })
    child.stdin.on('error', () => {})
    child.on('error', (error) => this.crashed(live, error.message))
    child.on('exit', (code) => this.crashed(live, `The agent exited (code ${code ?? 'none'}).`))

    try {
      live.connection = client({ name: 'plan-flow' })
        .onNotification(methods.client.session.update, ({ params }) => { if (this.live === live) this.update(live, params.update) })
        .onRequest(methods.client.session.requestPermission, ({ params }) => this.ask(live, params))
        .connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>))
      const agent = live.connection.agent
      // What extensions registered joins the session at its start, so the agent has their tools from the first turn.
      const mcpServers = acpServers(this.registered())
      const init = await agent.request(methods.agent.initialize, { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
      let created: { modes?: NewSessionResponse['modes']; configOptions?: SessionConfigOption[] | null } | null = null
      const can = init.agentCapabilities
      if (saved?.sessionId && (can?.sessionCapabilities?.resume || can?.loadSession)) {
        const params = { sessionId: saved.sessionId, cwd: folder, mcpServers }
        try {
          // Loading replays the history, which is already stored here and so is ignored.
          created = can.sessionCapabilities?.resume
            ? await agent.request(methods.agent.session.resume, params)
            : await agent.request(methods.agent.session.load, params)
          live.sessionId = saved.sessionId
        } catch {
          // Fall through to a new session; the thread says so below.
        }
      }
      const resumed = created !== null
      if (!created) {
        const fresh = await agent.request(methods.agent.session.new, { cwd: folder, mcpServers })
        live.sessionId = fresh.sessionId
        const meta = fresh._meta as { piAcp?: { startupInfo?: unknown } } | null | undefined
        if (typeof meta?.piAcp?.startupInfo === 'string') live.banner = meta.piAcp.startupInfo
        created = fresh
      }
      if (this.live !== live) return
      this.sessionId = live.sessionId
      if (!resumed && saved?.items.length && !this.seed) {
        this.emit({ type: 'notice', id: this.nextId(), text: 'Earlier context could not be restored. The agent starts fresh.' })
      }
      const modes = (created.modes?.availableModes ?? []).map((m) => ({ id: m.id, name: m.name }))
      let mode = created.modes?.currentModeId ?? null
      // Always start by asking, whatever the agent's own settings say.
      if (mode !== 'default' && modes.some((m) => m.id === 'default')) {
        await agent.request(methods.agent.session.setMode, { sessionId: live.sessionId, modeId: 'default' })
        mode = 'default'
      }
      let offered = settings(created.configOptions)
      // The model first: which thinking levels exist depends on it. A pick can arrive while this runs.
      const tried: Chosen = {}
      for (;;) {
        const kind = (['model', 'thinking'] as const).find((k) => {
          const value = this.wanted[k]
          const option = offered[k]
          return value && option && tried[k] !== value && value !== option.current && option.choices.some((c) => c.value === value)
        })
        if (!kind) break
        const value = this.wanted[kind]!
        tried[kind] = value
        try {
          offered = await this.configure(live, offered[kind]!.id, value)
          // A new model brings its own levels.
          if (kind === 'model') delete tried.thinking
        } catch (error) {
          // Stays on the agent's own choice, which the picker shows.
          this.refused[kind] = `Could not switch: ${brief(reason(error))}`
        }
        if (this.live !== live) return
      }
      if (this.live !== live) return
      // Where thinking is an option, the same levels offered as "modes" would be a second control for it.
      const thinkingTwice = offered.thinking !== null && modeKind(modes) === 'Thinking'
      this.reported = true
      this.emit({
        type: 'ready', agent: this.command.name ?? init.agentInfo?.title ?? init.agentInfo?.name ?? 'Agent',
        modes: thinkingTwice ? [] : modes, mode: thinkingTwice ? null : mode, settings: offered,
      })
      // Not awaited: opening is over once ready, however long the turn takes.
      const held = this.state.queued
      if (held) {
        this.stopped = false
        this.emit({ type: 'deliver' })
        void this.send(live, this.compose(held))
      }
    } catch (error) {
      this.crashed(live, message(error))
    }
  }

  /** While the agent is starting, one prompt is held for it, so that nobody has to wait to send. */
  async prompt(text: string): Promise<void> {
    const live = this.live
    if (!live || !text.trim()) return
    if (this.state.status === 'starting') {
      if (this.state.queued === null) this.emit({ type: 'queue', id: this.nextId(), text })
      return
    }
    if (this.state.status !== 'ready') return
    this.stopped = false
    this.emit({ type: 'prompt', id: this.nextId(), text })
    await this.send(live, this.compose(text))
  }

  /** More of the conversation was moved into this side chat; send it before the next prompt. */
  appendContext(text: string): void {
    if (text.trim()) this.pendingContext.push(text)
  }

  /** Waiting context goes ahead of the next prompt only. */
  private compose(text: string): string {
    if (this.pendingContext.length === 0) return text
    const context = this.pendingContext.join('\n\n')
    this.pendingContext = []
    this.onContextSent?.()
    return `${context}\n\n${text}`
  }

  private async send(live: Live, text: string): Promise<void> {
    live.prompted = true
    // Enter right after choosing a model must not run the turn on the old one.
    if (this.switching) {
      await this.switching
      if (this.live !== live) return
      if (this.stopped) return this.emit({ type: 'turnEnd', id: this.nextId(), notice: 'Stopped.' })
    }
    try {
      const result = await live.connection.agent.request(methods.agent.session.prompt, {
        sessionId: live.sessionId, prompt: [{ type: 'text', text }],
      })
      if (this.live !== live) return
      this.cancelWaiting()
      this.emit({ type: 'turnEnd', id: this.nextId(), notice: notice(result.stopReason, this.stopped) })
    } catch (error) {
      // A failed turn leaves the agent running, so the thread stays usable.
      if (this.live !== live) return
      // A closed connection means the agent is gone, not that one turn failed.
      if (live.connection.signal.aborted) return this.crashed(live, message(error))
      this.cancelWaiting()
      this.emit({ type: 'turnEnd', id: this.nextId(), notice: `The turn failed: ${brief(message(error))}`, signIn: signIn(message(error)) })
    }
  }

  async stop(): Promise<void> {
    const live = this.live
    if (this.state.queued !== null) return this.emit({ type: 'unqueue', id: this.nextId(), notice: 'Stopped before it was sent.' })
    if (!live || this.state.status !== 'running') return
    this.stopped = true
    this.cancelWaiting()
    await live.connection.agent.notify(methods.agent.session.cancel, { sessionId: live.sessionId })
  }

  answer(permissionId: string, optionId: string): void {
    const resolve = this.waiting.get(permissionId)
    if (!resolve) return
    this.waiting.delete(permissionId)
    this.emit({ type: 'permissionDone', id: permissionId })
    resolve({ outcome: { outcome: 'selected', optionId } })
  }

  async setMode(mode: string): Promise<void> {
    const live = this.live
    if (!live || !this.state.modes.some((m) => m.id === mode)) return
    await live.connection.agent.request(methods.agent.session.setMode, { sessionId: live.sessionId, modeId: mode })
    if (this.live === live) this.emit({ type: 'mode', mode })
  }

  /** Returns why it could not switch, or null. */
  async setOption(kind: OptionKind, value: string): Promise<string | null> {
    const live = this.live
    if (live && this.state.status === 'starting') return this.pick(live, kind, value)
    if (!live || this.state.status !== 'ready') return 'Wait for the agent to be ready.'
    const option = this.state.settings[kind]
    if (!option?.choices.some((c) => c.value === value)) return 'That choice is no longer offered.'
    const change = (this.switching ?? Promise.resolve()).then(() => this.configure(live, option.id, value))
    const settled: Promise<unknown> = change.catch(() => {}).then(() => { if (this.switching === settled) this.switching = null })
    this.switching = settled
    try {
      const offered = await change
      if (this.live === live) this.emit({ type: 'settings', settings: offered })
      return null
    } catch (error) {
      return `Could not switch: ${brief(reason(error))}`
    }
  }

  /** A choice from the remembered list, made before the agent has answered. */
  private async pick(live: Live, kind: OptionKind, value: string): Promise<string | null> {
    if (!this.state.settings[kind]?.choices.some((c) => c.value === value)) return 'That choice is no longer offered.'
    this.wanted[kind] = value
    delete this.refused[kind]
    this.emit({ type: 'settings', settings: preview(this.known, this.wanted)! })
    await this.opening
    // Gone, failed to start, or overtaken by a later pick: nothing to report about this one.
    if (this.live !== live || this.wanted[kind] !== value) return null
    if (this.state.settings[kind]?.current === value) return null
    return this.refused[kind] ?? 'That choice is no longer offered.'
  }

  private async configure(live: Live, configId: string, value: string) {
    const response = await live.connection.agent.request(methods.agent.session.setConfigOption, { sessionId: live.sessionId, configId, value })
    return settings(response.configOptions)
  }

  dispose(): void {
    const live = this.live
    if (!live) return
    this.live = null
    this.switching = null
    this.cancelWaiting()
    live.connection?.close()
    live.child.kill()
  }

  /** Drops the open folder from paths, so the file name stays visible. */
  private relative(title: string): string {
    const folder = this.state.folder
    if (!folder) return title
    // Agents report resolved paths, which differ from the opened one through symlinks.
    let real = folder
    try { real = realpathSync(folder) } catch {}
    // Only where a path starts, never in the middle of a longer one.
    return [real, folder].reduce((text, root) => {
      const prefix = `${root}/`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return text.replace(new RegExp(`(^|[\\s'"(])${prefix}(?=[^\\s'")])`, 'g'), '$1')
    }, title)
  }

  private crashed(live: Live, reason: string): void {
    if (this.live !== live) return
    this.live = null
    this.cancelWaiting()
    live.connection?.close()
    live.child.kill()
    if (this.state.queued !== null) this.emit({ type: 'unqueue', id: this.nextId(), notice: 'Not sent: the agent could not start.' })
    this.emit({ type: 'fail', error: [reason, live.stderr.trim()].filter(Boolean).join('\n') })
  }

  private cancelWaiting(): void {
    for (const resolve of this.waiting.values()) resolve({ outcome: { outcome: 'cancelled' } })
    this.waiting.clear()
  }

  private ask(live: Live, request: RequestPermissionRequest): Promise<RequestPermissionResponse> {
    if (this.live !== live) return Promise.resolve({ outcome: { outcome: 'cancelled' } })
    const id = this.nextId()
    const input = request.toolCall.rawInput as { plan?: unknown; method?: unknown; message?: unknown } | undefined
    const asks = this.question(request.toolCall)
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.emit({
        type: 'permission',
        permission: {
          id,
          ...asks,
          plan: typeof input?.plan === 'string' ? input.plan : null,
          options: request.options.map((o) => ({ id: o.optionId, name: o.name, kind: o.kind })),
        },
      })
    })
  }

  /** The card's short question, and verbatim what it is about: the user must see exactly what they approve. */
  private question(call: RequestPermissionRequest['toolCall']): { title: string; detail: string | null } {
    const input = call.rawInput as { plan?: unknown; method?: unknown; message?: unknown; command?: unknown; file_path?: unknown } | undefined
    const title = call.title ?? 'Allow this action?'
    // A dialog from a pi extension: its first line asks, the rest is what it asks about.
    if (input?.method === 'select' || input?.method === 'confirm') {
      const [first, ...rest] = title.split('\n')
      return { title: first!, detail: [rest.join('\n'), typeof input.message === 'string' ? input.message : ''].filter(Boolean).join('\n') || null }
    }
    if (typeof input?.plan === 'string') return { title: 'Approve this plan?', detail: null }
    const known = merge(this.calls.get(call.toolCallId) ?? {}, call)
    if (known.kind === 'execute' || this.commandCalls.has(call.toolCallId)) {
      return { title: 'Run this command?', detail: known.command ?? title }
    }
    const paths = call.locations?.map((l) => l.path).join('\n') || known.path
    if (known.kind === 'edit' && paths) {
      return { title: `${/^write\b/i.test(known.first ?? '') ? 'Write' : 'Edit'} this file?`, detail: paths }
    }
    if (known.kind === 'delete' && paths) return { title: 'Delete this file?', detail: paths }
    return { title, detail: null }
  }

  private update(live: Live, update: SessionUpdate): void {
    // Modes and options may change at any time; nothing else belongs in the thread before a prompt.
    if (!live.prompted && update.sessionUpdate !== 'current_mode_update' && update.sessionUpdate !== 'config_option_update') return
    if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
      const { text } = update.content
      if (text.trim() === live.banner?.trim()) return
      // A notification from the agent is not part of its reply.
      const meta = update._meta as { piAcp?: { notify?: unknown } } | null | undefined
      this.emit({ type: meta?.piAcp?.notify ? 'notice' : 'chunk', id: this.nextId(), text })
    } else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      if (update.kind === 'execute') this.commandCalls.add(update.toolCallId)
      // Command lines stay verbatim; other titles lose the folder prefix.
      const title = update.title && !this.commandCalls.has(update.toolCallId) ? this.relative(update.title) : update.title
      const call = merge(this.calls.get(update.toolCallId) ?? {}, update)
      this.calls.set(update.toolCallId, call)
      this.emit({ type: 'tool', id: update.toolCallId, title: title ?? undefined, status: update.status ?? undefined, ...detail(call, (path) => this.relative(path)) })
    } else if (update.sessionUpdate === 'current_mode_update') {
      this.emit({ type: 'mode', mode: update.currentModeId })
    } else if (update.sessionUpdate === 'config_option_update') {
      this.emit({ type: 'settings', settings: settings(update.configOptions) })
    }
  }
}

/** What was offered last time, showing what is about to be chosen. */
function preview(known: Settings | undefined, wanted: Chosen): Settings | undefined {
  if (!known) return undefined
  const { model, thinking } = known
  const current = wanted.model ?? model?.current
  return {
    model: model && { ...model, current: current! },
    // Which levels exist depends on the model, and only the cached model's are known.
    thinking: thinking && current === model?.current ? { ...thinking, current: wanted.thinking ?? thinking.current } : null,
  }
}

function notice(stopReason: string, stoppedByUser: boolean): string | null {
  if (stoppedByUser) return 'Stopped.'
  if (stopReason === 'end_turn') return null
  if (stopReason === 'cancelled') return 'The agent paused. Reply with what to do next.'
  return `The turn ended early: ${stopReason}.`
}

/** Recognised narrowly; anything else stays the agent's own words. */
function signIn(text: string): SignIn | undefined {
  const provider = /OAuth refresh failed for ([\w-]+)/.exec(text)?.[1]
  return provider || text.startsWith('Authentication required') ? { provider: provider ?? null } : undefined
}

/** ACP wraps what an agent threw as "Internal error", with the cause in its data. */
function reason(error: unknown): string {
  const data = (error as { data?: { details?: unknown } } | null)?.data
  return typeof data?.details === 'string' ? data.details : message(error)
}

/** Some providers put a whole stack trace in the message. */
function brief(text: string): string {
  return text.split(/\n|; details=| url=/)[0]!
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
