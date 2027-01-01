// @vitest-environment jsdom
import './dialog'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EditorProvider, useEditor } from '../../src/renderer/EditorContext'
import { EditorTab, EditorTabTitle } from '../../src/renderer/EditorTab'
import type { Api } from '../../src/shared/api'

let monacoChange: ((v: string) => void) | undefined

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, onChange, onMount }: { value?: string; onChange?: (v: string) => void; onMount?: (ed: unknown) => void }) => {
    monacoChange = onChange
    onMount?.({ getValue: () => value ?? '' })
    return <div data-testid="monaco-editor" data-value={value ?? ''} />
  },
}))

afterEach(cleanup)

const noop = (): (() => void) => () => {}

function makeApi(overrides: Partial<Api> = {}): Api {
  return {
    getState: vi.fn(async () => { throw new Error('not used') }),
    onState: vi.fn(noop),
    openWorkspace: vi.fn(async () => null),
    browse: vi.fn(async () => null),
    openThread: vi.fn(async () => {}),
    newThread: vi.fn(async () => {}),
    removeThread: vi.fn(async () => {}),
    removeWorkspace: vi.fn(async () => {}),
    restoreThread: vi.fn(async () => {}),
    threadMenu: vi.fn(async () => {}),
    onCommand: vi.fn(noop),
    restartAgents: vi.fn(async () => {}),
    prompt: vi.fn(async () => {}),
    sideChat: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    answer: vi.fn(async () => {}),
    setMode: vi.fn(async () => {}),
    setOption: vi.fn(async () => null),
    sidePrompt: vi.fn(async () => {}),
    sideStop: vi.fn(async () => {}),
    sideAnswer: vi.fn(async () => {}),
    sideSetMode: vi.fn(async () => {}),
    sideSetOption: vi.fn(async () => null),
    closeSideChat: vi.fn(async () => {}),
    getExtensions: vi.fn(async () => ({ statuses: [], safe: false })),
    onExtensionsChange: vi.fn(noop),
    onExtensionReload: vi.fn(noop),
    disableExtension: vi.fn(async () => {}),
    callExtension: vi.fn(async () => {}),
    openExtensionsFolder: vi.fn(async () => {}),
    addMcpServer: vi.fn(async () => {}),
    listMcpServers: vi.fn(async () => ({})),
    editorRead: vi.fn(async () => ({ content: 'hello world', language: 'typescript' })),
    editorWrite: vi.fn(async () => ({ ok: true })),
    editorWatch: vi.fn(async () => {}),
    onEditorChanged: vi.fn(noop),
    editorListFiles: vi.fn(async () => ({ files: [] })),
    reviewDiff: vi.fn(async () => []),
    branchInfo: vi.fn(async () => ({ branch: 'main', ahead: 0, behind: 0 })),
    ...overrides,
  }
}

describe('EditorContext', () => {
  it('provides default values without a provider', () => {
    let captured: ReturnType<typeof useEditor> | undefined
    function Probe() {
      captured = useEditor()
      return null
    }
    render(<Probe />)
    expect(captured?.editorPath).toBeNull()
    expect(captured?.editorDirty).toBe(false)
    // Default no-ops are safe to call
    expect(() => captured?.openEditorFile('/test')).not.toThrow()
    expect(() => captured?.setEditorDirty(true)).not.toThrow()
  })

  it('openEditorFile sets path and clears dirty', async () => {
    let captured: ReturnType<typeof useEditor> | undefined
    function Probe() {
      captured = useEditor()
      return null
    }
    render(<EditorProvider><Probe /></EditorProvider>)
    expect(captured!.editorPath).toBeNull()
    await act(() => { captured!.openEditorFile('/foo/bar.ts') })
    expect(captured!.editorPath).toBe('/foo/bar.ts')
    expect(captured!.editorDirty).toBe(false)
  })

  it('setEditorDirty updates dirty state', async () => {
    let captured: ReturnType<typeof useEditor> | undefined
    function Probe() {
      captured = useEditor()
      return null
    }
    render(<EditorProvider><Probe /></EditorProvider>)
    await act(() => { captured!.setEditorDirty(true) })
    expect(captured!.editorDirty).toBe(true)
    await act(() => { captured!.setEditorDirty(false) })
    expect(captured!.editorDirty).toBe(false)
  })

  it('openEditorFile resets dirty to false', async () => {
    let captured: ReturnType<typeof useEditor> | undefined
    function Probe() {
      captured = useEditor()
      return null
    }
    render(<EditorProvider><Probe /></EditorProvider>)
    await act(() => { captured!.setEditorDirty(true) })
    await act(() => { captured!.openEditorFile('/new/file.ts') })
    expect(captured!.editorDirty).toBe(false)
  })
})

