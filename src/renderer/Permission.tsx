import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LuCircleAlert } from 'react-icons/lu'
import type { Permission } from '../shared/thread'
import { label } from './commands'
import { Markdown } from './Markdown'

/**
 * The option ⌘↵ stands for: only when the agent offers exactly one. pi's extensions
 * report every choice that is not a refusal as "once", "Always allow" included.
 */
export function onlyOnce(permission: Permission | undefined) {
  const once = permission?.options.filter((o) => o.kind === 'allow_once') ?? []
  return once.length === 1 ? once[0] : undefined
}

interface Props {
  permission: Permission
  /** Where it happens, or who asks. */
  context: string
  onAnswer: (option: string) => void
}

/** What is waiting for you, docked above the composer. */
export function PermissionCard({ permission, context, onAnswer }: Props) {
  const reject = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState(false)
  // Focus the safe choice, so a stray Enter never approves anything. But never take
  // the keyboard from someone who is writing, or from an open popover.
  useEffect(() => {
    const at = document.activeElement
    const ce = at instanceof HTMLElement ? at.getAttribute('contenteditable') : null
    if ((at instanceof HTMLTextAreaElement && at.value) || (ce !== null && ce !== 'false' && !!(at as HTMLElement).textContent)) return
    if (at?.closest('[role=dialog], dialog')) return
    reject.current?.focus()
  }, [])
  // macOS hides scrollbars, so say when there is more than the card shows.
  useLayoutEffect(() => {
    const el = body.current!
    const measure = (): void => setCut([el, ...el.querySelectorAll<HTMLElement>('.detail')].some((e) => e.scrollHeight > e.clientHeight + 1))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const lines = permission.detail?.split('\n').length ?? 0
  const safe = permission.options.find((o) => o.kind.startsWith('reject'))
  const once = onlyOnce(permission)
  return (
    <section className="permission" role="group" aria-label="Permission request" aria-describedby="asked">
      <div className="ask" id="asked">
        <LuCircleAlert aria-hidden />
        <h2>{permission.title}</h2>
        <small>{context}</small>
      </div>
      <div className="body" ref={body}>
        {/* Focusable, so a long command can be scrolled from the keyboard. */}
        {permission.detail && <pre className="detail" tabIndex={0} aria-label="What will happen">{permission.detail}</pre>}
        {permission.plan && <div className="plan markdown"><Markdown text={permission.plan} /></div>}
      </div>
      {(cut || lines > 8) && <p className="more">{lines > 1 ? `${lines} lines. ` : ''}Scroll to read all of {permission.plan ? 'it' : 'them'}.</p>}
      <div className="choices">
        {/* Rejecting always comes first, whatever order the agent sends. */}
        {[...permission.options].sort((a, b) => Number(b.kind.startsWith('reject')) - Number(a.kind.startsWith('reject'))).map((o) => (
          <button
            type="button" key={o.id} ref={o === safe ? reject : undefined} onClick={() => onAnswer(o.id)}
            className={o === safe ? 'quiet' : undefined}
          >
            {o.name}
            {o === once && <kbd aria-hidden>{label('mod+enter')}</kbd>}
          </button>
        ))}
      </div>
    </section>
  )
}
