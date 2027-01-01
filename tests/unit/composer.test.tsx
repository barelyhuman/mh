// @vitest-environment jsdom
import './dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { Composer } from '../../src/renderer/Composer'
import { initialState, type ThreadState } from '../../src/shared/thread'
import type { MentionSource } from '../../src/renderer/Extensions'

afterEach(cleanup)

const ready: ThreadState = {
  ...initialState, folder: '/work', status: 'ready', agent: 'pi', mode: 'default', modes: [],
}

function renderComposer(overrides: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onDraft = vi.fn()
  const onSubmit = vi.fn()
  const onStop = vi.fn()

  function Wrapper() {
    const [draft, setDraft] = React.useState('')
    return (
      <Composer
        id="t1"
        state={ready}
        agent="pi"
        draft={draft}
        onDraft={(t) => { setDraft(t); onDraft(t) }}
        onSubmit={onSubmit}
        onStop={onStop}
        placeholder="Ask…"
        fresh
        allowPill={false}
        showWorkspace={false}
        {...overrides}
      />
    )
  }

  render(<Wrapper />)
  const prompt = () => screen.getByLabelText<HTMLDivElement>('Prompt')
  const setPrompt = (el: HTMLElement, text: string) => { el.textContent = text; fireEvent.input(el) }
  return { prompt, setPrompt, onDraft, onSubmit }
}

