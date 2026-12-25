import { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { LuCircleAlert } from 'react-icons/lu'
import type { Permission } from '../shared/thread'
import { label } from './commands'

interface Props {
  permission: Permission
  /** Where it happens, or who asks. */
  context: string
  onAnswer: (option: string) => void
}

/** What is waiting for you, docked above the composer. */
export function PermissionCard({ permission, context, onAnswer }: Props) {
  const reject = useRef<HTMLButtonElement>(null)
  // Focus the safe choice, so a stray Enter never approves anything.
  useEffect(() => reject.current?.focus(), [])
  const lines = permission.detail?.split('\n').length ?? 0
  const safe = permission.options.find((o) => o.kind.startsWith('reject'))
  const once = permission.options.find((o) => o.kind === 'allow_once')
  return (
    <section className="permission" role="group" aria-label="Permission request">
      <div className="ask">
        <LuCircleAlert aria-hidden />
        <h2>{permission.title}</h2>
        <small>{context}</small>
      </div>
      <div className="body">
        {/* Focusable, so a long command can be scrolled from the keyboard. */}
        {permission.detail && <pre className="detail" tabIndex={0} aria-label="What will happen">{permission.detail}</pre>}
        {/* macOS hides scrollbars, so say when there is more than the box shows. */}
        {lines > 8 && <p className="more">{lines} lines. Scroll to read all of them.</p>}
        {permission.plan && <div className="plan markdown"><Markdown remarkPlugins={[remarkGfm]}>{permission.plan}</Markdown></div>}
      </div>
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
