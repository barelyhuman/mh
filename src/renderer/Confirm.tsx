import { useEffect, useRef } from 'react'

export interface Question { title: string; detail: string; action: string; run: () => void }

/** A native modal dialog: everything behind it is out of reach while it is open. */
export function Confirm({ question, onClose }: { question: Question; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    dialog.current!.showModal()
    cancel.current?.focus()
    return () => before?.focus()
  }, [])
  return (
    <dialog
      ref={dialog} className="confirm" role="alertdialog" aria-label={question.title} aria-describedby="confirm-detail"
      // Escape arrives as "cancel". The dialog goes when its question does.
      onCancel={(e) => { e.preventDefault(); onClose() }}
      // A click on the backdrop lands on the dialog itself.
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="sheet">
        <h2>{question.title}</h2>
        <p id="confirm-detail">{question.detail}</p>
        <div className="choices">
          <button ref={cancel} onClick={onClose}>Cancel</button>
          <button className="destructive" onClick={() => { onClose(); question.run() }}>{question.action}</button>
        </div>
      </div>
    </dialog>
  )
}