describe('Composer', () => {
  describe('input handling', () => {
    it('calls onDraft with plain text on input', () => {
      const { prompt, setPrompt, onDraft } = renderComposer()
      setPrompt(prompt(), 'hello world')
      expect(onDraft).toHaveBeenCalledWith('hello world')
    })

    it('calls onDraft with empty string when content is cleared', () => {
      const { prompt, setPrompt, onDraft } = renderComposer()
      setPrompt(prompt(), 'some text')
      setPrompt(prompt(), '')
      expect(onDraft).toHaveBeenLastCalledWith('')
    })

    it('extracts text from nested divs (newline per div)', () => {
      const { prompt, onDraft } = renderComposer()
      const el = prompt()
      // Simulate contenteditable line break (browser inserts a div per line)
      el.innerHTML = '<div>line one</div><div>line two</div>'
      fireEvent.input(el)
      expect(onDraft).toHaveBeenCalledWith('line one\nline two')
    })

    it('extracts text with BR as newline', () => {
      const { prompt, onDraft } = renderComposer()
      const el = prompt()
      el.innerHTML = 'first<br>second'
      fireEvent.input(el)
      expect(onDraft).toHaveBeenCalledWith('first\nsecond')
    })

    it('extracts mention pill as @[label](id) token', () => {
      const { prompt, onDraft } = renderComposer()
      const el = prompt()
      // Create a mention pill span
      const pill = document.createElement('span')
      pill.dataset.mid = 'src/index.ts'
      pill.dataset.ml = 'index.ts'
      el.textContent = ''
      el.appendChild(document.createTextNode('check '))
      el.appendChild(pill)
      el.appendChild(document.createTextNode(' please'))
      fireEvent.input(el)
      expect(onDraft).toHaveBeenCalledWith('check @[index.ts](src/index.ts) please')
    })
  })

  describe('keyboard handling', () => {
    it('calls onSubmit on Enter (not Shift+Enter)', async () => {
      const { prompt, setPrompt, onSubmit } = renderComposer()
      setPrompt(prompt(), 'go')
      await act(async () => { fireEvent.keyDown(prompt(), { key: 'Enter' }) })
      expect(onSubmit).toHaveBeenCalledOnce()
    })

    it('does not submit on Shift+Enter', () => {
      const { prompt, setPrompt, onSubmit } = renderComposer()
      setPrompt(prompt(), 'go')
      fireEvent.keyDown(prompt(), { key: 'Enter', shiftKey: true })
      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('does not submit empty prompt', () => {
      const { prompt, onSubmit } = renderComposer()
      fireEvent.keyDown(prompt(), { key: 'Enter' })
      expect(onSubmit).not.toHaveBeenCalled()
    })
  })

  describe('paste handling', () => {
    it('inserts plain text from clipboard, stripping formatting', () => {
      const { prompt, onDraft } = renderComposer()
      prompt().focus()
      // Place cursor at start
      const sel = window.getSelection()!
      const range = document.createRange()
      range.setStart(prompt(), 0)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)

      fireEvent.paste(prompt(), {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'pasted text' : '') },
      })
      expect(onDraft).toHaveBeenCalledWith('pasted text')
    })
  })

  describe('@ mention dropdown', () => {
    const fileMentions: MentionSource[] = [{
      id: 'files',
      trigger: '@',
      search: vi.fn(async (_q: string) => [
        { id: 'src/App.tsx', label: 'App.tsx', detail: 'src/App.tsx' },
        { id: 'src/main.tsx', label: 'main.tsx', detail: 'src/main.tsx' },
      ]),
    }]

    it('shows mention dropdown when typing @', async () => {
      const { prompt } = renderComposer({ mentions: fileMentions })
      const el = prompt()
      el.focus()

      // Type '@' at start
      el.textContent = '@'
      const sel = window.getSelection()!
      const range = document.createRange()
      range.setStart(el.firstChild!, 1)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)

      await act(async () => { fireEvent.input(el) })
      await act(async () => {}) // let search resolve

      expect(screen.getByRole('listbox', { name: 'Files' })).toBeTruthy()
      expect(screen.getByText('App.tsx')).toBeTruthy()
    })

    it('navigates mention items with ArrowDown/ArrowUp', async () => {
      const { prompt } = renderComposer({ mentions: fileMentions })
      const el = prompt()
      el.focus()
      el.textContent = '@'
      const sel = window.getSelection()!
      const range = document.createRange()
      range.setStart(el.firstChild!, 1)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)

      await act(async () => { fireEvent.input(el) })
      await act(async () => {})

      // First item is selected by default (index 0)
      const options = screen.getAllByRole('option')
      expect(options[0]!.getAttribute('aria-selected')).toBe('true')
      expect(options[1]!.getAttribute('aria-selected')).toBe('false')

      // ArrowDown → select second item
      fireEvent.keyDown(el, { key: 'ArrowDown' })
      expect(options[1]!.getAttribute('aria-selected')).toBe('true')

      // ArrowUp → back to first
      fireEvent.keyDown(el, { key: 'ArrowUp' })
      expect(options[0]!.getAttribute('aria-selected')).toBe('true')
    })

    it('inserts pill on Enter when mention is open', async () => {
      const { prompt, onDraft } = renderComposer({ mentions: fileMentions })
      const el = prompt()
      el.focus()
      el.textContent = '@'
      const sel = window.getSelection()!
      const range = document.createRange()
      range.setStart(el.firstChild!, 1)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)

      await act(async () => { fireEvent.input(el) })
      await act(async () => {})

      // Press Enter to select first mention
      await act(async () => { fireEvent.keyDown(el, { key: 'Enter' }) })

      // Mention dropdown should be gone
      expect(screen.queryByRole('listbox', { name: 'Files' })).toBeNull()
      // onDraft called with pill token
      expect(onDraft).toHaveBeenCalledWith(expect.stringContaining('@[App.tsx](src/App.tsx)'))
    })

    it('inserts pill on Tab when mention is open', async () => {
      const { prompt, onDraft } = renderComposer({ mentions: fileMentions })
      const el = prompt()
      el.focus()
      el.textContent = '@'
      const sel = window.getSelection()!
      const range = document.createRange()
      range.setStart(el.firstChild!, 1)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)

      await act(async () => { fireEvent.input(el) })
      await act(async () => {})

      await act(async () => { fireEvent.keyDown(el, { key: 'Tab' }) })
      expect(screen.queryByRole('listbox', { name: 'Files' })).toBeNull()
      expect(onDraft).toHaveBeenCalledWith(expect.stringContaining('@[App.tsx](src/App.tsx)'))
    })

    it('closes mention on Escape', async () => {
      const { prompt } = renderComposer({ mentions: fileMentions })
      const el = prompt()
      el.focus()
      el.textContent = '@'
      const sel = window.getSelection()!
      const range = document.createRange()
      range.setStart(el.firstChild!, 1)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)

      await act(async () => { fireEvent.input(el) })
      await act(async () => {})

      fireEvent.keyDown(el, { key: 'Escape' })
      expect(screen.queryByRole('listbox', { name: 'Files' })).toBeNull()
    })

    it('inserts pill on mouse click of mention item', async () => {
      const { prompt, onDraft } = renderComposer({ mentions: fileMentions })
      const el = prompt()
      el.focus()
      el.textContent = '@'
      const sel = window.getSelection()!
      const range = document.createRange()
      range.setStart(el.firstChild!, 1)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)

      await act(async () => { fireEvent.input(el) })
      await act(async () => {})

      const options = screen.getAllByRole('option')
      fireEvent.mouseDown(options[1]!) // click 'main.tsx'
      expect(onDraft).toHaveBeenCalledWith(expect.stringContaining('@[main.tsx](src/main.tsx)'))
    })
  })
})
