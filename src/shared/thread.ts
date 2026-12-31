/** The agents a thread can use. A thread keeps its agent for life. */
export const AGENTS = { pi: 'pi', claude: 'Claude', opencode: 'OpenCode' } as const
export type AgentName = keyof typeof AGENTS
export const DEFAULT_AGENT: AgentName = 'pi'

/** pi has no permission modes; what it offers in their place is how hard to think. */
export const modeKind = (modes: Mode[]): 'Mode' | 'Thinking' =>
  modes.length > 0 && modes.every((m) => m.name.startsWith('Thinking: ')) ? 'Thinking' : 'Mode'

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed'
/** What a tool call did, for its row: "Edit src/a.ts +2 −1". */
export interface ToolDetail { verb?: string; target?: string; added?: number; removed?: number }
/** A turn that failed for want of a login. */
export interface SignIn { provider: string | null }

export type Item =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'agent'; id: string; text: string }
  // The optional parts are absent from threads saved by earlier versions.
  | ({ kind: 'tool'; id: string; title: string; status: ToolStatus } & ToolDetail)
  | { kind: 'notice'; id: string; text: string; signIn?: SignIn }

export interface PermissionOption { id: string; name: string; kind: string }
export interface Permission { id: string; title: string; detail: string | null; plan: string | null; options: PermissionOption[] }
export interface Mode { id: string; name: string }

export interface Choice { value: string; name: string; provider: string | null; detail: string | null }
export interface Setting { id: string; current: string; choices: Choice[] }
/** What can be chosen about who answers. */
export interface Settings { model: Setting | null; thinking: Setting | null }
export type OptionKind = keyof Settings
/** A choice to apply when an agent opens. */
export type Chosen = Partial<Record<OptionKind, string>>

export interface ThreadState {
  folder: string | null
  agent: string | null
  status: 'idle' | 'starting' | 'ready' | 'running' | 'error'
  items: Item[]
  permissions: Permission[]
  modes: Mode[]
  mode: string | null
  settings: Settings
  error: string | null
  /** A prompt sent while the agent was starting, to go as soon as it is ready. Absent where none can be held. */
  queued?: string | null
  /** One that could not go, to be put back in the composer. */
  unsent: string | null
}

export const initialState: ThreadState = {
  folder: null, agent: null, status: 'idle', items: [], permissions: [], modes: [], mode: null, settings: { model: null, thinking: null }, error: null, queued: null, unsent: null,
}

export type Event =
  | { type: 'open'; folder: string; items?: Item[]; settings?: Settings }
  | { type: 'notice'; id: string; text: string }
  | { type: 'ready'; agent: string; modes: Mode[]; mode: string | null; settings?: Settings }
  | { type: 'settings'; settings: Settings }
  | { type: 'prompt'; id: string; text: string }
  | { type: 'queue'; id: string; text: string }
  | { type: 'deliver' }
  | { type: 'unqueue'; id: string; notice: string }
  | { type: 'chunk'; id: string; text: string }
  | ({ type: 'tool'; id: string; title?: string; status?: ToolStatus } & ToolDetail)
  | { type: 'permission'; permission: Permission }
  | { type: 'permissionDone'; id: string }
  | { type: 'mode'; mode: string }
  | { type: 'turnEnd'; id: string; notice: string | null; signIn?: SignIn }
  | { type: 'fail'; error: string }

