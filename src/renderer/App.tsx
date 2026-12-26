import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LuArrowRight, LuArrowUp, LuChevronDown, LuCircleAlert, LuCircleX, LuFolder, LuFolderOpen, LuHouse, LuPanelLeft, LuPanelRight, LuSquare, LuX } from 'react-icons/lu'
import type { Api } from '../shared/api'
import { AGENTS, DEFAULT_AGENT, initialApp, modeKind, threadTitle, type AgentName, type AppState, type OptionKind, type ThreadInfo, type WorkspaceInfo } from '../shared/thread'
import { find, label, type Command } from './commands'
import { Confirm, type Question } from './Confirm'
import { useExtensions, type Load } from './extensions'
import { ModelPicker } from './ModelPicker'
import { Palette } from './Palette'
import { onlyOnce, PermissionCard } from './Permission'
import { Recent } from './Recent'
import { Resizer, useWidth } from './Resizer'
import { Sidebar } from './Sidebar'
import { TabPills, TabViews, useTabs } from './Tabs'
import { Thread } from './Thread'

function useSaved(key: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => localStorage.getItem(key) === 'open')
  const toggle = useCallback(() => setOpen((was) => {
    localStorage.setItem(key, was ? 'closed' : 'open')
    return !was
  }), [key])
  return [open, toggle]
}

/** A native pop-up button with the same chevron as the workspace selector. */
function PopUp({ label: name, value, options, onChange }: {
  label: string; value: string; options: { id: string; name: string }[]; onChange: (id: string) => void
}) {
  return (
    <span className="popup">
      <select aria-label={name} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <LuChevronDown aria-hidden />
    </span>
  )
}

/** The app's own keys, which no extension gets, usable at the moment or not. */
const RESERVED = [...Array.from({ length: 9 }, (_, i) => `mod+${i + 1}`), 'mod+k', 'mod+o', 'mod+shift+m', 'mod+n', 'mod+b', 'mod+j', 'mod+l', 'mod+enter', 'escape']

