import type { ContextKind, ContextSegment } from '../shared/thread'

/** A very large selection is shortened so one drag cannot make an enormous prompt. */
export const MAX_SELECTION_CHARS = 4000

export interface SelectionRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

/** The part of a DOM range that falls inside one item element. */
function clipped(range: Range, element: Element): string {
  const bounds = document.createRange()
  bounds.selectNodeContents(element)
  const piece = document.createRange()
  if (range.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) piece.setStart(bounds.startContainer, bounds.startOffset)
  else piece.setStart(range.startContainer, range.startOffset)
  if (range.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) piece.setEnd(bounds.endContainer, bounds.endOffset)
  else piece.setEnd(range.endContainer, range.endOffset)
  return piece.collapsed ? '' : piece.toString()
}

/** Maps a native text selection to labeled pieces of the conversation it touches. */
export function selectionSegments(range: Range, root: Element): ContextSegment[] {
  const segments: ContextSegment[] = []
  let left = MAX_SELECTION_CHARS
  for (const element of root.querySelectorAll<HTMLElement>('[data-item-id][data-item-kind]')) {
    if (left <= 0) break
    if (!range.intersectsNode(element)) continue
    const text = clipped(range, element).replace(/\u00a0/g, ' ').trim()
    if (!text) continue
    const kind = element.dataset.itemKind as ContextKind
    let chosen = text
    if (chosen.length > left) {
      chosen = `${chosen.slice(0, left)}…`
      left = 0
    } else left -= chosen.length
    segments.push({ kind, text: chosen })
  }
  return segments
}

/** Where the selection ends, in viewport coordinates. */
export function selectionRect(range: Range): SelectionRect | null {
  const rects = typeof range.getClientRects === 'function' ? range.getClientRects() : []
  const rect = rects.length ? rects[rects.length - 1]! : range.getBoundingClientRect()
  if (!rect || (rect.width === 0 && rect.height === 0)) return null
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
}