export function reduce(state: ThreadState, event: Event): ThreadState {
  switch (event.type) {
    case 'open':
      return { ...initialState, folder: event.folder, status: 'starting', items: event.items ?? [], settings: event.settings ?? initialState.settings }
    case 'notice':
      return { ...state, items: [...state.items, { kind: 'notice', id: event.id, text: event.text }] }
    case 'ready':
      return { ...state, status: 'ready', agent: event.agent, modes: event.modes, mode: event.mode, settings: event.settings ?? state.settings }
    case 'settings':
      return { ...state, settings: event.settings }
    case 'prompt':
      return { ...state, status: 'running', error: null, unsent: null, items: [...state.items, { kind: 'user', id: event.id, text: event.text }] }
    case 'queue':
      return { ...state, queued: event.text, unsent: null, items: [...state.items, { kind: 'user', id: event.id, text: event.text }] }
    case 'deliver':
      return { ...state, status: 'running', queued: null }
    case 'unqueue':
      return { ...state, queued: null, unsent: state.queued ?? null, items: [...state.items, { kind: 'notice', id: event.id, text: event.notice }] }
    case 'chunk': {
      const last = state.items.at(-1)
      const items: Item[] = last?.kind === 'agent'
        ? [...state.items.slice(0, -1), { ...last, text: last.text + event.text }]
        : [...state.items, { kind: 'agent', id: event.id, text: event.text }]
      return { ...state, items }
    }
    case 'tool': {
      const { type: _, id: __, title: ___, status: ____, ...detail } = event
      const found = state.items.some((i) => i.kind === 'tool' && i.id === event.id)
      const items: Item[] = found
        ? state.items.map((i) => i.kind === 'tool' && i.id === event.id
            ? { ...i, ...detail, title: event.title ?? i.title, status: event.status ?? i.status }
            : i)
        : [...state.items, { ...detail, kind: 'tool', id: event.id, title: event.title ?? 'Tool', status: event.status ?? 'pending' }]
      return { ...state, items }
    }
    case 'permission':
      return { ...state, permissions: [...state.permissions, event.permission] }
    case 'permissionDone':
      return { ...state, permissions: state.permissions.filter((p) => p.id !== event.id) }
    case 'mode':
      return { ...state, mode: event.mode }
    case 'turnEnd': {
      const items: Item[] = event.notice
        ? [...state.items, { kind: 'notice', id: event.id, text: event.notice, ...(event.signIn && { signIn: event.signIn }) }]
        : state.items
      return { ...state, status: 'ready', permissions: [], items }
    }
    case 'fail':
      return { ...state, status: 'error', error: event.error, permissions: [] }
  }
}

/** The first prompt names the thread. */
export function threadTitle(state: Pick<ThreadState, 'items'>): string {
  const first = state.items.find((i) => i.kind === 'user')
  return first?.kind === 'user' ? first.text.split('\n')[0]! : 'New thread'
}

/** A piece of conversation moved into a side chat. */
export type ContextKind = 'user' | 'agent' | 'tool' | 'notice'
export interface ContextSegment {
  kind: ContextKind
  text: string
  /** Waiting for the side chat's next prompt to carry it to the agent. */
  pending?: boolean
}

/** What the interface calls each part of a moved selection. */
export function contextRole(kind: ContextKind): string {
  return kind === 'user' ? 'You' : kind === 'agent' ? 'Assistant' : kind === 'tool' ? 'Tool' : 'Notice'
}

/** A side chat is named after the first part of the conversation moved into it. */
export function sideChatTitle(segments: ContextSegment[], parentTitle: string): string {
  const first = segments.find((s) => s.kind === 'user') ?? segments[0]
  const text = first?.text.split('\n')[0]!.trim() ?? ''
  return `Side chat: ${text || parentTitle || 'New thread'}`
}

/** The selected part of a conversation, as the side chat's agent receives it once. */
export function sideChatContext(segments: ContextSegment[]): string {
  const lines = segments.map((s) => `${s.kind === 'user' ? 'User' : s.kind === 'agent' ? 'Assistant' : s.kind === 'tool' ? 'Tool' : 'Notice'}: ${s.text}`)
  return ['The following part of an earlier conversation was moved into this side chat as context:', '', ...lines, '', '---'].join('\n')
}

export interface ThreadInfo {
  id: string
  title: string
  agent: AgentName
  running: boolean
  waiting: boolean
  /** Its place among all threads: higher was used later. */
  used: number
  /** When its last turn started or ended, if known. */
  updated?: number
  /** The thread this side chat was moved out of. */
  parentId?: string
  /** The git branch backing this thread's worktree, e.g. `planflow/<uuid>`. */
  branch?: string
}

/** The side chat open in the right pane, if any. */
export interface SideChatState {
  id: string
  parentId: string
  title: string
  agent: AgentName
  context: ContextSegment[]
  thread: ThreadState
}

export interface WorkspaceInfo {
  path: string
  name: string
  /** The path as shown to a person, with the user's home folder as ~. */
  label: string
  home: boolean
  threads: ThreadInfo[]
}

export interface AppState {
  /** A deleted thread that can still be restored. */
  deleted?: { id: string; title: string } | null
  /** Home first, then the most recently used. */
  workspaces: WorkspaceInfo[]
  activeId: string | null
  /** The active thread's agent. */
  agent: AgentName
  /** Models last picked for that agent, newest first. */
  recent: string[]
  thread: ThreadState
  /** The side chat open in the right pane, if any. */
  sideChat?: SideChatState | null
}

export const initialApp: AppState = { workspaces: [], activeId: null, agent: DEFAULT_AGENT, recent: [], thread: initialState, sideChat: null }
