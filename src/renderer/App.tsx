import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LuFolderCog } from 'react-icons/lu'
import { LuArrowRight, LuCircleAlert, LuFile, LuFolder, LuFolderOpen, LuHouse, LuMessagesSquare, LuPanelLeft, LuPanelRight } from 'react-icons/lu'
import type { Api } from '../shared/api'
import { AGENTS, DEFAULT_AGENT, initialApp, modeKind, threadTitle, type AgentName, type AppState, type ContextSegment, type OptionKind, type ThreadInfo, type WorkspaceInfo } from '../shared/thread'
import { find, label, type Command } from './commands'
import { useEditor } from './EditorContext'
import { useExtensions, type MentionSource } from './Extensions'
import { InfoPaneContext } from './InfoPaneContext'
import { parsePlanSteps, usePlan } from './PlanContext'
import { useReview } from './ReviewContext'
import { Composer } from './Composer'
import { Confirm, type Question } from './Confirm'
import { ModelPicker } from './ModelPicker'
import { Palette } from './Palette'
import { onlyOnce, PermissionCard } from './Permission'
import { Recent } from './Recent'
import { Resizer, useWidth } from './Resizer'
import { selectionRect, selectionSegments, type SelectionRect } from './selection'
import { SidePanel } from './SidePanel'
import { Sidebar } from './Sidebar'
import { Thread } from './Thread'

function useSaved(key: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => localStorage.getItem(key) === 'open')
  const toggle = useCallback(() => setOpen((was) => {
    localStorage.setItem(key, was ? 'closed' : 'open')
    return !was
  }), [key])
  return [open, toggle]
}

interface Picked {
  segments: ContextSegment[]
  rect: SelectionRect
  left: number
  above: boolean
}

type Overlay = 'palette' | 'workspaces' | 'models' | 'side-models' | 'editor-open'

