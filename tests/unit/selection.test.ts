// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_SELECTION_CHARS, selectionRect, selectionSegments } from '../../src/renderer/selection'

function mount(html: string): HTMLElement {
  document.body.innerHTML = `<div class="root">${html}</div>`
  return document.querySelector('.root')!
}
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks() })

describe('text selection', () => {
  it('maps a partial selection across items to labeled pieces', () => {
    const root = mount('<div data-item-id="u" data-item-kind="user">Hello world</div><div data-item-id="a" data-item-kind="agent"><p>Done now</p></div>')
    const user = root.querySelector('[data-item-id="u"]')!.firstChild!
    const p = root.querySelector('[data-item-id="a"] p')!.firstChild!
    const range = document.createRange()
    range.setStart(user, 6)
    range.setEnd(p, 4)
    expect(selectionSegments(range, root)).toEqual([
      { kind: 'user', text: 'world' },
      { kind: 'agent', text: 'Done' },
    ])
  })

  it('keeps tools and notices, skips empty pieces, and shortens very large selections', () => {
    const long = 'x'.repeat(MAX_SELECTION_CHARS + 200)
    const root = mount(`<div data-item-id="u" data-item-kind="user">${long}</div><div data-item-id="t" data-item-kind="tool">Read a.ts</div><div data-item-id="n" data-item-kind="notice">  </div>`)
    const range = document.createRange()
    range.selectNodeContents(root)
    const segments = selectionSegments(range, root)
    expect(segments).toHaveLength(1)
    expect(segments[0]!.kind).toBe('user')
    expect(segments[0]!.text).toHaveLength(MAX_SELECTION_CHARS + 1)
    expect(segments[0]!.text.endsWith('…')).toBe(true)
  })

  it('places a rect at the end of the selection, or none when it has no size', () => {
    const make = (rects: DOMRect[], box: DOMRect | null) => ({
      getClientRects: () => rects,
      getBoundingClientRect: () => box,
    }) as unknown as Range
    const box = { left: 1, top: 2, right: 11, bottom: 22, width: 10, height: 20 } as DOMRect
    const last = { left: 5, top: 6, right: 15, bottom: 26, width: 10, height: 20 } as DOMRect
    expect(selectionRect(make([box, last], box))).toEqual(last)
    expect(selectionRect(make([], box))).toEqual(box)
    const zero = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect
    expect(selectionRect(make([], zero))).toBeNull()
  })
})
