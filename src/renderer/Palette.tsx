import { Fragment, useEffect, useRef, useState, type RefObject } from 'react'
import { LuCheck, LuSearch } from 'react-icons/lu'
import { label, search, type Command } from './commands'
import { usePlacement } from './place'

interface Props {
  commands: Command[]
  onClose: () => void
  label?: string
  placeholder?: string
  /** Entries that are not filtered, such as "open the typed path". */
  extra?: (query: string) => Command[]
  /** Opens above the element it is placed in, instead of at the top of the window. */
  above?: boolean
  /** Where focus goes on close; defaults to wherever it was. */
  returnTo?: RefObject<HTMLElement | null>
}

export function Palette({ commands, onClose, label: name = 'Commands', placeholder = 'Type a command', extra, above, returnTo }: Props) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const place = usePlacement(box, '.workspace', above === true)
  const results = [...search(commands, query), ...(extra?.(query) ?? [])]
  const current = useRef<HTMLLIElement>(null)
  // Braces matter: scrollIntoView returns a promise here, which React would take for a cleanup.
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }) }, [index, results.length])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    input.current?.focus()
    return () => (returnTo?.current ?? before)?.focus()
  }, [returnTo])

  const run = (command: Command | undefined): void => {
    if (!command) return
    onClose()
    // After the palette has restored focus, so commands that move focus win.
    setTimeout(command.run, 0)
  }

  const panel = (
      <div className={above ? 'palette above' : 'palette'} role="dialog" aria-label={name} ref={box} style={place} onMouseDown={(e) => e.stopPropagation()}>
        <div className="search">
        <LuSearch aria-hidden />
        <input
          ref={input} value={query} placeholder={placeholder} aria-label={above ? name : 'Command'}
          role="combobox" aria-expanded aria-controls="entries" aria-activedescendant={results[index] ? `entry-${index}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, results.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)) }
            else if (e.key === 'Enter') { e.preventDefault(); run(results[index]) }
            else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); onClose() }
          }}
        />
        </div>
        <ul id="entries" role="listbox" aria-label={name}>
          {results.map((c, i) => (
            <Fragment key={c.id}>
              {c.group && c.group !== results[i - 1]?.group && <li role="presentation" className="group">{c.group}</li>}
              <li role="option" id={`entry-${i}`} ref={i === index ? current : undefined} aria-selected={i === index} aria-current={c.current || undefined} onMouseMove={() => setIndex(i)} onClick={() => run(c)}>
                {c.icon && <c.icon aria-hidden />}
                <span>{c.title}</span>
                {c.hint && <small className="hint">{c.hint}</small>}
                {c.current && <LuCheck aria-hidden />}
                {c.key && <kbd>{label(c.key)}</kbd>}
              </li>
            </Fragment>
          ))}
          {results.length === 0 && <li role="presentation" className="empty">No commands</li>}
        </ul>
      </div>
  )
  // Placed beside its trigger, not inside the backdrop, so it can be positioned against it.
  if (above) return <><div className="scrim clear" onMouseDown={onClose} />{panel}</>
  return <div className="scrim" onMouseDown={onClose}>{panel}</div>
}