describe('EditorTabTitle', () => {
  it('shows "Editor" when no file is open', () => {
    render(<EditorProvider><EditorTabTitle /></EditorProvider>)
    expect(screen.getByText('Editor')).toBeDefined()
  })

  it('shows filename when a file is open', async () => {
    let open: ((p: string) => void) | undefined
    function Opener() {
      const { openEditorFile } = useEditor()
      open = openEditorFile
      return null
    }
    render(<EditorProvider><Opener /><EditorTabTitle /></EditorProvider>)
    await act(() => { open!('/src/main.ts') })
    expect(screen.getByText('main.ts')).toBeDefined()
  })

  it('appends dirty indicator when dirty', async () => {
    let ctx: ReturnType<typeof useEditor> | undefined
    function Probe() {
      ctx = useEditor()
      return null
    }
    render(<EditorProvider><Probe /><EditorTabTitle /></EditorProvider>)
    await act(() => { ctx!.openEditorFile('/src/app.ts') })
    await act(() => { ctx!.setEditorDirty(true) })
    expect(screen.getByText('app.ts ●')).toBeDefined()
  })
})

describe('EditorTab', () => {
  it('shows open-file hint when no path set', () => {
    render(<EditorProvider><EditorTab api={makeApi()} /></EditorProvider>)
    expect(screen.getByText(/⌘P/)).toBeDefined()
  })

  it('reads file content on open', async () => {
    const api = makeApi()
    let open: ((p: string) => void) | undefined
    function Opener() {
      const { openEditorFile } = useEditor()
      open = openEditorFile
      return null
    }
    render(<EditorProvider><Opener /><EditorTab api={api} /></EditorProvider>)
    await act(() => { open!('/src/index.ts') })
    await act(() => {}) // settle promise
    expect(api.editorRead).toHaveBeenCalledWith('/src/index.ts')
    expect(screen.getByTestId('monaco-editor')).toBeDefined()
  })

  it('shows error when read fails', async () => {
    const api = makeApi({ editorRead: vi.fn(async () => ({ error: 'File not found' })) })
    let open: ((p: string) => void) | undefined
    function Opener() {
      const { openEditorFile } = useEditor()
      open = openEditorFile
      return null
    }
    render(<EditorProvider><Opener /><EditorTab api={api} /></EditorProvider>)
    await act(() => { open!('/missing.ts') })
    await act(() => {})
    expect(screen.getByText('File not found')).toBeDefined()
  })

  it('watches file on open', async () => {
    const api = makeApi()
    let open: ((p: string) => void) | undefined
    function Opener() {
      const { openEditorFile } = useEditor()
      open = openEditorFile
      return null
    }
    render(<EditorProvider><Opener /><EditorTab api={api} /></EditorProvider>)
    await act(() => { open!('/src/util.ts') })
    await act(() => {})
    expect(api.editorWatch).toHaveBeenCalledWith('/src/util.ts')
    expect(api.onEditorChanged).toHaveBeenCalled()
  })

  it('saves file on Cmd+S when dirty', async () => {
    const api = makeApi({
      editorRead: vi.fn(async () => ({ content: 'original', language: 'plaintext' })),
    })
    let open: ((p: string) => void) | undefined
    function Opener() {
      const { openEditorFile } = useEditor()
      open = openEditorFile
      return null
    }
    render(<EditorProvider><Opener /><EditorTab api={api} /></EditorProvider>)
    await act(() => { open!('/src/save-me.ts') })
    await act(() => {}) // settle editorRead
    // Simulate user editing
    await act(() => { monacoChange?.('new content') })
    // Press Cmd+S
    await act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, metaKey: true, key: 's' }))
    })
    await act(() => {}) // settle editorWrite promise
    expect(api.editorWrite).toHaveBeenCalledWith('/src/save-me.ts', 'original') // getValue returns original from mock
  })

  it('shows disk-change banner when file changed on disk with unsaved edits', async () => {
    let fireChanged: ((path: string) => void) | undefined
    const api = makeApi({
      editorRead: vi.fn(async () => ({ content: 'original', language: 'plaintext' })),
      onEditorChanged: vi.fn((listener) => { fireChanged = listener; return () => {} }),
    })
    let open: ((p: string) => void) | undefined
    function Opener() {
      const { openEditorFile } = useEditor()
      open = openEditorFile
      return null
    }
    render(<EditorProvider><Opener /><EditorTab api={api} /></EditorProvider>)
    await act(() => { open!('/src/x.ts') })
    await act(() => {}) // settle editorRead promise
    // Simulate user editing — changes from 'original' → triggers dirty via onChange
    await act(() => { monacoChange?.('edited content') })
    // Now file changes on disk
    await act(() => { fireChanged?.('/src/x.ts') })
    expect(screen.getByText(/File changed on disk/)).toBeDefined()
  })
})
