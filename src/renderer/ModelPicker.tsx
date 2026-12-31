import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { LuCheck, LuLoaderCircle, LuSearch, LuX } from 'react-icons/lu'
import { AGENTS, type AgentName, type Choice, type OptionKind, type ThreadState } from '../shared/thread'
import { usePlacement } from './place'

interface Props {
  agent: AgentName
  state: ThreadState
  recent: string[]
  /** Switches the agent of a thread that has not been used yet, or starts a thread with it. */
  onAgent: (agent: AgentName) => void
  onChoose: (kind: OptionKind, value: string) => void
  onClose: () => void
  returnTo: RefObject<HTMLElement | null>
  /** A side chat keeps its parent's agent, so it has no agent tabs. */
  showAgents?: boolean
}

/** Every word, in any order, against the name, the id and the provider. */
function match(choice: Choice, query: string): boolean {
  const text = `${choice.name} ${choice.value} ${choice.provider ?? ''} ${choice.detail ?? ''}`.toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}

/** Recent ones first, then the rest by provider, in the agent's order. No model is listed twice. */
function grouped(choices: Choice[], recent: string[], query: string): { group: string; choice: Choice }[] {
  if (query.trim()) return choices.filter((c) => match(c, query)).map((choice) => ({ group: 'Results', choice }))
  const last = recent.flatMap((value) => choices.filter((c) => c.value === value))
  const rest = choices.filter((c) => !last.includes(c))
  const providers = [...new Set(rest.map((c) => c.provider))]
  return [
    ...last.map((choice) => ({ group: 'Recent', choice })),
    ...providers.flatMap((provider) => rest.filter((c) => c.provider === provider).map((choice) => ({ group: provider ?? 'Models', choice }))),
  ]
}