export function App({ api, load }: { api: Api; load?: Load }) {
  const [app, setApp] = useState<AppState>(initialApp)
  const [sidebar, toggleSidebar] = useSaved('sidebar')
  const [info, toggleInfo] = useSaved('info')
  const sidebarSize = useWidth('sidebar')
  const infoSize = useWidth('info')
  // What a screen reader is told about the thread. Replies are not repeated here.
  const [news, setNews] = useState('')
  const seen = useRef({ id: '', status: '', permission: '' })
  // The last command run, and whether the keyboard or the menu ran it.
  const ran = useRef({ id: '', byKey: false, at: 0 })
  // The deleted thread on offer, and the thread it is being offered over.
  const [offer, setOffer] = useState<{ id: string; over: string | null } | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const [overlay, setOverlay] = useState<'palette' | 'workspaces' | 'models' | 'actions' | null>(null)
  const extensions = useExtensions(api, RESERVED, load)
  // The row whose actions are open.
  const [target, setTarget] = useState<ThreadInfo | null>(null)
  const [question, setQuestion] = useState<Question | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // One draft per thread, so switching never sends text to the wrong one.
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const composer = useRef<HTMLTextAreaElement>(null)
  // The thread whose draft has outgrown one line.
  const [tall, setTall] = useState<string | null>(null)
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
  const active = app.activeId ?? ''
  const draft = drafts[active] ?? ''
  const setDraft = (text: string): void => setDrafts((all) => ({ ...all, [active]: text }))
  // Truthy, not "not null": a daemon from before this has no such field.
  const running = state.status === 'running' || Boolean(state.queued)
  // Exactly null: while the daemon is away, or with one from before this, a prompt would be lost.
  const sendable = (state.status === 'ready' && !state.queued) || (state.status === 'starting' && state.queued === null)
  const fresh = state.items.length === 0
  // A follow-up is one line with the chooser beside it, until the text needs more.
  const pill = !fresh && tall !== active
  // Once wrapped it stays a card until the draft is empty: a wider box would unwrap it again.
  useLayoutEffect(() => {
    if (!draft) setTall((was) => (was === active ? null : was))
    else if (pill && (draft.includes('\n') || composer.current!.scrollHeight > 48)) setTall(active)
  }, [draft, active, pill])
  const permission = state.permissions[0]
  const once = onlyOnce(permission)
  const last = state.items.at(-1)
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
  const kind = modeKind(state.modes)
  const { model, thinking } = state.settings
  const modelName = model?.choices.find((c) => c.value === model.current)?.name
  const level = thinking?.choices.find((c) => c.value === thinking.current)?.name
  const waiting = app.workspaces.flatMap((w) => w.threads).filter((t) => t.waiting && t.id !== app.activeId)

  // A prompt that could not go comes back to the composer, once, unless something else is being written.
  const returned = useRef(new Map<string, string>())
  useEffect(() => {
    const text = state.unsent
    if (!text) return void returned.current.delete(active)
    if (returned.current.get(active) === text) return
    returned.current.set(active, text)
    setDrafts((all) => (all[active] ? all : { ...all, [active]: text }))
  }, [active, state.unsent])

  useEffect(() => setProblem(null), [app.activeId])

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

  const choose = useCallback((option: OptionKind, value: string) => {
    setProblem(null)
    void api.setOption(option, value).then(setProblem)
  }, [api])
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

  const tabs = useTabs(app, extensions)
  const tabbed = tabs.current !== null
  // A pending permission card focuses its own safe choice; don't take that away.
  const asking = state.permissions.length > 0
  useEffect(() => { if (!asking && !covered.current) composer.current?.focus() }, [app.activeId, state.status, asking, tabbed])
  const snapshot = useRef(app)
  snapshot.current = app
  /** The thread on screen, for a command to read. A copy: what it does with it stays its own. */
  const onScreen = useCallback(() => {
    const { activeId, thread } = snapshot.current
    return { thread: activeId ? { id: activeId, title: threadTitle(thread), folder: thread.folder, items: structuredClone(thread.items) } : null }
  }, [])

  const commands = useMemo<Command[]>(() => [
    { id: 'palette', title: 'Show commands', key: 'mod+k', run: () => setOverlay((o) => (o === 'palette' ? null : 'palette')) },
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
    { id: 'info', title: 'Toggle info pane', key: 'mod+j', run: toggleInfo },
    { id: 'composer', title: 'Focus prompt', key: 'mod+l', run: () => composer.current?.focus() },
    { id: 'agents.restart', title: 'Restart background agents', run: restartAgents },
    { id: 'close', title: tabbed ? 'Close tab' : 'Close window', key: 'mod+w', run: () => (tabbed ? tabs.close() : void api.closeWindow()) },
    ...(tabs.open.length > 0 ? ['Chat', ...tabs.open.map((t) => t.title)].map((title, i) => ({
      id: `tab.${i + 1}`, title: `Go to ${title}`, key: i < 9 ? `mod+${i + 1}` : undefined, run: () => tabs.go(i),
    })) : []),
    ...extensions.tabs.map(({ extension, tab, key }) => ({
      id: `tab.open.${extension}.${tab.id}`, title: `Open ${tab.title.toLowerCase()}`, key, enabled: () => tabs.can, run: () => tabs.show(extension, tab.id),
    })),
    { id: 'stop', title: 'Stop the agent', key: 'escape', enabled: () => running, run: () => void api.stop() },
    // Only from within the card, so that it cannot be a habit typed into the prompt. Never "always".
    {
      id: 'approve', title: 'Allow once', key: 'mod+enter',
      enabled: () => once !== undefined && document.activeElement?.closest('.permission') != null,
      run: () => void api.answer(permission!.id, once!.id),
    },
    ...state.modes.map((mode) => ({
      id: `mode.${mode.id}`, title: kind === 'Mode' ? `Mode: ${mode.name}` : mode.name, run: () => void api.setMode(mode.id),
    })),
    ...(thinking?.choices ?? []).map((c) => ({ id: `thinking.${c.value}`, title: `Thinking: ${c.name}`, run: () => choose('thinking', c.value) })),
    ...extensions.commands.map(({ extension, action, key, run }) => ({
      id: `ext.${extension}.${action.id}`, title: action.title, key, run: () => run(onScreen()),
    })),
    ...extensions.list.map(({ name, disabled }) => ({
      id: `extension.toggle.${name}`, title: `${disabled ? 'Enable' : 'Disable'} extension: ${name}`, run: () => extensions.setDisabled(name, !disabled),
    })),
  ], [tabbed, tabs.open, tabs.can, tabs.close, tabs.go, tabs.show, extensions.tabs, extensions.commands, extensions.list, onScreen, api, running, saved, workspace, state.modes, thinking, choose, permission, once, askRemoveThread, askRemoveWorkspace, toggleSidebar, toggleInfo, app.deleted, restartAgents])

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
    // A tab has the keyboard: only a command's ⌘ or ⌃ key is the app's there, and it is taken before the tab hears it.
    const inTab = (event: KeyboardEvent): boolean => event.target instanceof Element && event.target.closest('.tab-view') !== null
    const early = (event: KeyboardEvent): void => {
      if (!inTab(event) || !event.metaKey && !event.ctrlKey || !find(commands, event)) return
      onKey(event)
      event.stopPropagation()
    }
    const late = (event: KeyboardEvent): void => { if (!inTab(event)) onKey(event) }
    window.addEventListener('keydown', early, true)
    window.addEventListener('keydown', late)
    return () => {
      window.removeEventListener('keydown', early, true)
      window.removeEventListener('keydown', late)
    }
  }, [commands, blocked, twice])

  const send = (): void => {
    if (!sendable || !draft.trim()) return
    setOffer(null)
    setDraft('')
    setProblem(null)
    void api.prompt(draft)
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
              actions={extensions.rows}
              onActions={(thread) => { setTarget(thread); setOverlay('actions') }}
            />
          </div>
          <Resizer pane="sidebar" size={sidebarSize} />
        </>
      )}
      <main data-fresh={fresh || undefined}>
        <header>
          {!sidebar && sidebarToggle}
          <div className="column">
            <h1>{threadTitle(state)}</h1>
            {tabbed && permission && <button className="attention" onClick={() => tabs.go(0)}><LuCircleAlert className="attn" aria-hidden />Approval needed</button>}
            <TabPills tabs={tabs} />
            {waiting.length > 0 && (
              <button className="attention" onClick={() => void api.openThread(waiting[0]!.id)}>
                <LuCircleAlert className="attn" aria-hidden />
                {waiting.length === 1 ? '1 thread needs' : `${waiting.length} threads need`} approval <LuArrowRight aria-hidden />
              </button>
            )}
          </div>
          <button type="button" className="icon info-toggle" aria-label="Toggle info pane" aria-pressed={info} title={`Info  ${label('mod+j')}`} onClick={toggleInfo}>
            <LuPanelRight aria-hidden />
          </button>
        </header>
        <TabViews tabs={tabs} extensions={extensions} />
        {/* Still here, only hidden, so that the thread keeps its place. */}
        <div className="chat" hidden={tabbed}>
        <Thread
          key={active} state={state} agent={app.agent}
          onChooseModel={() => setOverlay('models')} onRetry={(text) => { setProblem(null); void api.prompt(text) }}
        />
        {state.status === 'error' && (
          <div className="column retry"><button onClick={() => void (saved ? api.openThread(saved.id) : api.newThread(app.agent))}>Restart the agent</button></div>
        )}
        {permission && !tabbed && (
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
        <form className="composer column" onSubmit={(e) => { e.preventDefault(); send() }}>
          {extensions.safe && <p className="ext-notice" role="status">Safe mode: extensions are not loaded.</p>}
          {extensions.problems.map((problem) => (
            <div className="ext-notice" role="alert" key={problem.id}>
              <LuCircleX className="minus" aria-hidden />
              <p><strong>{problem.extension}</strong> {problem.text}</p>
              {extensions.list.some((e) => e.name === problem.extension && !e.disabled) && (
                <button type="button" onClick={() => extensions.setDisabled(problem.extension, true)}>Disable</button>
              )}
              <button type="button" className="icon" aria-label={`Dismiss ${problem.extension} notice`} onClick={() => extensions.dismiss(problem.id)}><LuX aria-hidden /></button>
            </div>
          ))}
          {problem && <p className="problem" role="alert">{problem}</p>}
          <div className={pill ? 'box pill' : 'box'}>
            <textarea
              ref={composer} value={draft} rows={1} aria-label="Prompt" placeholder={fresh ? 'Ask for anything' : 'Send follow-up'}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // With ⌘ it is the approval shortcut, never a send.
                if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
              }}
            />
            <div className="controls">
              {!pill && (
                <button
                  type="button" className="workspace chooser" aria-label="Workspace" title={`${workspace?.label ?? ''}  ${label('mod+o')}`}
                  aria-expanded={overlay === 'workspaces'} onClick={() => setOverlay('workspaces')}
                >
                  {workspace?.home ? <LuHouse aria-hidden /> : <LuFolder aria-hidden />}
                  <span>{workspace?.name ?? '…'}</span>
                  <LuChevronDown aria-hidden />
                </button>
              )}
              <button
                type="button" className="model chooser" aria-haspopup="dialog"
                aria-label={`Model: ${[AGENTS[app.agent], modelName, level].filter(Boolean).join(', ')}`} aria-expanded={overlay === 'models'}
                title={`${AGENTS[app.agent]}${modelName ? ` · ${modelName}` : ''}  ${label('mod+shift+m')}`}
                onClick={() => setOverlay('models')}
              >
                <span className="agent-name">{AGENTS[app.agent]}</span>
                {modelName && <span className="model-name">{modelName}</span>}
                {level && <span className="level">{level}</span>}
                <LuChevronDown aria-hidden />
              </button>
              {state.modes.length > 0 && (
                <PopUp label={kind} value={state.mode ?? ''} onChange={(mode) => void api.setMode(mode)} options={state.modes} />
              )}
              {running
                ? <button type="button" className="send" aria-label="Stop" title="Stop  esc" onClick={() => void api.stop()}><LuSquare aria-hidden /></button>
                : <button type="submit" className="send" aria-label="Send" title="Send  ↵" disabled={!sendable || !draft.trim()}><LuArrowUp aria-hidden /></button>}
            </div>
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
          </div>
        </form>
        {fresh && <div className="below"><Recent app={app} now={now} onOpen={(id) => void api.openThread(id)} /></div>}
        </div>
      </main>
      {info && (
        <>
          <Resizer pane="info" size={infoSize} />
          <div className="pane" style={infoSize.style}>
        <aside className="info" aria-label="Info">
          {/* Empty until extensions put their sections here. */}
          <div className="drag" />
        </aside>
          </div>
        </>
      )}
      <p className="sr" aria-live="polite">{news}</p>
      {overlay === 'palette' && <Palette commands={commands.filter((c) => c.id !== 'palette')} onClose={() => setOverlay(null)} />}
      {overlay === 'actions' && target && (
        <Palette
          label="Thread actions" placeholder={`Actions for “${target.title}”`} onClose={() => setOverlay(null)}
          commands={extensions.rows.map(({ extension, action, key, run }) => ({ id: `${extension}.${action.id}`, title: action.title, key, run: () => run(target) }))}
        />
      )}
      {question && <Confirm question={question} onClose={() => setQuestion(null)} />}
    </div>
  )
}
