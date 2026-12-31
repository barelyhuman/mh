import { useState, type CSSProperties, type PointerEvent } from 'react'

const PANES = {
  sidebar: { min: 160, max: 320, start: 216, towards: 1, name: 'Resize sidebar' },
  info: { min: 200, max: 360, start: 232, towards: -1, name: 'Resize info pane' },
  side: { min: 200, max: 480, start: 320, towards: -1, name: 'Resize side chat' },
}
export type Pane = keyof typeof PANES

/** A pane's width: unset until the user chooses one, so the narrow-window default applies. */
export function useWidth(pane: Pane): { width: number; style: CSSProperties; set: (width: number) => void; reset: () => void } {
  const { min, max, start } = PANES[pane]
  const [chosen, setChosen] = useState(() => Number(localStorage.getItem(`${pane}.width`)) || null)
  return {
    width: chosen ?? start,
    style: chosen ? { width: chosen } : {},
    set: (width) => {
      const next = Math.round(Math.max(min, Math.min(width, max)))
      localStorage.setItem(`${pane}.width`, String(next))
      setChosen(next)
    },
    reset: () => { localStorage.removeItem(`${pane}.width`); setChosen(null) },
  }
}

/** The line between a pane and the conversation. Drag it, or use the arrow keys. */
export function Resizer({ pane, size }: { pane: Pane; size: ReturnType<typeof useWidth> }) {
  const { min, max, towards, name } = PANES[pane]
  const drag = (down: PointerEvent<HTMLDivElement>): void => {
    down.preventDefault()
    const handle = down.currentTarget
    const beside = (towards > 0 ? handle.previousElementSibling : handle.nextElementSibling) as HTMLElement
    const from = { x: down.clientX, width: beside.offsetWidth }
    handle.setPointerCapture(down.pointerId)
    const move = (e: globalThis.PointerEvent): void => size.set(from.width + towards * (e.clientX - from.x))
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true })
  }
  return (
    <div
      className="resizer" role="separator" aria-orientation="vertical" aria-label={name}
      aria-valuenow={size.width} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      onPointerDown={drag} onDoubleClick={size.reset}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0
        const to = step ? size.width + towards * step : e.key === 'Home' ? min : e.key === 'End' ? max : null
        if (to === null) return
        e.preventDefault()
        size.set(to)
      }}
    />
  )
}