export function ModelPicker({ agent, state, recent, onAgent, onChoose, onClose, returnTo, showAgents = true }: Props) {
  const { model, thinking } = state.settings
  const [query, setQuery] = useState('')
  const [moved, setMoved] = useState<number | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<HTMLLIElement>(null)
  const starting = state.status === 'starting'
  // While it starts there may be a list remembered from last time, which can already be used.
  const rows = grouped(model?.choices ?? [], recent, query)
  // Until the user moves, the model in use is the active row.
  const current = query ? 0 : Math.max(rows.findIndex((r) => r.choice.value === model?.current), 0)
  const index = Math.min(moved ?? current, Math.max(rows.length - 1, 0))
  const ready = state.status === 'ready' || (starting && model !== null)
  const untouched = state.items.length === 0
  useEffect(() => {
    input.current?.focus()
    return () => returnTo.current?.focus()
  }, [returnTo])
  useEffect(() => { setQuery(''); setMoved(null) }, [agent])
  const place = usePlacement(panel, '.model')
  const clear = (): void => { setQuery(''); setMoved(null); input.current?.focus() }
  // Braces matter: scrollIntoView returns a promise here, which React would take for a cleanup.
  useEffect(() => { active.current?.scrollIntoView?.({ block: 'nearest' }) }, [index, rows.length])

  const choose = (choice: Choice | undefined): void => {
    if (!choice || !ready) return
    if (choice.value !== model?.current) onChoose('model', choice.value)
    onClose()
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      // As in any macOS search field: first clears it, then closes.
      return query ? clear() : onClose()
    }
    if (e.key === 'Tab') {
      // The picker keeps the keyboard until it is closed.
      const stops = [...panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), input')]
      const at = stops.indexOf(document.activeElement as HTMLElement)
      e.preventDefault()
      return stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus()
    }
    if (e.target !== input.current) {
      // Within the agents or the levels, arrows move. A level is chosen as it is reached; an agent is not.
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      const group = [...((e.target as HTMLElement).parentElement?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
      const next = step ? group[group.indexOf(e.target as HTMLButtonElement) + step] : undefined
      if (!next) return
      e.preventDefault()
      next.focus()
      if (next.getAttribute('role') === 'radio') next.click()
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setMoved(Math.max(0, Math.min(index + (e.key === 'ArrowDown' ? 1 : -1), rows.length - 1)))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(rows[index]?.choice)
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !query && thinking && ready) {
      e.preventDefault()
      const at = thinking.choices.findIndex((c) => c.value === thinking.current)
      const next = thinking.choices[at + (e.key === 'ArrowRight' ? 1 : -1)]
      if (next) onChoose('thinking', next.value)
    }
  }

  const empty = starting && !model ? `Starting ${AGENTS[agent]}…`
    : state.status === 'error' ? 'The agent is not running.'
    : !model ? `${AGENTS[agent]} offers no choice of model.`
    : rows.length === 0 ? `No models match “${query.trim()}”` : null

  return (
    <>
      <div className="scrim clear" onMouseDown={onClose} />
      <div
        className="picker" role="dialog" aria-label="Choose model" ref={panel} style={place} onKeyDown={onKeyDown}
        // A click on anything that cannot take focus lands here; give it back to the search, so keys keep working.
        tabIndex={-1} onFocus={(e) => { if (e.target === panel.current) input.current?.focus() }}
      >
        {showAgents && (
          <div className="tabs" role="tablist" aria-label="Agent">
            {(Object.keys(AGENTS) as AgentName[]).map((name) => (
              <button
                type="button" key={name} id={`agent-${name}`} tabIndex={name === agent ? 0 : -1} onClick={() => { if (name !== agent) onAgent(name) }}
                // Once the thread is used, the other agent is an action, not a tab.
                {...(untouched || name === agent ? { role: 'tab', 'aria-selected': name === agent } : {})}
              >
                {name === agent || untouched ? AGENTS[name] : `New thread with ${AGENTS[name]}`}
              </button>
            ))}
          </div>
        )}
        <div className="search">
          <LuSearch aria-hidden />
          <input
            ref={input} value={query} placeholder="Search models" role="combobox" aria-label="Search models" aria-expanded aria-controls="models"
            aria-activedescendant={rows.length ? `model-${index}` : undefined}
            onChange={(e) => { setQuery(e.target.value); setMoved(null) }}
          />
          {query && <button type="button" className="clear" aria-label="Clear search" tabIndex={-1} onClick={clear}><LuX aria-hidden /></button>}
        </div>
        {state.status === 'running' && <p className="wait">Wait for the turn to finish to switch.</p>}
        {starting && model && <p className="wait">Starting {AGENTS[agent]}…</p>}
        <div className="panel" role="tabpanel" aria-labelledby={showAgents ? `agent-${agent}` : undefined}>
        <ul id="models" role="listbox" aria-label="Models">
          {!empty && rows.map(({ group, choice }, i) => (
            <Fragment key={choice.value}>
              {group !== rows[i - 1]?.group && <li role="presentation" className="group">{group}</li>}
              <li
                id={`model-${i}`} ref={i === index ? active : undefined} role="option" aria-selected={i === index}
                aria-current={choice.value === model?.current || undefined} aria-disabled={!ready || undefined}
                // Move, not enter: scrolling under a still pointer must not change the selection.
                onMouseMove={() => setMoved(i)} onClick={() => choose(choice)}
              >
                <span className="name">{choice.name}</span>
                <small>{group === 'Recent' || group === 'Results' ? [choice.provider, choice.detail].filter(Boolean).join(' · ') : choice.detail}</small>
                {choice.value === model?.current && <LuCheck aria-hidden />}
              </li>
            </Fragment>
          ))}
          {empty && (
            <li role="presentation" className="none">
              {starting && <LuLoaderCircle aria-hidden />}
              {empty}
            </li>
          )}
        </ul>
        </div>
        {thinking && (
          <div className="thinking" role="radiogroup" aria-label="Thinking">
            <span aria-hidden>Thinking</span>
            {thinking.choices.map((c) => (
              <button type="button" key={c.value} role="radio" aria-checked={c.value === thinking.current} disabled={!ready}
                tabIndex={c.value === thinking.current ? 0 : -1} onClick={() => onChoose('thinking', c.value)}>{c.name}</button>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
