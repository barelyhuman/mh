import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LuArrowRight, LuArrowUp, LuChevronDown, LuCircleAlert, LuFolder, LuFolderOpen, LuHouse, LuPanelRight, LuSquare } from 'react-icons/lu'
import type { Api } from '../shared/api'
import { AGENTS, DEFAULT_AGENT, initialApp, modeKind, threadTitle, type AgentName, type AppState, type OptionKind, type ThreadInfo, type WorkspaceInfo } from '../shared/thread'
import { find, label, type Command } from './commands'
import { Confirm, type Question } from './Confirm'
import { ModelPicker } from './ModelPicker'
import { Palette } from './Palette'
import { PermissionCard } from './Permission'
import { Recent } from './Recent'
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

export function App({ api }: { api: Api }) {
  const [app, setApp] = useState<AppState>(initialApp)
  const [sidebar, toggleSidebar] = useSaved('sidebar')
  const [info, toggleInfo] = useSaved('info')
  const [overlay, setOverlay] = useState<'palette' | 'workspaces' | 'models' | null>(null)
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
  const running = state.status === 'running'
  const fresh = state.items.length === 0
  // A follow-up is one line with the chooser beside it, until the text needs more.
  const pill = !fresh && tall !== active
  // Once wrapped it stays a card until the draft is empty: a wider box would unwrap it again.
  useLayoutEffect(() => {
    if (!draft) setTall((was) => (was === active ? null : was))
    else if (pill && (draft.includes('\n') || composer.current!.scrollHeight > 48)) setTall(active)
  }, [draft, active, pill])
  const permission = state.permissions[0]
  const once = permission?.options.find((o) => o.kind === 'allow_once')
  const workspace = app.workspaces.find((w) => w.path === state.folder)
  const saved = workspace?.threads.find((t) => t.id === app.activeId)
  const kind = modeKind(state.modes)
  const { model, thinking } = state.settings
  const modelName = model?.choices.find((c) => c.value === model.current)?.name
  const level = thinking?.choices.find((c) => c.value === thinking.current)?.name
  const waiting = app.workspaces.flatMap((w) => w.threads).filter((t) => t.waiting && t.id !== app.activeId)

  // A pending permission card focuses its own safe choice; don't take that away.
  const asking = state.permissions.length > 0
  useEffect(() => { if (!asking && !covered.current) composer.current?.focus() }, [app.activeId, state.status, asking])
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
    { id: 'sidebar', title: 'Toggle sidebar', key: 'mod+b', run: toggleSidebar },
    { id: 'info', title: 'Toggle info pane', key: 'mod+j', run: toggleInfo },
    { id: 'composer', title: 'Focus prompt', key: 'mod+l', run: () => composer.current?.focus() },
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
  ], [api, running, saved, workspace, state.modes, thinking, choose, permission, once, askRemoveThread, askRemoveWorkspace, toggleSidebar, toggleInfo])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const command = find(commands, event)
      // An open overlay owns the keyboard, apart from the keys that toggle it.
      if (!command || question || (overlay && command.id !== overlay)) return
      event.preventDefault()
      // A held key must not approve the next question too.
      if (event.repeat && command.id === 'approve') return
      command.run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [commands, overlay, question])

  const send = (): void => {
    if (state.status !== 'ready' || !draft.trim()) return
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

  return (
    <div className="app" data-sidebar={sidebar} data-info={info}>
      {sidebar && (
        <Sidebar
          app={app} now={now} onNew={() => void api.newThread()} onOpen={(id) => void api.openThread(id)}
          onRemoveThread={askRemoveThread} onRemoveWorkspace={askRemoveWorkspace}
        />
      )}
      <main data-fresh={fresh || undefined}>
        <header>
          <div className="column">
            <h1>{threadTitle(state)}</h1>
            {waiting.length > 0 && (
              <button className="attention" onClick={() => void api.openThread(waiting[0]!.id)}>
                <LuCircleAlert className="attn" aria-hidden />
                {waiting.length === 1 ? '1 thread needs' : `${waiting.length} threads need`} approval <LuArrowRight aria-hidden />
              </button>
            )}
            <button className="icon" aria-label="Toggle info pane" aria-pressed={info} title={`Info  ${label('mod+j')}`} onClick={toggleInfo}>
              <LuPanelRight aria-hidden />
            </button>
          </div>
        </header>
        <Thread
          key={active} state={state} agent={app.agent}
          onChooseModel={() => setOverlay('models')} onRetry={(text) => { setProblem(null); void api.prompt(text) }}
        />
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
        <form className="composer column" onSubmit={(e) => { e.preventDefault(); send() }}>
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
                : <button type="submit" className="send" aria-label="Send" title="Send  ↵" disabled={state.status !== 'ready' || !draft.trim()}><LuArrowUp aria-hidden /></button>}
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
      </main>
      {info && (
        <aside className="info" aria-label="Info">
          <div className="drag" />
          <h3>Info</h3>
          <dl>
            <dt>Folder</dt><dd className="path">{state.folder ?? 'None'}</dd>
            <dt>Agent</dt><dd>{state.agent ?? 'Not running'}</dd>
            {model && <><dt>Model</dt><dd>{modelName ?? model.current}</dd></>}
            {thinking && <><dt>Thinking</dt><dd>{level ?? thinking.current}</dd></>}
            {state.modes.length > 0 && <><dt>{kind}</dt><dd>{state.modes.find((m) => m.id === state.mode)?.name.replace(/^Thinking: /, '') ?? 'None'}</dd></>}
          </dl>
        </aside>
      )}
      {overlay === 'palette' && <Palette commands={commands.filter((c) => c.id !== 'palette')} onClose={() => setOverlay(null)} />}
      {question && <Confirm question={question} onClose={() => setQuestion(null)} />}
    </div>
  )
}