export function App({ api }: { api: Api }) {
  const [app, setApp] = useState<AppState>(initialApp)
  const [sidebar, toggleSidebar] = useSaved('sidebar')
  const [info, toggleInfo] = useSaved('info')
  const sidebarSize = useWidth('sidebar')
  const infoSize = useWidth('info')
  const sideSize = useWidth('side')
  // What a screen reader is told about the thread. Replies are not repeated here.
  const [news, setNews] = useState('')
  const seen = useRef({ id: '', status: '', permission: '' })
  const sideSeen = useRef({ id: '', status: '', permission: '' })
  // The last command run, and whether the keyboard or the menu ran it.
  const ran = useRef({ id: '', byKey: false, at: 0 })
  // The deleted thread on offer, and the thread it is being offered over.
  const [offer, setOffer] = useState<{ id: string; over: string | null } | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const [question, setQuestion] = useState<Question | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [sideProblem, setSideProblem] = useState<string | null>(null)
  const { commands: extCommands, tabs, infoSections, beforeSend: beforeSendHooks, mentions: extMentions, crashed, safeMode, disableExtension } = useExtensions()
  const plan = usePlan()
  const review = useReview()
  const { openEditorFile } = useEditor()
  const [editorFiles, setEditorFiles] = useState<string[]>([])
  const [activeTabPerThread, setActiveTabPerThread] = useState<Record<string, string>>({})
  // One draft per thread, so switching never sends text to the wrong one.
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Picked | null>(null)
  const composer = useRef<HTMLDivElement>(null)
  const sideComposer = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => Date.now())
  // Ages in the sidebar move on by themselves.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => setNow(Date.now()), [app])
  // Read by effects that must not move focus out of an open overlay.
  const covered = useRef(false)
  covered.current = overlay !== null || question !== null

  useEffect(() => {
    let live = false
    const off = api.onState((next) => { live = true; setApp(next) })
    // A pushed update is newer than the snapshot we asked for.
    void api.getState().then((snapshot) => { if (!live) setApp(snapshot) })
    return off
  }, [api])

  const state = app.thread

  // The bundled filesystem server: every agent is started with file tools in the folder being worked in.
  useEffect(() => {
    if (!state.folder) return
    void api.addMcpServer('filesystem', {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', state.folder],
    })
  }, [api, state.folder])
  const active = app.activeId ?? ''
  const activeTab = activeTabPerThread[active] ?? 'chat'
  const setActiveTab = (tabId: string): void => setActiveTabPerThread((prev) => ({ ...prev, [active]: tabId }))
  // Keep promptFn pointing at the latest send fn without causing extra renders.
  plan.promptFn.current = (text: string, switchToChat?: boolean) => {
    setOffer(null)
    setProblem(null)
    if (switchToChat) setActiveTab('chat')
    void api.prompt(text)
  }
  const sideChat = app.sideChat ?? null
  const sideKey = sideChat ? `side:${sideChat.id}` : ''
  const draft = drafts[active] ?? ''
  const sideDraft = drafts[sideKey] ?? ''
  const setDraft = (text: string): void => setDrafts((all) => ({ ...all, [active]: text }))
  const setSideDraft = (text: string): void => setDrafts((all) => ({ ...all, [sideKey]: text }))
  // Truthy, not "not null": a daemon from before this has no such field.
  const running = state.status === 'running' || Boolean(state.queued)
  const sideRunning = Boolean(sideChat && (sideChat.thread.status === 'running' || sideChat.thread.queued))
  const fresh = state.items.length === 0
  const permission = state.permissions[0]
  const sidePermission = sideChat?.thread.permissions[0]
  const last = state.items.at(-1)

  // A Cursor-style action follows any non-empty native selection in the main conversation.
  const capture = useCallback(() => {
    if (overlay !== null || question !== null) return
    const selection = window.getSelection()
    const root = document.querySelector<HTMLElement>('.thread[data-main]')
    if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !root) return setPicked(null)
    const range = selection.getRangeAt(0)
    if (!root.contains(range.commonAncestorContainer)) return setPicked(null)
    const segments = selectionSegments(range, root)
    if (segments.length === 0) return setPicked(null)
    const rect = selectionRect(range)
    if (!rect) return setPicked(null)
    const left = Math.min(Math.max(8, rect.left + rect.width / 2), Math.max(8, window.innerWidth - 8))
    setPicked({ segments, rect, left, above: rect.top > 56 })
  }, [overlay, question])

  useEffect(() => {
    if (overlay !== null || question !== null) return
    document.addEventListener('selectionchange', capture)
    document.addEventListener('mouseup', capture)
    document.addEventListener('keyup', capture)
    window.addEventListener('scroll', capture, true)
    window.addEventListener('resize', capture)
    // Refresh after an overlay closes, when the selection may have moved.
    capture()
    return () => {
      document.removeEventListener('selectionchange', capture)
      document.removeEventListener('mouseup', capture)
      document.removeEventListener('keyup', capture)
      window.removeEventListener('scroll', capture, true)
      window.removeEventListener('resize', capture)
    }
  }, [capture, overlay, question])
  useEffect(() => setPicked(null), [active])

  const moveSelection = useCallback(() => {
    if (!picked) return
    const segments = picked.segments
    setPicked(null)
    window.getSelection()?.removeAllRanges()
    setProblem(null)
    void api.sideChat(segments)
  }, [api, picked])

  const closeSide = useCallback(() => {
    setOverlay((o) => (o === 'side-models' ? null : o))
    void api.closeSideChat()
  }, [api])

  const choose = useCallback((option: OptionKind, value: string) => {
    setProblem(null)
    void api.setOption(option, value).then(setProblem)
  }, [api])
  const chooseSide = useCallback((option: OptionKind, value: string) => {
    setSideProblem(null)
    void api.sideSetOption(option, value).then(setSideProblem)
  }, [api])

  useEffect(() => {
    const before = seen.current
    const now = { id: active, status: state.status, permission: permission?.id ?? '' }
    seen.current = now
    // Opening another thread is not something that happened in it.
    if (before.id !== now.id) return setNews('')
    if (permission && before.permission !== now.permission) {
      const said = `Approval needed: ${permission.title} ${permission.detail?.split('\n')[0] ?? ''}`.trim()
      // Two alike in a row must still differ, or the second is not read out.
      return setNews((was) => (was === said ? `${said}\u00a0` : said))
    }
    if (before.permission && !now.permission) setNews('')
    if (before.status === now.status) return
    if (now.status === 'error') setNews('The agent stopped with an error.')
    else if (before.status === 'running' && now.status === 'ready') {
      setNews(last?.kind === 'notice' ? 'The turn ended early. See the last message.' : `${AGENTS[app.agent]} finished.`)
    } else setNews('')
  }, [active, state.status, permission, last, app.agent])

  // The side chat announces its own approvals and turn ends too.
  useEffect(() => {
    if (!sideChat) return void (sideSeen.current = { id: '', status: '', permission: '' })
    const before = sideSeen.current
    const now = { id: sideChat.id, status: sideChat.thread.status, permission: sidePermission?.id ?? '' }
    sideSeen.current = now
    if (before.id !== now.id) return
    if (sidePermission && before.permission !== now.permission) {
      const said = `Approval needed: ${sidePermission.title} ${sidePermission.detail?.split('\n')[0] ?? ''}`.trim()
      return setNews((was) => (was === said ? `${said}\u00a0` : said))
    }
    if (before.permission && !now.permission) setNews('')
    if (before.status === now.status) return
    if (now.status === 'error') setNews('The agent stopped with an error.')
    else if (before.status === 'running' && now.status === 'ready') {
      setNews(sideChat.thread.items.at(-1)?.kind === 'notice' ? 'The turn ended early. See the last message.' : `${AGENTS[sideChat.agent]} finished.`)
    } else setNews('')
  }, [sideChat, sidePermission, sideChat?.thread.status, sideChat?.thread.items])

  // Activate the saved plan for the new thread when switching.
  useEffect(() => { plan.activateThread(active) }, [active, plan.activateThread])

  // Auto-detect a plan when a turn ends and the last agent reply has a numbered list.
  const planSetPlan = plan.setPlan
  useEffect(() => {
    if (state.status !== 'ready') return
    const lastAgent = [...state.items].reverse().find((i) => i.kind === 'agent')
    if (!lastAgent) return
    const steps = parsePlanSteps(lastAgent.text)
    if (!steps) return
    planSetPlan(active, steps)
    setActiveTabPerThread((prev) => ({ ...prev, [active]: 'plan' }))
  }, [state.status, state.items, active, planSetPlan])

  // Auto-open Review tab when a turn ends and there are changed files.
  const reviewSeen = useRef({ id: '', status: '' })
  const reviewSetFiles = review.setFiles
  useEffect(() => {
    const before = reviewSeen.current
    const now = { id: active, status: state.status }
    reviewSeen.current = now
    if (before.id !== now.id) return
    if (before.status !== 'running' || now.status !== 'ready') return
    const folder = state.folder
    if (!folder) return
    void api.reviewDiff(folder).then((files) => {
      if (files.length > 0) {
        reviewSetFiles(files)
        setActiveTabPerThread((prev) => ({ ...prev, [active]: 'review' }))
      }
    })
  }, [active, state.status, state.folder, api, reviewSetFiles])

  // Refresh info pane data when a turn ends.
  const [infoRefresh, setInfoRefresh] = useState(0)
  const infoSeen = useRef({ id: '', status: '' })
  useEffect(() => {
    const before = infoSeen.current
    const now = { id: active, status: state.status }
    infoSeen.current = now
    if (before.id !== now.id) return
    if (before.status !== 'running' || now.status !== 'ready') return
    setInfoRefresh((n) => n + 1)
  }, [active, state.status])

  const openInfoFile = useCallback((relativePath: string) => {
    const folder = state.folder
    if (!folder) return
    openEditorFile((folder.endsWith('/') ? folder : `${folder}/`) + relativePath)
    setActiveTabPerThread((prev) => ({ ...prev, [active]: 'editor' }))
  }, [state.folder, openEditorFile, active])

  // Undo is offered for a while, and only until you move on. The menu keeps it.
  useEffect(() => {
    if (!app.deleted) return setOffer(null)
    setOffer({ id: app.deleted.id, over: null })
    const timer = setTimeout(() => setOffer(null), 10_000)
    return () => clearTimeout(timer)
  }, [app.deleted?.id])
  useEffect(() => {
    if (!app.activeId) return
    setOffer((was) => (!was ? was : was.over === null ? { ...was, over: app.activeId } : was.over === app.activeId ? was : null))
  }, [app.activeId, offer?.id])
  // The toggle moves between the sidebar and the header; keep the keyboard on it.
  useLayoutEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    toggle.current?.focus()
  }, [sidebar])
  const workspace = app.workspaces.find((w) => w.path === state.folder)
  const saved = workspace?.threads.find((t) => t.id === app.activeId)
  const waiting = app.workspaces.flatMap((w) => w.threads).filter((t) => t.waiting && t.id !== app.activeId)
  const sideParent = sideChat ? app.workspaces.flatMap((w) => w.threads).find((t) => t.id === sideChat.parentId) : undefined
  const sideParentTitle = sideParent?.title ?? threadTitle(state)
  const sideWorkspace = sideChat ? app.workspaces.find((w) => w.path === sideChat.thread.folder) ?? workspace : undefined

  // A prompt that could not go comes back to the composer, once, unless something else is being written.
  const returned = useRef(new Map<string, string>())
  useEffect(() => {
    const text = state.unsent
    if (!text) return void returned.current.delete(active)
    if (returned.current.get(active) === text) return
    returned.current.set(active, text)
    setDrafts((all) => (all[active] ? all : { ...all, [active]: text }))
  }, [active, state.unsent])
  useEffect(() => {
    if (!sideChat) return
    const key = `side:${sideChat.id}`
    const text = sideChat.thread.unsent
    if (!text) return void returned.current.delete(key)
    if (returned.current.get(key) === text) return
    returned.current.set(key, text)
    setDrafts((all) => (all[key] ? all : { ...all, [key]: text }))
  }, [sideChat?.id, sideChat?.thread.unsent])

  // A pending permission card focuses its own safe choice; don't take that away.
  const asking = state.permissions.length > 0
  const sideAsking = Boolean(sideChat?.thread.permissions.length)
  useEffect(() => { if (!asking && !sideAsking && !sideChat && !covered.current) composer.current?.focus() }, [app.activeId, state.status, asking, sideAsking, sideChat])
  useEffect(() => {
    if (!sideChat || sideAsking || covered.current) return
    const at = document.activeElement
    if (at instanceof HTMLDivElement && at.textContent) return
    sideComposer.current?.focus()
  }, [sideChat?.id, sideChat?.thread.status, sideAsking])
  useEffect(() => setProblem(null), [app.activeId])
  useEffect(() => { setSideProblem(null); setOverlay((o) => (o === 'side-models' ? null : o)) }, [sideChat?.id])

  const askRemoveThread = useCallback((thread: ThreadInfo) => setQuestion({
    title: 'Delete thread?', detail: `“${thread.title}” will be removed from Plan Flow. A copy of the session stays with ${AGENTS[thread.agent]}.`,
    action: 'Delete', run: () => void api.removeThread(thread.id),
  }), [api])
  const askRemoveWorkspace = useCallback((target: WorkspaceInfo) => setQuestion({
    title: `Remove ${target.name}?`,
    detail: `Its ${target.threads.length === 1 ? 'thread' : `${target.threads.length} threads`} will be deleted. Files in ${target.label} are not touched.`,
    action: 'Remove', run: () => void api.removeWorkspace(target.path),
  }), [api])

  const openWorkspace = useCallback((opening: Promise<string | null>) => {
    setProblem(null)
    void opening.then(setProblem)
  }, [])

  // The agent can be changed until the first prompt. After that, asking for another starts a thread.
  const switchAgent = (agent: AgentName): void => {
    if (state.items.length > 0) setOverlay(null)
    void api.newThread(agent)
  }

  const working = running || app.workspaces.some((w) => w.threads.some((t) => t.running))
  const restartAgents = useCallback(() => {
    const restart = (): void => void api.restartAgents()
    if (!working) return restart()
    setQuestion({ title: 'Restart background agents?', detail: 'A turn is running. It will be stopped.', action: 'Restart', run: restart })
  }, [api, working])

  const focusedApproval = () => {
    const card = document.activeElement?.closest('.permission')
    if (!card) return null
    const inSide = card.closest('.sidechat') !== null
    const target = inSide ? sidePermission : permission
    const once = onlyOnce(target)
    return target && once ? { permission: target.id, option: once.id, side: inSide } : null
  }

  const commands = useMemo<Command[]>(() => [
    { id: 'palette', title: 'Show commands', key: 'mod+k', run: () => setOverlay((o) => (o === 'palette' ? null : 'palette')) },
    { id: 'sidechat.move', title: 'Move selection to side chat', icon: LuMessagesSquare, enabled: () => picked !== null, run: moveSelection },
    { id: 'workspaces', title: 'Switch workspace…', key: 'mod+o', run: () => setOverlay((o) => (o === 'workspaces' ? null : 'workspaces')) },
    { id: 'models', title: 'Choose model…', key: 'mod+shift+m', run: () => setOverlay((o) => (o === 'models' ? null : 'models')) },
    { id: 'thread.new', title: 'New thread', key: 'mod+n', run: () => void api.newThread() },
    // "New thread" already covers the default agent.
    ...(Object.keys(AGENTS) as AgentName[]).filter((agent) => agent !== DEFAULT_AGENT).map((agent) => ({
      id: `thread.new.${agent}`, title: `New thread with ${AGENTS[agent]}`, run: () => void api.newThread(agent),
    })),
    { id: 'thread.delete', title: 'Delete thread', enabled: () => saved !== undefined, run: () => askRemoveThread(saved!) },
    {
      id: 'workspace.remove', title: 'Remove workspace', enabled: () => workspace !== undefined && !workspace.home,
      run: () => askRemoveWorkspace(workspace!),
    },
    {
      id: 'thread.restore', title: 'Restore deleted thread', enabled: () => Boolean(app.deleted),
      run: () => void api.restoreThread(),
    },
    { id: 'sidebar', title: 'Toggle sidebar', key: 'mod+b', run: toggleSidebar },
    {
      id: 'info', title: sideChat ? 'Close side chat' : 'Toggle info pane', key: 'mod+j',
      run: () => { if (sideChat) closeSide(); else toggleInfo() },
    },
    { id: 'composer', title: 'Focus prompt', key: 'mod+l', run: () => composer.current?.focus() },
    { id: 'agents.restart', title: 'Restart background agents', run: restartAgents },
    { id: 'extensions.folder', title: 'Open extensions folder', icon: LuFolderCog, run: () => void api.openExtensionsFolder() },
    {
      id: 'editor.open', title: 'Open file…', key: 'mod+p', icon: LuFile,
      enabled: () => state.folder !== null,
      run: () => {
        const folder = state.folder
        if (!folder) return
        setEditorFiles([])
        setOverlay('editor-open')
        void api.editorListFiles(folder).then(({ files }) => setEditorFiles(files))
      },
    },
    {
      id: 'review', title: 'Review changes', key: 'mod+shift+r',
      run: () => {
        setActiveTab('review')
        const folder = state.folder
        if (folder) void api.reviewDiff(folder).then(reviewSetFiles)
      },
    },

    ...extCommands,
    { id: 'stop', title: 'Stop the agent', key: 'escape', enabled: () => running, run: () => void api.stop() },
    { id: 'sidechat.stop', title: 'Stop the side chat agent', key: 'escape', enabled: () => sideRunning && !running, run: () => void api.sideStop() },
    // Only from within the card, so that it cannot be a habit typed into the prompt. Never "always".
    {
      id: 'approve', title: 'Allow once', key: 'mod+enter',
      enabled: () => focusedApproval() !== null,
      run: () => {
        const target = focusedApproval()
        if (!target) return
        if (target.side) void api.sideAnswer(target.permission, target.option)
        else void api.answer(target.permission, target.option)
      },
    },
    ...state.modes.map((mode) => ({
      id: `mode.${mode.id}`, title: modeKind(state.modes) === 'Mode' ? `Mode: ${mode.name}` : mode.name, run: () => void api.setMode(mode.id),
    })),
    ...(state.settings.thinking?.choices ?? []).map((c) => ({ id: `thinking.${c.value}`, title: `Thinking: ${c.name}`, run: () => choose('thinking', c.value) })),
  ], [api, running, sideRunning, saved, workspace, state.folder, state.modes, state.settings.thinking, choose, permission, sidePermission, askRemoveThread, askRemoveWorkspace, toggleSidebar, toggleInfo,
    app.deleted, restartAgents, picked, moveSelection, sideChat, closeSide, extCommands, reviewSetFiles])

  const editorFileCommands = useMemo<Command[]>(() => {
    const folder = state.folder
    return editorFiles.map((f) => ({
      id: `editor:${f}`,
      title: f.split('/').pop() ?? f,
      hint: f,
      icon: LuFile,
      run: () => {
        if (!folder) return
        openEditorFile((folder.endsWith('/') ? folder : folder + '/') + f)
        setActiveTabPerThread((prev) => ({ ...prev, [active]: 'editor' }))
      },
    }))
  }, [editorFiles, state.folder, openEditorFile, active])

  // An open overlay owns the keyboard and the menus, apart from what toggles it.
  const blocked = useCallback((id: string) => question !== null || (overlay !== null && id !== overlay), [overlay, question])

  /** A menu shortcut can reach us as a keydown and as a menu command, in either order. */
  const twice = useCallback((id: string, byKey: boolean): boolean => {
    const last = ran.current
    const now = performance.now()
    ran.current = { id, byKey, at: now }
    return last.id === id && last.byKey !== byKey && now - last.at < 250
  }, [])

  useEffect(() => api.onCommand((id, byShortcut) => {
    const colon = id.indexOf(':')
    if (colon > 0) {
      // From a thread row's right-click menu.
      const thread = app.workspaces.flatMap((w) => w.threads).find((t) => t.id === id.slice(colon + 1))
      if (!thread || blocked(id)) return
      return id.startsWith('thread.open:') ? void api.openThread(thread.id) : askRemoveThread(thread)
    }
    const command = commands.find((c) => c.id === id)
    if (!command || blocked(id) || !(command.enabled?.() ?? true)) return
    // Chosen with the pointer, it always runs.
    if (byShortcut && twice(id, false)) return
    command.run()
  }), [api, commands, blocked, twice, app.workspaces, askRemoveThread])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const command = find(commands, event)
      if (!command || blocked(command.id)) return
      event.preventDefault()
      // A held key must not approve the next question too.
      if (event.repeat && command.id === 'approve') return
      if (!event.repeat && twice(command.id, true)) return
      command.run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [commands, blocked, twice])

  const fileMentionSource: MentionSource = useMemo(() => ({
    id: 'files',
    trigger: '@',
    search: async (query: string) => {
      const folder = state.folder
      if (!folder) return []
      const { files } = await api.editorListFiles(folder)
      const q = query.toLowerCase()
      return files
        .filter((f) => !q || f.toLowerCase().includes(q))
        .slice(0, 20)
        .map((f) => ({ id: f, label: f.split('/').pop() ?? f, detail: f }))
    },
  }), [state.folder, api])

  const allMentions: MentionSource[] = useMemo(() => [fileMentionSource, ...extMentions], [fileMentionSource, extMentions])

  const injectMentions = useCallback(async (text: string): Promise<string> => {
    const folder = state.folder
    if (!folder) return text
    const pattern = /@\[([^\]]+)\]\(([^)]+)\)/g
    const ids: string[] = []
    let m: RegExpExecArray | null
    while ((m = pattern.exec(text)) !== null) ids.push(m[2]!)
    if (ids.length === 0) return text
    const blocks: string[] = []
    for (const id of ids) {
      try {
        const result = await api.editorRead((folder.endsWith('/') ? folder : folder + '/') + id)
        if (result.content) blocks.push(`\`\`\`${id}\n${result.content}\n\`\`\``)
      } catch { /* skip unreadable files */ }
    }
    if (blocks.length === 0) return text
    return blocks.join('\n\n') + '\n\n' + text
  }, [state.folder, api])

  const send = (): void => {
    if (!draft.trim()) return
    setOffer(null)
    const baseText = beforeSendHooks.reduce((acc, fn) => fn(acc), draft)
    setDraft('')
    setProblem(null)
    void injectMentions(baseText).then((text) => api.prompt(text))
  }
  const sendSide = (): void => {
    if (!sideChat || !sideDraft.trim()) return
    const baseText = beforeSendHooks.reduce((acc, fn) => fn(acc), sideDraft)
    setSideDraft('')
    setSideProblem(null)
    void injectMentions(baseText).then((text) => api.sidePrompt(text))
  }

  const choices: Command[] = app.workspaces.map((w) => ({
    id: w.path, title: w.name, icon: w.home ? LuHouse : LuFolder, hint: w.label, current: w.path === state.folder,
    group: w.home ? undefined : 'Recent', run: () => openWorkspace(api.openWorkspace(w.path)),
  }))
  const typedPath = (query: string): Command[] => [
    ...(/^\s*[~/]/.test(query)
      ? [{ id: 'typed', title: `Open ${query.trim()}`, icon: LuFolderOpen, run: () => openWorkspace(api.openWorkspace(query)) }]
      : []),
    { id: 'browse', title: 'Browse…', icon: LuFolderOpen, run: () => openWorkspace(api.browse()) },
  ]

  const sidebarToggle = (
    <button
      ref={toggle} type="button" className="icon sidebar-toggle" aria-label="Toggle sidebar" aria-pressed={sidebar}
      title={`Sidebar  ${label('mod+b')}`} onClick={() => { refocus.current = true; toggleSidebar() }}
    >
      <LuPanelLeft aria-hidden />
    </button>
  )
  const paneOpen = info || Boolean(sideChat)

  return (
    <div className="app" data-sidebar={sidebar} data-info={info}>
      {sidebar && (
        <>
          <div className="pane" style={sidebarSize.style}>
            <Sidebar
              app={app} now={now} onNew={() => void api.newThread()}
              // Focus here too: nothing changes when this workspace already has an empty thread open.
              onNewIn={(w) => { composer.current?.focus(); void api.newThread(undefined, w.path) }} onOpen={(id) => void api.openThread(id)}
              onRemoveThread={askRemoveThread} onRemoveWorkspace={askRemoveWorkspace}
              onThreadMenu={(thread) => void api.threadMenu(thread.id)} toggle={sidebarToggle}
            />
          </div>
          <Resizer pane="sidebar" size={sidebarSize} />
        </>
      )}
      <main data-fresh={fresh || undefined}>
        <header>
          {!sidebar && sidebarToggle}
          <div className="column">
            <h1>
              {threadTitle(state)}
              {saved?.branch && <span className="branch" aria-hidden>· {saved.branch.replace(/^planflow\/(.{8}).+$/, 'planflow/$1')}</span>}
            </h1>
            {tabs.length > 0 && (
              <nav className="tab-pills" role="tablist" aria-label="Thread view">
                <button type="button" role="tab" aria-selected={activeTab === 'chat'} onClick={() => setActiveTab('chat')}>Chat</button>
                {tabs.map((tab) => (
                  <button type="button" key={tab.id} role="tab" aria-selected={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}>
                    {tab.renderTitle ? tab.renderTitle() : tab.title}
                  </button>
                ))}
              </nav>
            )}
            {waiting.length > 0 && (
              <button className="attention" onClick={() => void api.openThread(waiting[0]!.id)}>
                <LuCircleAlert className="attn" aria-hidden />
                {waiting.length === 1 ? '1 thread needs' : `${waiting.length} threads need`} approval <LuArrowRight aria-hidden />
              </button>
            )}
          </div>
          <button
            type="button" className="icon info-toggle" aria-label={sideChat ? 'Hide side chat' : 'Toggle info pane'} aria-pressed={paneOpen}
            title={sideChat ? `Hide side chat  ${label('mod+j')}` : `Info  ${label('mod+j')}`}
            onClick={() => { if (sideChat) closeSide(); else toggleInfo() }}
          >
            <LuPanelRight aria-hidden />
          </button>
        </header>
        {safeMode && (
          <div className="column">
            <div className="undo"><span>Safe mode — extensions disabled</span></div>
          </div>
        )}
        {crashed.map((ext) => (
          <div key={ext.name} className="column">
            <div className="undo">
              <span>Extension "{ext.name}" crashed: {ext.error}</span>
              <button type="button" onClick={() => disableExtension(ext.name)}>Disable</button>
            </div>
          </div>
        ))}
        {activeTab === 'chat' || tabs.length === 0 ? (
          <Thread
            key={active} state={state} agent={app.agent} main
            onChooseModel={() => setOverlay('models')} onRetry={(text) => { setProblem(null); void api.prompt(text) }}
          />
        ) : (
          tabs.find((t) => t.id === activeTab)?.render() ?? null
        )}
        {state.status === 'error' && (
          <div className="column retry"><button onClick={() => void (saved ? api.openThread(saved.id) : api.newThread(app.agent))}>Restart the agent</button></div>
        )}
        {permission && (
          <div className="column dock">
            <PermissionCard
              key={permission.id} permission={permission}
              context={permission.plan ? `from ${AGENTS[app.agent]}` : `in ${workspace?.name ?? 'this folder'}`}
              onAnswer={(option) => void api.answer(permission.id, option)}
            />
          </div>
        )}
        {app.deleted && offer?.id === app.deleted.id && (
          <div className="column">
            <div className="undo">
              <span>Deleted “{app.deleted.title}”</span>
              <button type="button" onClick={() => void api.restoreThread()}>Undo</button>
            </div>
          </div>
        )}
        <Composer
          id={active} state={state} agent={app.agent} draft={draft} onDraft={setDraft}
          onSubmit={send} onStop={() => void api.stop()}
          placeholder={fresh ? 'Ask for anything' : 'Send follow-up'} fresh={fresh}
          workspace={workspace ? { name: workspace.name, label: workspace.label, home: workspace.home } : null}
          workspaceOpen={overlay === 'workspaces'} onWorkspace={() => setOverlay('workspaces')}
          modelOpen={overlay === 'models'} onModel={() => setOverlay('models')}
          onMode={(mode) => void api.setMode(mode)} problem={problem} inputRef={composer}
          mentions={allMentions}
        >
          {overlay === 'workspaces' && (
            <Palette
              above label="Workspaces" placeholder="Search or type a path…"
              commands={choices} extra={typedPath}
              // Back to typing, however the selector was opened.
              returnTo={composer} onClose={() => setOverlay(null)}
            />
          )}
          {overlay === 'models' && (
            <ModelPicker
              agent={app.agent} state={state} recent={app.recent} onAgent={switchAgent} onChoose={choose}
              returnTo={composer} onClose={() => setOverlay(null)}
            />
          )}
        </Composer>
        {fresh && <div className="below"><Recent app={app} now={now} onOpen={(id) => void api.openThread(id)} /></div>}
      </main>
      {paneOpen && (
        <>
          <Resizer pane={sideChat ? 'side' : 'info'} size={sideChat ? sideSize : infoSize} />
          <div className="pane" style={sideChat ? sideSize.style : infoSize.style}>
            {sideChat ? (
              <SidePanel
                side={sideChat} parentTitle={sideParentTitle} workspace={sideWorkspace ?? null}
                draft={sideDraft} onDraft={setSideDraft} onSubmit={sendSide} onStop={() => void api.sideStop()}
                onRetry={(text) => { setSideProblem(null); void api.sidePrompt(text) }}
                onAnswer={(id, option) => void api.sideAnswer(id, option)}
                onModelOpen={() => setOverlay((o) => (o === 'side-models' ? null : 'side-models'))}
                modelOpen={overlay === 'side-models'} onClose={closeSide}
                onRestart={() => void api.openThread(sideChat.id)} problem={sideProblem} inputRef={sideComposer}
              >
                {overlay === 'side-models' && (
                  <ModelPicker
                    agent={sideChat.agent} state={sideChat.thread} recent={app.recent} onAgent={() => {}}
                    onChoose={chooseSide} returnTo={sideComposer} onClose={() => setOverlay(null)} showAgents={false}
                  />
                )}
              </SidePanel>
            ) : (
              <aside className="info" aria-label="Info">
                <InfoPaneContext.Provider value={{ api, folder: state.folder, refresh: infoRefresh, openFile: openInfoFile }}>
                  {infoSections.length === 0 ? (
                    <div className="info-empty">No info</div>
                  ) : (
                    infoSections.map((section) => (
                      <div key={section.id} className="info-section">
                        <div className="info-section-label">{section.title}</div>
                        {section.render()}
                      </div>
                    ))
                  )}
                </InfoPaneContext.Provider>
                <div className="drag" />
              </aside>
            )}
          </div>
        </>
      )}
      {picked && overlay === null && question === null && (
        <button
          type="button" className="selection-action"
          style={{ left: picked.left, top: picked.above ? picked.rect.top - 8 : picked.rect.bottom + 8, transform: picked.above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)' }}
          onMouseDown={(e) => e.preventDefault()} onClick={moveSelection}
        >
          <LuMessagesSquare aria-hidden /> Move to side chat
        </button>
      )}
      <p className="sr" aria-live="polite">{news}</p>
      {overlay === 'palette' && <Palette commands={commands.filter((c) => c.id !== 'palette')} onClose={() => setOverlay(null)} />}
      {overlay === 'editor-open' && (
        <Palette
          commands={editorFileCommands} label="Open file" placeholder="Search files…"
          onClose={() => setOverlay(null)}
        />
      )}
      {question && <Confirm question={question} onClose={() => setQuestion(null)} />}
    </div>
  )
}

