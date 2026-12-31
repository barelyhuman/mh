import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { LuArrowUp, LuChevronDown, LuFolder, LuHouse, LuSquare } from 'react-icons/lu'
import { AGENTS, modeKind, type AgentName, type ThreadState } from '../shared/thread'
import { label } from './commands'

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

interface Props {
  /** Identifies the draft in the composer's pill/card state. */
  id: string
  state: ThreadState
  agent: AgentName
  draft: string
  onDraft: (text: string) => void
  onSubmit: () => void
  onStop: () => void
  placeholder: string
  /** A new thread is always a card, never a one-line pill. */
  fresh?: boolean
  /** A side chat's narrow panel keeps the card shape. */
  allowPill?: boolean
  showWorkspace?: boolean
  workspace?: { name: string; label: string; home: boolean } | null
  workspaceOpen?: boolean
  onWorkspace?: () => void
  modelOpen?: boolean
  onModel?: () => void
  showMode?: boolean
  onMode?: (mode: string) => void
  problem?: string | null
  inputRef?: RefObject<HTMLTextAreaElement | null>
  children?: ReactNode
}

/** The prompt field, shared by the main thread and the side chat panel. */
export function Composer({
  id, state, agent, draft, onDraft, onSubmit, onStop, placeholder, fresh = false, allowPill = true,
  showWorkspace = true, workspace, workspaceOpen, onWorkspace, modelOpen, onModel, showMode = true, onMode,
  problem, inputRef, children,
}: Props) {
  const own = useRef<HTMLTextAreaElement>(null)
  const textarea = inputRef ?? own
  // Once wrapped it stays a card until the draft is empty: a wider box would unwrap it again.
  const [tall, setTall] = useState<string | null>(null)
  const pill = allowPill && !fresh && tall !== id
  const running = state.status === 'running' || Boolean(state.queued)
  // Exactly null: while the daemon is away, or with one from before this, a prompt would be lost.
  const sendable = (state.status === 'ready' && !state.queued) || (state.status === 'starting' && state.queued === null)
  const kind = modeKind(state.modes)
  const { model, thinking } = state.settings
  const modelName = model?.choices.find((c) => c.value === model.current)?.name
  const level = thinking?.choices.find((c) => c.value === thinking.current)?.name

  useLayoutEffect(() => {
    if (!draft) setTall((was) => (was === id ? null : was))
    else if (pill && (draft.includes('\n') || textarea.current!.scrollHeight > 48)) setTall(id)
  }, [draft, id, pill, textarea])

  const send = (): void => {
    if (!sendable || !draft.trim()) return
    onSubmit()
  }

  return (
    <form className={`composer column${allowPill ? '' : ' side-composer'}`} onSubmit={(e) => { e.preventDefault(); send() }}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className={pill ? 'box pill' : 'box'}>
        <textarea
          ref={textarea} value={draft} rows={1} aria-label="Prompt" placeholder={placeholder}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            // With ⌘ it is the approval shortcut, never a send.
            if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
          }}
        />
        <div className="controls">
          {showWorkspace && !pill && (
            <button
              type="button" className="workspace chooser" aria-label="Workspace" title={`${workspace?.label ?? ''}  ${label('mod+o')}`}
              aria-expanded={workspaceOpen} onClick={onWorkspace}
            >
              {workspace?.home ? <LuHouse aria-hidden /> : <LuFolder aria-hidden />}
              <span>{workspace?.name ?? '…'}</span>
              <LuChevronDown aria-hidden />
            </button>
          )}
          <button
            type="button" className="model chooser" aria-haspopup="dialog"
            aria-label={`Model: ${[AGENTS[agent], modelName, level].filter(Boolean).join(', ')}`} aria-expanded={modelOpen}
            title={`${AGENTS[agent]}${modelName ? ` · ${modelName}` : ''}  ${label('mod+shift+m')}`}
            onClick={onModel}
          >
            <span className="agent-name">{AGENTS[agent]}</span>
            {modelName && <span className="model-name">{modelName}</span>}
            {level && <span className="level">{level}</span>}
            <LuChevronDown aria-hidden />
          </button>
          {showMode && state.modes.length > 0 && onMode && (
            <PopUp label={kind} value={state.mode ?? ''} onChange={onMode} options={state.modes} />
          )}
          {running
            ? <button type="button" className="send" aria-label="Stop" title="Stop  esc" onClick={onStop}><LuSquare aria-hidden /></button>
            : <button type="submit" className="send" aria-label="Send" title="Send  ↵" disabled={!sendable || !draft.trim()}><LuArrowUp aria-hidden /></button>}
        </div>
        {children}
      </div>
    </form>
  )
}
