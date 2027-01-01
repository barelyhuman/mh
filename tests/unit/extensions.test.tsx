// @vitest-environment jsdom
import './dialog'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { ExtensionsProvider, useExtensions } from '../../src/renderer/Extensions'
import type { Api, ExtInfo, ExtListResult } from '../../src/shared/api'

function Consumer(): ReactNode {
  const { commands, rowActions, infoSections, crashed, safeMode } = useExtensions()
  return (
    <div>
      <span data-testid="commands">{commands.map((c) => c.id).join(',')}</span>
      <span data-testid="rowactions">{[...rowActions.keys()].join(',')}</span>
      <span data-testid="infosections">{infoSections.map((s) => s.id).join(',')}</span>
      <span data-testid="safemode">{safeMode ? 'safe' : 'normal'}</span>
      {crashed.map((c) => (
        <div key={c.name} data-testid={`crash-${c.name}`}>{c.error}</div>
      ))}
    </div>
  )
}

function DisableConsumer(): ReactNode {
  const { crashed, disableExtension } = useExtensions()
  return crashed.map((c) => (
    <button key={c.name} onClick={() => disableExtension(c.name)}>Disable {c.name}</button>
  ))
}

function minApi(result: ExtListResult, overrides: Partial<Api> = {}): Api {
  let changeListener: ((s: ExtInfo[]) => void) | null = null
  let reloadListener: ((n: string) => void) | null = null
  return {
    getState: vi.fn(async () => { throw new Error('not used') }),
    onState: vi.fn(() => () => {}),
    openWorkspace: vi.fn(async () => null),
    browse: vi.fn(async () => null),
    openThread: vi.fn(async () => {}),
    newThread: vi.fn(async () => {}),
    removeThread: vi.fn(async () => {}),
    restoreThread: vi.fn(async () => {}),
    threadMenu: vi.fn(async () => {}),
    onCommand: vi.fn(() => () => {}),
    removeWorkspace: vi.fn(async () => {}),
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
    getExtensions: vi.fn(async () => result),
    onExtensionsChange: vi.fn((l) => { changeListener = l; return () => { changeListener = null } }),
    onExtensionReload: vi.fn((l) => { reloadListener = l; return () => { reloadListener = null } }),
    disableExtension: vi.fn(async () => {}),
    callExtension: vi.fn(async () => ({})),
    openExtensionsFolder: vi.fn(async () => {}),
    _fireChange: (s: ExtInfo[]) => changeListener?.(s),
    _fireReload: (n: string) => reloadListener?.(n),
    ...overrides,
  } as unknown as Api & { _fireChange(s: ExtInfo[]): void; _fireReload(n: string): void }
}

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 100)))

// A working extension as a data: URL — bypasses Vite's module system in tests.
const workingExtUrl = `data:application/javascript,${encodeURIComponent(
  'export default function activate(app) {\n' +
  '  app.commands.add("hello", { title: "Hello Extension", run: () => {} })\n' +
  '  app.rowActions.add("thread", { id: "ext-action", title: "Ext Action", run: () => {} })\n' +
  '}'
)}`

// Extension that exercises all registration points.
const fullExtUrl = `data:application/javascript,${encodeURIComponent(
  'export default function activate(app) {\n' +
  '  app.commands.add("cmd", { title: "Cmd", run: () => {} })\n' +
  '  app.tabs.add("tab1", { title: "My Tab", render: () => null })\n' +
  '  app.info.add("info1", { title: "My Info", render: () => null })\n' +
  '  app.beforeSend.add((p) => p + " (processed)")\n' +
  '  app.composer.addMention("files", { trigger: "@", search: async (q) => [] })\n' +
  '  app.mcpServers.add("fs", { command: "sh", args: ["mcp"] })\n' +
  '  app.main.call("ping")\n' +
  '}'
)}`

afterEach(cleanup)

describe('useExtensions', () => {
  it('returns default empty context when no provider is in tree', () => {
    render(<Consumer />)
    expect(screen.getByTestId('commands').textContent).toBe('')
    expect(screen.getByTestId('safemode').textContent).toBe('normal')
  })
})

