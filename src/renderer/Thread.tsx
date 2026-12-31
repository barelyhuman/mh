import { Fragment, useLayoutEffect, useRef } from 'react'
import { LuCircleX, LuLoaderCircle } from 'react-icons/lu'
import { AGENTS, contextRole, type AgentName, type ContextSegment, type Item, type ThreadState } from '../shared/thread'
import { Markdown } from './Markdown'

type Tool = Extract<Item, { kind: 'tool' }>
type Notice = Extract<Item, { kind: 'notice' }>

/** An unfinished call is only alive in the turn that is still going. */
function ToolStatus({ item, live, waiting }: { item: Tool; live: boolean; waiting: boolean }) {
  if (item.status === 'completed') return <span className="sr" role="img" aria-label="completed" />
  if (item.status === 'failed') return <span className="status failed"><LuCircleX role="img" aria-label="failed" /><span aria-hidden>Failed</span></span>
  if (!live) return <span className="status">Not run</span>
  // Agents do not all say "in progress": what tells them apart is an open question.
  if (waiting) return <span className="status">Waiting</span>
  return <span className="status"><LuLoaderCircle role="img" aria-label="running" /><span aria-hidden>Running</span></span>
}

function ToolRow({ item, live, waiting }: { item: Tool; live: boolean; waiting: boolean }) {
  const done = item.status === 'completed'
  return (
    <div className="tool" data-status={item.status} data-item-id={item.id} data-item-kind="tool">
      {item.verb && <span className="verb">{item.verb}</span>}
      <code>{item.verb ? item.target : item.title}</code>
      {/* Only once it happened: an agent sends the change before it is approved. */}
      {done && item.added !== undefined && (
        <span className="counts"><span className="plus">+{item.added}</span> <span className="minus">−{item.removed ?? 0}</span></span>
      )}
      <ToolStatus item={item} live={live} waiting={waiting} />
    </div>
  )
}

interface FailureProps { item: Notice; agent: AgentName; onChooseModel?: () => void; onRetry?: () => void }

/** A sign-in failure, said plainly, with what the agent said still in view. */
function SignIn({ item, agent, onChooseModel, onRetry }: FailureProps) {
  const provider = item.signIn?.provider
  const name = provider ? provider[0]!.toUpperCase() + provider.slice(1) : null
  return (
    <section className="failure" role="group" aria-label="Sign-in failed" data-item-id={item.id} data-item-kind="notice">
      <div className="ask"><LuCircleX aria-hidden /><h2>{AGENTS[agent]} could not sign in{name ? ` to ${name}` : ''}</h2></div>
      <p>Log in again, or choose another model.</p>
      {agent === 'pi' && provider && <pre className="detail">pi auth login {provider}</pre>}
      <p className="raw">{item.text}</p>
      {(onChooseModel || onRetry) && (
        <div className="choices">
          {onChooseModel && <button type="button" onClick={onChooseModel}>Choose model</button>}
          {onRetry && <button type="button" onClick={onRetry}>Try again</button>}
        </div>
      )}
    </section>
  )
}

interface Side { parentTitle: string; context: ContextSegment[] }

interface Props {
  state: ThreadState
  agent: AgentName
  onChooseModel: () => void
  onRetry: (text: string) => void
  /** A side chat shows where its moved context came from. */
  side?: Side
  /** Marks the main conversation, the only one text can be selected in. */
  main?: boolean
}

export function Thread({ state, agent, onChooseModel, onRetry, side, main = false }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  // Follow the stream unless the reader has scrolled up. A card docking below also shrinks this.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [state.items, state.permissions])

  const lastPrompt = state.items.findLastIndex((i) => i.kind === 'user')
  const asked = state.items[lastPrompt]

  const renderItem = (item: Item, at: number) => {
    if (item.kind === 'user') return <div className="user" data-item-id={item.id} data-item-kind="user" dir="auto">{item.text}</div>
    if (item.kind === 'agent') return <div className="agent markdown" data-item-id={item.id} data-item-kind="agent"><Markdown text={item.text} /></div>
    if (item.kind === 'tool') {
      return <ToolRow item={item} live={state.status === 'running' && at > lastPrompt} waiting={state.permissions.length > 0} />
    }
    if (!item.signIn) return <p className="notice" data-item-id={item.id} data-item-kind="notice">{item.text}</p>
    // Only the latest failure can be acted on.
    const latest = at === state.items.length - 1 && state.status === 'ready'
    return (
      <SignIn
        item={item} agent={agent}
        onChooseModel={latest ? onChooseModel : undefined}
        onRetry={latest && asked?.kind === 'user' ? () => onRetry(asked.text) : undefined}
      />
    )
  }

  return (
    <div
      className="thread" ref={scroller} data-main={main || undefined}
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      <div className="column">
        {side && side.context.length > 0 && (
          <section className="side-context" aria-label="Side chat context">
            <p className="moved" role="note">Moved from “{side.parentTitle}”</p>
            <div className="context-card">
              {side.context.map((segment, i) => (
                <div className="context-segment" key={i}>
                  <span className="context-role">{contextRole(segment.kind)}</span>
                  <p className="context-text" dir="auto">{segment.text}</p>
                </div>
              ))}
            </div>
          </section>
        )}
        {state.items.length === 0 && state.status === 'ready' && !side && <p className="empty">What should we work on?</p>}
        {side && side.context.length > 0 && state.items.length > 0 && <p className="side-start">Side chat</p>}
        {state.items.map((item, at) => <Fragment key={item.id}>{renderItem(item, at)}</Fragment>)}
        {state.status === 'starting' && (
          <p className="notice" role={state.queued ? 'status' : undefined}>{state.queued ? 'Starting the agent. Your message goes next.' : 'Starting the agent…'}</p>
        )}
        {state.status === 'running' && state.permissions.length === 0 && <p className="notice" role="status">Working…</p>}
        {state.error && <pre className="error" role="alert">{state.error}</pre>}
      </div>
    </div>
  )
}
