import { useEffect, useRef } from 'react'

export interface Question { title: string; detail: string; action: string; run: () => void }

export function Confirm({ question, onClose }: { question: Question; onClose: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    cancel.current?.focus()
    return () => before?.focus()
  }, [])
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div
        className="confirm" role="alertdialog" aria-label={question.title} onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}
      >
        <h2>{question.title}</h2>
        <p>{question.detail}</p>
        <div className="choices">
          <button ref={cancel} onClick={onClose}>Cancel</button>
          <button onClick={() => { onClose(); question.run() }}>{question.action}</button>
        </div>
      </div>
    </div>
  )
}
