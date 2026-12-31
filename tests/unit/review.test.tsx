// @vitest-environment jsdom
import './dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReviewProvider, useReview } from '../../src/renderer/ReviewContext'
import { ReviewTab } from '../../src/renderer/ReviewTab'
import type { ReactNode } from 'react'
import type { DiffFile } from '../../src/shared/api'

vi.mock('@monaco-editor/react', () => ({
  default: ({ value }: { value?: string }) => <div data-testid="monaco-editor" data-value={value ?? ''} />,
  DiffEditor: ({ original, modified }: { original?: string; modified?: string }) => (
    <div data-testid="diff-editor" data-original={original ?? ''} data-modified={modified ?? ''} />
  ),
}))

afterEach(cleanup)

const sampleFiles: DiffFile[] = [
  { path: 'src/app.ts', status: 'M', before: 'old content', after: 'new content', language: 'typescript' },
  { path: 'src/ui.ts', status: 'A', before: '', after: 'brand new', language: 'typescript' },
  { path: 'README.md', status: 'D', before: 'deleted', after: '', language: 'markdown' },
]

describe('ReviewContext', () => {
  function Consumer(): ReactNode {
    const { files, setFiles } = useReview()
    return (
      <div>
        <span data-testid="count">{files.length}</span>
        <button onClick={() => setFiles(sampleFiles)}>load</button>
        <button onClick={() => setFiles([])}>clear</button>
      </div>
    )
  }

  it('starts with no files', () => {
    render(<ReviewProvider><Consumer /></ReviewProvider>)
    expect(screen.getByTestId('count').textContent).toBe('0')
  })

  it('setFiles updates the file list', () => {
    render(<ReviewProvider><Consumer /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getByTestId('count').textContent).toBe('3')
  })

  it('setFiles can clear the list', () => {
    render(<ReviewProvider><Consumer /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    act(() => fireEvent.click(screen.getByText('clear')))
    expect(screen.getByTestId('count').textContent).toBe('0')
  })

  it('provides stable setFiles identity', () => {
    const renders: Array<(files: DiffFile[]) => void> = []
    function Tracker(): ReactNode {
      const { setFiles } = useReview()
      renders.push(setFiles)
      return null
    }
    render(<ReviewProvider><Tracker /></ReviewProvider>)
    expect(renders.length).toBeGreaterThan(0)
    // All captured references should be the same (memoized)
    const first = renders[0]!
    for (const fn of renders) expect(fn).toBe(first)
  })
})

describe('ReviewTab', () => {
  it('shows empty state when no files', () => {
    render(<ReviewProvider><ReviewTab /></ReviewProvider>)
    expect(screen.getByText('No changes since last commit.')).toBeTruthy()
  })

  it('renders diff editor and file tree when files are loaded', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getByTestId('diff-editor')).toBeTruthy()
    expect(screen.getByText('app.ts')).toBeTruthy()
    expect(screen.getByText('ui.ts')).toBeTruthy()
    expect(screen.getByText('README.md')).toBeTruthy()
  })

  it('shows file status badges', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getAllByText('M').length).toBeGreaterThan(0)
    expect(screen.getAllByText('A').length).toBeGreaterThan(0)
    expect(screen.getAllByText('D').length).toBeGreaterThan(0)
  })

  it('groups files under directory headers', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getByText('src')).toBeTruthy()
  })

  it('selects a file on click and updates diff editor', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    const uiFile = screen.getByText('ui.ts')
    act(() => fireEvent.click(uiFile))
    const diffEditor = screen.getByTestId('diff-editor')
    expect(diffEditor.getAttribute('data-modified')).toBe('brand new')
  })

  it('renders split/inline toggle buttons', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getByText('split')).toBeTruthy()
    expect(screen.getByText('inline')).toBeTruthy()
  })

  it('switches between split and inline modes', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    // before/after labels appear in split mode
    expect(screen.getByText('before')).toBeTruthy()
    act(() => fireEvent.click(screen.getByText('inline')))
    expect(screen.queryByText('before')).toBeNull()
    act(() => fireEvent.click(screen.getByText('split')))
    expect(screen.getByText('before')).toBeTruthy()
  })

  it('collapses and expands a directory on click', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    const dirHeader = screen.getByText('src')
    act(() => fireEvent.click(dirHeader))
    // Files under src should be hidden
    expect(screen.queryByText('app.ts')).toBeNull()
    act(() => fireEvent.click(dirHeader))
    // Files under src should be visible again
    expect(screen.getByText('app.ts')).toBeTruthy()
  })

  it('shows keyboard hint bar', () => {
    function Setup(): ReactNode {
      const { setFiles } = useReview()
      return <button onClick={() => setFiles(sampleFiles)}>load</button>
    }
    render(<ReviewProvider><Setup /><ReviewTab /></ReviewProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getByText(/j\/k file/)).toBeTruthy()
  })
})
