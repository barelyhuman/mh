import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { LuArrowUp, LuChevronDown, LuFile, LuFolder, LuHouse, LuSquare } from 'react-icons/lu'
import { AGENTS, modeKind, type AgentName, type ThreadState } from '../shared/thread'
import { label } from './commands'
import type { MentionItem, MentionSource } from './Extensions'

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

// LuFile SVG for DOM insertion inside contenteditable (React components can't be used there).
const FILE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="mention-icon"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><polyline points="14 2 14 8 20 8"/></svg>'

/** Walk the contenteditable DOM and serialise its content to a draft string.
 *  Mention pills become @[label](id) tokens; <br>/block divs become newlines. */
function extractText(el: HTMLElement): string {
  let text = ''
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? ''
    } else if (node instanceof HTMLElement) {
      if (node.dataset.mid) {
        text += `@[${node.dataset.ml ?? ''}](${node.dataset.mid})`
      } else if (node.tagName === 'BR') {
        text += '\n'
      } else if (node.tagName === 'DIV') {
        if (text.length > 0 && !text.endsWith('\n')) text += '\n'
        text += extractText(node)
      } else {
        text += extractText(node)
      }
    }
  }
  return text
}

/** Return the @-query context at the cursor, or null if the cursor is not in a mention query. */
function getMentionCtx(el: HTMLElement): { query: string; atStart: number; node: Text; endOff: number } | null {
  const sel = window.getSelection()
  if (!sel?.isCollapsed || !sel.rangeCount) return null
  const { startContainer: c, startOffset: off } = sel.getRangeAt(0)
  if (c.nodeType !== Node.TEXT_NODE || !el.contains(c)) return null
  const textBefore = (c as Text).textContent!.slice(0, off)
  const atIdx = textBefore.lastIndexOf('@')
  if (atIdx < 0) return null
  const query = textBefore.slice(atIdx + 1)
  // A space in the query means the @ is no longer being completed.
  if (/\s/.test(query)) return null
  return { query, atStart: atIdx, node: c as Text, endOff: off }
}

/** Replace the @query text at the cursor with a styled mention pill span. */
function insertPill(el: HTMLElement, pillLabel: string, id: string): void {
  const ctx = getMentionCtx(el)
  if (!ctx) return
  const { node, atStart, endOff } = ctx
  const before = (node.textContent ?? '').slice(0, atStart)
  const after = (node.textContent ?? '').slice(endOff)

  const pill = document.createElement('span')
  pill.className = 'mention-pill'
  pill.dataset.mid = id
  pill.dataset.ml = pillLabel
  pill.contentEditable = 'false'
  pill.setAttribute('aria-label', `@${pillLabel}`)
  pill.innerHTML = `${FILE_SVG}<span>@${pillLabel}</span>`

  const frag = document.createDocumentFragment()
  if (before) frag.appendChild(document.createTextNode(before))
  frag.appendChild(pill)
  const afterNode = document.createTextNode(' ' + after)
  frag.appendChild(afterNode)
  node.parentNode!.replaceChild(frag, node)

  const sel = window.getSelection()!
  const range = document.createRange()
  range.setStart(afterNode, 1)
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
}

interface MentionState {
  query: string
  items: MentionItem[]
  index: number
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
  inputRef?: RefObject<HTMLDivElement | null>
  /** @ mention sources. When present, typing @ opens the fuzzy file picker. */
  mentions?: MentionSource[]
  children?: ReactNode
}

