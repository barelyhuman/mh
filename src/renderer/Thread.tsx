import { useLayoutEffect, useRef } from 'react'
import { LuCircleX, LuLoaderCircle } from 'react-icons/lu'
import { AGENTS, type AgentName, type Item, type ThreadState } from '../shared/thread'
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
    <div className="tool" data-status={item.status}>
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
    <section className="failure" role="group" aria-label="Sign-in failed">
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

interface Props {
  state: ThreadState
  agent: AgentName
  onChooseModel: () => void
  onRetry: (text: string) => void
}

export function Thread({ state, agent, onChooseModel, onRetry }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  // Follow the stream unless the reader has scrolled up. A card docking below also shrinks this.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [state.items, state.permissions])

  const lastPrompt = state.items.findLastIndex((i) => i.kind === 'user')
  const asked = state.items[lastPrompt]

  return (
    <div
      className="thread" ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      <div className="column">
        {state.items.length === 0 && state.status === 'ready' && <p className="empty">What should we work on?</p>}
        {state.items.map((item, at) => {
          if (item.kind === 'user') return <div key={item.id} className="user" dir="auto">{item.text}</div>
          if (item.kind === 'agent') return <div key={item.id} className="agent markdown"><Markdown text={item.text} /></div>
          if (item.kind === 'tool') {
            return <ToolRow key={item.id} item={item} live={state.status === 'running' && at > lastPrompt} waiting={state.permissions.length > 0} />
          }
          if (!item.signIn) return <p key={item.id} className="notice">{item.text}</p>
          // Only the latest failure can be acted on.
          const latest = at === state.items.length - 1 && state.status === 'ready'
          return (
            <SignIn
              key={item.id} item={item} agent={agent}
              onChooseModel={latest ? onChooseModel : undefined}
              onRetry={latest && asked?.kind === 'user' ? () => onRetry(asked.text) : undefined}
            />
          )
        })}
        {state.status === 'starting' && (
          <p className="notice" role={state.queued ? 'status' : undefined}>{state.queued ? 'Starting the agent. Your message goes next.' : 'Starting the agent…'}</p>
        )}
        {state.status === 'running' && state.permissions.length === 0 && <p className="notice" role="status">Working…</p>}
        {state.error && <pre className="error" role="alert">{state.error}</pre>}
      </div>
    </div>
  )
}