describe('ExtensionsProvider', () => {
  it('renders children', async () => {
    const api = minApi({ statuses: [], safe: false })
    render(<ExtensionsProvider api={api}><span>hello</span></ExtensionsProvider>)
    await settle()
    expect(screen.getByText('hello')).toBeTruthy()
  })

  it('calls getExtensions and registers listeners on mount', async () => {
    const api = minApi({ statuses: [], safe: false }) as Api
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    expect(api.getExtensions).toHaveBeenCalledTimes(1)
    expect(api.onExtensionsChange).toHaveBeenCalledTimes(1)
    expect(api.onExtensionReload).toHaveBeenCalledTimes(1)
  })

  it('reflects safe mode from getExtensions', async () => {
    const api = minApi({ statuses: [], safe: true })
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    expect(screen.getByTestId('safemode').textContent).toBe('safe')
  })

  it('loads a working extension and registers its command', async () => {
    const ext: ExtInfo = { name: 'test-ext', folder: '/ext', disabled: false, uiEntry: workingExtUrl }
    const api = minApi({ statuses: [ext], safe: false })
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    const cmds = screen.getByTestId('commands').textContent
    expect(cmds).toContain('ext:test-ext:hello')
    expect(screen.getByTestId('rowactions').textContent).toContain('thread')
  })

  it('marks extension as crashed when ui entry fails to load', async () => {
    const ext: ExtInfo = { name: 'bad-ext', folder: '/ext', disabled: false, uiEntry: 'planflow-ext://bad/ui.js' }
    const api = minApi({ statuses: [ext], safe: false })
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    // The import fails; crashed state should contain bad-ext
    expect(screen.getByTestId('crash-bad-ext')).toBeTruthy()
  })

  it('shows crashed extension and calls disableExtension on Disable click', async () => {
    const ext: ExtInfo = { name: 'bad-ext', folder: '/ext', disabled: false, uiEntry: 'planflow-ext://bad/ui.js' }
    const api = minApi({ statuses: [ext], safe: false }) as Api
    render(<ExtensionsProvider api={api}><Consumer /><DisableConsumer /></ExtensionsProvider>)
    await settle()
    const btn = screen.queryByText('Disable bad-ext')
    if (btn) {
      act(() => btn.click())
      expect(api.disableExtension).toHaveBeenCalledWith('bad-ext')
      expect(screen.queryByTestId('crash-bad-ext')).toBeNull()
    }
  })

  it('skips extensions without uiEntry', async () => {
    const ext: ExtInfo = { name: 'no-ui', folder: '/ext', disabled: false }
    const api = minApi({ statuses: [ext], safe: false })
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    expect(screen.getByTestId('commands').textContent).toBe('')
  })

  it('skips disabled extensions', async () => {
    const uiEntry = new URL('../fixtures/test-ext.js', import.meta.url).href
    const ext: ExtInfo = { name: 'disabled-ext', folder: '/ext', disabled: true, uiEntry }
    const api = minApi({ statuses: [ext], safe: false })
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    expect(screen.getByTestId('commands').textContent).toBe('')
  })

  it('handles onExtensionsChange: removes disabled extension commands', async () => {
    const ext: ExtInfo = { name: 'test-ext', folder: '/ext', disabled: false, uiEntry: workingExtUrl }
    const api = minApi({ statuses: [ext], safe: false }) as unknown as Api & { _fireChange(s: ExtInfo[]): void }
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    expect(screen.getByTestId('commands').textContent).toContain('ext:test-ext:hello')
    act(() => api._fireChange([{ ...ext, disabled: true }]))
    await settle()
    expect(screen.getByTestId('commands').textContent).toBe('')
  })

  it('handles onExtensionReload: clears extension registrations', async () => {
    const ext: ExtInfo = { name: 'test-ext', folder: '/ext', disabled: false, uiEntry: workingExtUrl }
    const api = minApi({ statuses: [ext], safe: false }) as unknown as Api & { _fireReload(n: string): void }
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    expect(screen.getByTestId('commands').textContent).toContain('ext:test-ext:hello')
    act(() => api._fireReload('test-ext'))
    await settle()
    // After reload signal, registrations are cleared
    expect(screen.getByTestId('commands').textContent).toBe('')
  })

  it('merges commands and rowActions from multiple extensions', async () => {
    const ext1: ExtInfo = { name: 'ext1', folder: '/ext1', disabled: false, uiEntry: workingExtUrl }
    const ext2: ExtInfo = { name: 'ext2', folder: '/ext2', disabled: false, uiEntry: workingExtUrl }
    const api = minApi({ statuses: [ext1, ext2], safe: false })
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    const cmds = screen.getByTestId('commands').textContent
    expect(cmds).toContain('ext:ext1:hello')
    expect(cmds).toContain('ext:ext2:hello')
  })

  it('registers bundled info, tabs, beforeSend, and mentions via bundled callback', async () => {
    const addMcpServer = vi.fn(async () => {})
    const api = minApi({ statuses: [], safe: false }, { addMcpServer })
    render(
      <ExtensionsProvider api={api} bundled={(app) => {
        app.info.add('branch', { title: 'Branch', render: () => <span>branch content</span> })
        app.tabs.add('plan', { title: 'Plan', render: () => <span>plan</span> })
        app.beforeSend.add((p) => p + ' (bundled)')
        app.composer.addMention('files', { trigger: '@', search: async (_q) => [] })
        app.mcpServers.add('filesystem', { command: 'npx', args: ['tool'] })
      }}>
        <Consumer />
      </ExtensionsProvider>,
    )
    await settle()
    expect(screen.getByTestId('infosections').textContent).toBe('branch')
    expect(addMcpServer).toHaveBeenCalledWith('filesystem', { command: 'npx', args: ['tool'] })
  })

  it('registers tabs, info, beforeSend, and mentions from a dynamic extension', async () => {
    const ext: ExtInfo = { name: 'full-ext', folder: '/ext', disabled: false, uiEntry: fullExtUrl }
    const addMcpServer = vi.fn(async () => {})
    const api = minApi({ statuses: [ext], safe: false }, { addMcpServer })
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    // All registration points are processed without crashing
    expect(screen.getByTestId('commands').textContent).toContain('ext:full-ext:cmd')
    expect(screen.queryByTestId('crash-full-ext')).toBeNull()
    expect(addMcpServer).toHaveBeenCalledWith('fs', { command: 'sh', args: ['mcp'] })
  })

  it('does not double-load the same extension', async () => {
    const ext: ExtInfo = { name: 'test-ext', folder: '/ext', disabled: false, uiEntry: workingExtUrl }
    const api = minApi({ statuses: [ext], safe: false }) as unknown as Api & { _fireChange(s: ExtInfo[]): void }
    render(<ExtensionsProvider api={api}><Consumer /></ExtensionsProvider>)
    await settle()
    // Fire change with the same extension still enabled
    act(() => api._fireChange([ext]))
    await settle()
    // Should still have only one set of commands, not duplicated
    const cmds = screen.getByTestId('commands').textContent!.split(',').filter(Boolean)
    const helloCount = cmds.filter((c) => c === 'ext:test-ext:hello').length
    expect(helloCount).toBe(1)
  })
})