/** The prompt field, shared by the main thread and the side chat panel. */
export function Composer({
  id, state, agent, draft, onDraft, onSubmit, onStop, placeholder, fresh = false, allowPill = true,
  showWorkspace = true, workspace, workspaceOpen, onWorkspace, modelOpen, onModel, showMode = true, onMode,
  problem, inputRef, mentions, children,
}: Props) {
  const own = useRef<HTMLDivElement>(null)
  const inputEl = inputRef ?? own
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

  const [mention, setMention] = useState<MentionState | null>(null)
  const mentionRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!draft) setTall((was) => (was === id ? null : was))
    else if (pill && (draft.includes('\n') || (inputEl.current?.scrollHeight ?? 0) > 48)) setTall(id)
  }, [draft, id, pill, inputEl])

  // Sync draft → DOM when it changes externally (e.g. cleared after send, restored unsent prompt).
  const prevDraft = useRef(draft)
  useEffect(() => {
    const el = inputEl.current
    if (!el) return
    if (draft === prevDraft.current) return
    prevDraft.current = draft
    // Only update when DOM and draft diverge (external change, not from typing).
    if (extractText(el) === draft) return
    if (!draft) {
      el.innerHTML = ''
    } else {
      el.textContent = draft
    }
  }, [draft, inputEl])

  // Search mention source when the query changes.
  useEffect(() => {
    if (!mention || !mentions?.length) return
    const source = mentions.find((s) => s.trigger === '@')
    if (!source) return
    const { query } = mention
    void source.search(query).then((items) => {
      setMention((m) => (m?.query === query ? { ...m, items } : m))
    })
  }, [mention?.query, mentions])

  // Scroll the active mention row into view.
  useEffect(() => {
    if (!mention || !mentionRef.current) return
    const active = mentionRef.current.querySelector('[aria-selected="true"]')
    active?.scrollIntoView?.({ block: 'nearest' })
  }, [mention?.index])

  const send = (): void => {
    if (!sendable || !draft.trim()) return
    onSubmit()
  }

  const handleInput = (): void => {
    const el = inputEl.current
    if (!el) return
    const text = extractText(el)
    prevDraft.current = text
    onDraft(text)

    // Update mention query from cursor context.
    const ctx = getMentionCtx(el)
    if (!ctx) {
      setMention(null)
      return
    }
    setMention((m) => (m?.query === ctx.query ? m : { query: ctx.query, items: m?.items ?? [], index: 0 }))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (mention) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setMention((m) => m ? { ...m, index: Math.min(m.index + 1, m.items.length - 1) } : m)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setMention((m) => m ? { ...m, index: Math.max(m.index - 1, 0) } : m)
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && mention.items.length > 0) {
        e.preventDefault()
        e.stopPropagation()
        const item = mention.items[mention.index]
        if (item) {
          insertPill(inputEl.current!, item.label, item.id)
          const text = extractText(inputEl.current!)
          prevDraft.current = text
          onDraft(text)
        }
        setMention(null)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setMention(null)
        return
      }
    }

    // Send on plain Enter (no modifiers), same as the original textarea behaviour.
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>): void => {
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    range.deleteContents()
    range.insertNode(document.createTextNode(text))
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
    const el = inputEl.current
    if (el) {
      const extracted = extractText(el)
      prevDraft.current = extracted
      onDraft(extracted)
    }
  }

  const selectMention = (item: MentionItem): void => {
    const el = inputEl.current
    if (!el) return
    insertPill(el, item.label, item.id)
    const text = extractText(el)
    prevDraft.current = text
    onDraft(text)
    setMention(null)
    el.focus()
  }

  return (
    <form className={`composer column${allowPill ? '' : ' side-composer'}`} onSubmit={(e) => { e.preventDefault(); send() }}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className={pill ? 'box pill' : 'box'}>
        {mention && mention.items.length > 0 && (
          <div ref={mentionRef} className="mention-popover" role="listbox" aria-label="Files">
            {mention.items.slice(0, 8).map((item, i) => (
              <div
                key={item.id}
                role="option"
                aria-selected={i === mention.index}
                className="mention-row"
                onMouseDown={(e) => { e.preventDefault(); selectMention(item) }}
                onMouseEnter={() => setMention((m) => m ? { ...m, index: i } : m)}
              >
                <LuFile aria-hidden />
                <span className="mention-label">{item.label}</span>
                {item.detail && <span className="mention-detail">{item.detail}</span>}
              </div>
            ))}
          </div>
        )}
        <div
          ref={inputEl as RefObject<HTMLDivElement>}
          contentEditable
          suppressContentEditableWarning
          tabIndex={0}
          role="textbox"
          aria-multiline="true"
          aria-label="Prompt"
          aria-haspopup={mention ? 'listbox' : undefined}
          aria-expanded={mention ? true : undefined}
          data-placeholder={placeholder}
          className="prompt"
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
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
