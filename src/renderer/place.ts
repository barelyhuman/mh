import { useEffect, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'

/**
 * Places a popover against the composer it sits in: lined up with its trigger,
 * above or below on whichever side has the room, and never taller than that room.
 */
export function usePlacement(panel: RefObject<HTMLElement | null>, trigger: string, active = true): CSSProperties {
  const [place, setPlace] = useState<{ left: number; maxHeight: number; top: string | null }>({ left: 0, maxHeight: 480, top: null })
  const measure = (): void => {
    const box = panel.current?.parentElement
    if (!active || !box) return
    const outer = box.getBoundingClientRect()
    const at = box.querySelector(trigger)?.getBoundingClientRect().left ?? outer.left
    const left = Math.max(0, Math.min(at - outer.left, outer.width - panel.current!.offsetWidth))
    // 8px from the composer and 8px from the window's edge.
    const above = outer.top - 16
    const below = window.innerHeight - outer.bottom - 16
    const down = above < 360 && below > above
    const room = down ? below : above
    // Nothing is laid out yet (or in a test without layout).
    const laid = outer.height > 0
    // Too little on either side (a short window, a long draft): cover the composer instead.
    const cover = laid && room < 280
    const maxHeight = !laid ? 480 : cover ? Math.min(window.innerHeight - 16, 360) : room
    const top = cover ? `${8 - outer.top}px`
      : down ? 'calc(100% + 8px)' : null
    setPlace((was) => (was.left === left && was.maxHeight === maxHeight && was.top === top ? was : { left, maxHeight, top }))
  }
  useLayoutEffect(measure)
  useEffect(() => {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  if (!active) return {}
  return { left: place.left, maxHeight: place.maxHeight, ...(place.top === null ? {} : { top: place.top, bottom: 'auto' }) }
}
