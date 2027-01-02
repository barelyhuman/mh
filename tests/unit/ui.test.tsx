// @vitest-environment jsdom
import './dialog'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/App'
import { find, label, matches, search, type Command } from '../../src/renderer/commands'
import { ExtensionsProvider } from '../../src/renderer/Extensions'
import type { Api } from '../../src/shared/api'
import { contextRole, initialApp, initialState, reduce, sideChatContext, sideChatTitle, threadTitle, type AppState, type SideChatState, type ThreadState, type WorkspaceInfo } from '../../src/shared/thread'

const ready: ThreadState = {
  ...initialState, folder: '/work/demo', status: 'ready', agent: 'Fake Agent', mode: 'default',
  modes: [{ id: 'default', name: 'Ask' }, { id: 'plan', name: 'Plan' }],
}

const picking: ThreadState = {
  ...ready,
  settings: {
    model: {
      id: 'model', current: 'acme/swift', choices: [
        { value: 'acme/swift', name: 'Swift 2', provider: 'acme', detail: null },
        { value: 'acme/deep', name: 'Deep 2', provider: 'acme', detail: null },
        { value: 'cloud/broken', name: 'Broken', provider: 'cloud', detail: null },
      ],
    },
    thinking: { id: 'effort', current: 'medium', choices: ['low', 'medium', 'high'].map((v) => ({ value: v, name: v, provider: null, detail: null })) },
  },
}

const home: WorkspaceInfo = { path: '/root/workspace', name: 'home', label: '~/.planflow/workspace', home: true, threads: [] }
const demo: WorkspaceInfo = { path: '/work/demo', name: 'demo', label: '/work/demo', home: false, threads: [{ id: 't1', title: 'Fix it', agent: 'pi', running: false, waiting: false, used: 1 }] }
const wrap = (thread: ThreadState, more: Partial<AppState> = {}): AppState => ({ workspaces: [home, demo], activeId: 't1', agent: 'pi', recent: [], thread, ...more })

function setup(state: ThreadState, more?: Partial<AppState>, bundled?: (app: { tabs: { add(id: string, def: { title: string; render: () => React.ReactNode }): void } }) => void) {
  let push: (s: AppState) => void = () => {}
  let choose: (id: string, byKey: boolean) => void = () => {}
  const api: Api = {
    getState: vi.fn(async () => wrap(state, more)),
    onState: (listener) => { push = listener; return () => {} },
    openWorkspace: vi.fn(async (p) => (p === '/bad' ? 'No such folder: /bad' : null)), browse: vi.fn(async () => null),
    openThread: vi.fn(async () => {}), newThread: vi.fn(async () => {}),
    removeThread: vi.fn(async () => {}), removeWorkspace: vi.fn(async () => {}),
    restoreThread: vi.fn(async () => {}), threadMenu: vi.fn(async () => {}),
    onCommand: (listener) => { choose = listener; return () => {} },
    restartAgents: vi.fn(async () => {}), prompt: vi.fn(async () => {}), sideChat: vi.fn(async () => {}), stop: vi.fn(async () => {}), answer: vi.fn(async () => {}), setMode: vi.fn(async () => {}), setOption: vi.fn(async (_kind, value) => (value === 'acme/broken' ? 'Could not switch: no key' : null)),
    sidePrompt: vi.fn(async () => {}), sideStop: vi.fn(async () => {}), sideAnswer: vi.fn(async () => {}), sideSetMode: vi.fn(async () => {}),
    sideSetOption: vi.fn(async (_kind, value) => (value === 'acme/broken' || value === 'cloud/broken' ? 'Could not switch: no key' : null)), closeSideChat: vi.fn(async () => {}),
    getExtensions: vi.fn(async () => ({ statuses: [], safe: false })),
    onExtensionsChange: vi.fn(() => () => {}), onExtensionReload: vi.fn(() => () => {}),
    disableExtension: vi.fn(async () => {}), callExtension: vi.fn(async () => {}),
    onExtensionEvent: vi.fn(() => () => {}),
    openExtensionsFolder: vi.fn(async () => {}),
    editorRead: vi.fn(async () => ({ content: '', language: 'plaintext' })),
    editorWrite: vi.fn(async () => ({ ok: true })),
    editorWatch: vi.fn(async () => {}),
    onEditorChanged: vi.fn(() => () => {}),
    editorListFiles: vi.fn(async () => ({ files: [] })),
    reviewDiff: vi.fn(async () => []),
    branchInfo: vi.fn(async () => ({ branch: 'main', ahead: 0, behind: 0 })),
  }
  const app = <App api={api} />
  render(bundled ? <ExtensionsProvider api={api} bundled={bundled}>{app}</ExtensionsProvider> : app)
  return { api, push: (s: ThreadState, extra?: Partial<AppState>) => act(() => push(wrap(s, extra ?? more))), menu: (id: string, byKey = false) => act(() => choose(id, byKey)) }
}
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 5)))
// jsdom reports no platform, so mod is Ctrl here; the macOS rule is tested directly.
const key = (k: string, mod = true) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ctrlKey: mod })
const prompt = () => screen.getByLabelText<HTMLDivElement>('Prompt')
// Set text on the contenteditable composer and fire the input event.
const setPrompt = (el: HTMLElement, text: string) => { el.textContent = text; fireEvent.input(el) }

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('layout', () => {
  it('starts with both panes closed and no tabs', async () => {
    setup(ready); await settle()
    expect(screen.queryByLabelText('Sidebar')).toBeNull()
    expect(screen.queryByLabelText('Info')).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('toggles panes from the keyboard and remembers them', async () => {
    setup(ready); await settle()
    key('b'); key('j')
    expect(screen.getByLabelText('Sidebar').textContent).toContain('demo')
    expect(screen.getByLabelText('Sidebar').textContent).toContain('Fix it')
    // Shows 'No info' when no sections are registered.
    expect(screen.getByLabelText('Info').textContent).toContain('No info')
    cleanup(); setup(ready); await settle()
    expect(screen.getByLabelText('Sidebar')).toBeTruthy()
    key('b')
    expect(screen.queryByLabelText('Sidebar')).toBeNull()
  })

  it('shows empty values before anything has loaded', async () => {
    setup(initialState, { workspaces: [], activeId: null }); await settle()
    expect(screen.getByLabelText('Workspace').textContent).toContain('…')
  })
})

describe('workspaces', () => {
  it('starts a thread in a workspace from its heading, and goes to the prompt', async () => {
    const { api } = setup(ready); await settle()
    key('b')
    fireEvent.click(screen.getByRole('button', { name: 'New thread in demo' })); await settle()
    expect(api.newThread).toHaveBeenCalledWith(undefined, '/work/demo')
    expect(document.activeElement).toBe(screen.getByLabelText('Prompt'))
    // Home has one too, though it cannot be removed.
    expect(screen.getByRole('button', { name: 'New thread in home' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove workspace home' })).toBeNull()
  })

  const box = () => screen.getByLabelText('Workspaces', { selector: 'input' })
  const options = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent)

  it('lists home and recents under the prompt, marking the current one', async () => {
    const { api } = setup(ready); await settle()
    expect(screen.getByLabelText('Workspace').textContent).toBe('demo')
    fireEvent.click(screen.getByLabelText('Workspace'))
    expect(options()).toEqual(['home~/.planflow/workspace', 'demo/work/demo', 'Browse…'])
    expect(screen.getByRole('listbox').textContent).toContain('Recent')
    fireEvent.click(screen.getByRole('option', { name: /home/ })); await settle()
    expect(api.openWorkspace).toHaveBeenCalledWith('/root/workspace')
  })

  it('opens with mod+o, filters by path, and opens a typed path', async () => {
    const { api } = setup(ready); await settle()
    key('o')
    fireEvent.change(box(), { target: { value: 'planflow' } })
    expect(options()).toEqual(['home~/.planflow/workspace', 'Browse…'])
    fireEvent.change(box(), { target: { value: '~/x' } })
    expect(options()).toEqual(['Open ~/x', 'Browse…'])
    fireEvent.keyDown(box(), { key: 'Enter' }); await settle()
    expect(api.openWorkspace).toHaveBeenCalledWith('~/x')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows why a path failed, and clears it on the next try', async () => {
    const { api } = setup(ready); await settle()
    key('o')
    fireEvent.change(box(), { target: { value: '/bad' } })
    fireEvent.keyDown(box(), { key: 'Enter' }); await settle()
    expect(screen.getByRole('alert').textContent).toBe('No such folder: /bad')
    key('o'); fireEvent.click(screen.getByRole('option', { name: 'Browse…' })); await settle()
    expect(api.browse).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the keyboard when a turn ends underneath it', async () => {
    const { push } = setup({ ...ready, status: 'running' }); await settle()
    key('o')
    push(ready)
    expect(document.activeElement).toBe(box())
  })

  it('closes with its own key or Esc, and is reachable from the palette', async () => {
    const { api } = setup({ ...ready, status: 'running' }); await settle()
    key('o'); key('o')
    expect(screen.queryByRole('dialog')).toBeNull()
    screen.getByLabelText('Workspace').focus()
    key('o'); fireEvent.keyDown(box(), { key: 'Escape' }); await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(prompt())
    expect(api.stop).not.toHaveBeenCalled()
    key('k'); fireEvent.click(screen.getByRole('option', { name: /Switch workspace/ })); await settle()
    expect(box()).toBeTruthy()
  })
})

describe('sidebar and removal', () => {
  const busy: WorkspaceInfo = { ...demo, threads: [
    { id: 't1', title: 'Fix it', agent: 'pi', running: false, waiting: false, used: 1 },
    { id: 't2', title: 'Building', agent: 'pi', running: true, waiting: false, used: 1 },
    { id: 't3', title: 'Stuck', agent: 'claude', running: true, waiting: true, used: 1 },
  ] }

  it('marks running and waiting threads, and opens one', async () => {
    const { api } = setup(ready, { workspaces: [home, busy] }); await settle()
    key('b')
    expect(screen.getByRole('img', { name: 'Running' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Waiting for approval' })).toBeTruthy()
    expect(screen.getByLabelText('Sidebar').textContent).toContain('No threads yet')
    fireEvent.click(within(screen.getByLabelText('Sidebar')).getByRole('button', { name: (n) => n.includes('Building') && !n.startsWith('Delete') }))
    expect(api.openThread).toHaveBeenCalledWith('t2')
  })

  it('points to a waiting thread even with the sidebar closed', async () => {
    const { api, push } = setup(ready, { workspaces: [home, busy] }); await settle()
    fireEvent.click(screen.getByRole('button', { name: /1 thread needs approval/ }))
    expect(api.openThread).toHaveBeenCalledWith('t3')
    push(ready, { workspaces: [home, { ...busy, threads: busy.threads.map((t) => ({ ...t, waiting: t.id !== 't1' })) }] })
    expect(screen.getByRole('button', { name: /2 threads need approval/ })).toBeTruthy()
  })

  it('asks before deleting, with Cancel focused', async () => {
    const { api } = setup(ready); await settle()
    key('b')
    fireEvent.click(screen.getByLabelText('Delete thread Fix it'))
    const dialog = screen.getByRole('alertdialog')
    expect(document.activeElement?.textContent).toBe('Cancel')
    key('b')
    expect(screen.getByLabelText('Sidebar')).toBeTruthy()
    // How a native dialog reports Escape.
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.removeThread).not.toHaveBeenCalled()
    expect(dialog).toBeTruthy()

    fireEvent.click(screen.getByLabelText('Delete thread Fix it'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(api.removeThread).toHaveBeenCalledWith('t1')
  })

  it('removes a workspace from the sidebar or the palette, saying what is lost', async () => {
    const { api } = setup(ready); await settle()
    key('b')
    expect(screen.queryByLabelText('Remove workspace home')).toBeNull()
    fireEvent.click(screen.getByLabelText('Remove workspace demo'))
    expect(screen.getByRole('alertdialog').textContent).toContain('Its thread will be deleted. Files in /work/demo are not touched.')
    fireEvent.mouseDown(screen.getByRole('alertdialog'))
    key('k'); fireEvent.click(screen.getByRole('option', { name: 'Remove workspace' })); await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(api.removeWorkspace).toHaveBeenCalledWith('/work/demo')
    key('k'); fireEvent.click(screen.getByRole('option', { name: 'Delete thread' })); await settle()
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })
})

describe('composer', () => {
  it('sends on Enter, not on Shift+Enter, and never an empty prompt', async () => {
    const { api } = setup(ready); await settle()
    expect(document.activeElement).toBe(prompt())
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    setPrompt(prompt(), 'do it')
    fireEvent.keyDown(prompt(), { key: 'Enter', shiftKey: true })
    expect(api.prompt).not.toHaveBeenCalled()
    fireEvent.keyDown(prompt(), { key: 'Enter' }); await settle()
    expect(api.prompt).toHaveBeenCalledExactlyOnceWith('do it')
    expect(prompt().textContent).toBe('')
  })

  it('keeps the draft while the agent runs, and Esc stops it', async () => {
    const { api, push } = setup(ready); await settle()
    push({ ...ready, status: 'running' })
    setPrompt(prompt(), 'next')
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    expect(api.prompt).not.toHaveBeenCalled()
    expect(prompt().textContent).toBe('next')
    key('Escape', false)
    fireEvent.click(screen.getByRole('button', { name: /Stop/ }))
    expect(api.stop).toHaveBeenCalledTimes(2)
  })

  it('keeps a separate draft for each thread', async () => {
    const { push } = setup(ready); await settle()
    setPrompt(prompt(), 'for one')
    push(ready, { activeId: 't2' })
    expect(prompt().textContent).toBe('')
    push(ready, { activeId: 't1' })
    expect(prompt().textContent).toBe('for one')
  })

  it('changes mode', async () => {
    const { api } = setup(ready); await settle()
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'plan' } })
    expect(api.setMode).toHaveBeenCalledWith('plan')
  })
})

describe('the terminal tab', () => {
  it('opens with ⌘T, takes over the view, and closes with ⌘W', async () => {
    setup(ready, {}, (app) => app.tabs.add('terminal', { title: 'Terminal', render: () => <div data-testid="terminal" /> }))
    await settle()
    const pill = screen.getByRole('tab', { name: 'Terminal' })
    expect(pill.getAttribute('aria-selected')).toBe('false')
    key('t')
    await settle()
    expect(pill.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('terminal')).toBeTruthy()
    key('w')
    await settle()
    expect(screen.queryByTestId('terminal')).toBeNull()
    expect(pill.getAttribute('aria-selected')).toBe('false')
  })

  it('closes the terminal only while it is open', async () => {
    setup(ready)
    await settle()
    // Without the tab, ⌘W has nothing to close and must leave the view alone.
    expect(screen.queryByRole('tab', { name: 'Terminal' })).toBeNull()
    key('w')
    await settle()
    expect(screen.queryByTestId('terminal')).toBeNull()
    expect(screen.getByLabelText('Prompt')).toBeTruthy()
  })
})

describe('palette', () => {
  it('filters, moves with arrows, runs on Enter and restores focus', async () => {
    const { api } = setup(ready); await settle()
    key('k')
    const input = screen.getByLabelText('Command')
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'mode:' } })
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    await settle()
    expect(api.setMode).toHaveBeenCalledWith('plan')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(prompt())
  })

  it('owns the keyboard while open and closes on Esc, outside click or its own key', async () => {
    const { api } = setup(ready); await settle()
    key('k'); key('b')
    expect(screen.queryByLabelText('Sidebar')).toBeNull()
    fireEvent.change(screen.getByLabelText('Command'), { target: { value: 'zzz' } })
    expect(screen.getByRole('listbox').textContent).toBe('No commands')
    fireEvent.keyDown(screen.getByLabelText('Command'), { key: 'Enter' })
    fireEvent.keyDown(screen.getByLabelText('Command'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    key('k'); fireEvent.mouseDown(document.querySelector('.scrim')!)
    expect(screen.queryByRole('dialog')).toBeNull()
    key('k'); key('k')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.stop).not.toHaveBeenCalled()
  })

  it('runs a command on click', async () => {
    const { api } = setup(ready); await settle()
    key('k')
    const option = screen.getByRole('option', { name: /^New thread(?! with)/ })
    fireEvent.mouseEnter(option); fireEvent.click(option)
    await settle()
    expect(api.newThread).toHaveBeenCalled()
  })

  it.each([
    ['n', 'newThread'],
  ] as const)('mod+%s calls %s', async (k, method) => {
    const { api } = setup(ready); await settle()
    key(k)
    expect(api[method]).toHaveBeenCalled()
  })

  it('focuses the prompt with mod+l', async () => {
    setup(ready); await settle()
    prompt().blur(); key('l')
    expect(document.activeElement).toBe(prompt())
  })
})

describe('thread', () => {
  const state: ThreadState = {
    ...ready, status: 'running',
    items: [
      { kind: 'user', id: '1', text: 'Fix it\nplease' },
      { kind: 'agent', id: '2', text: '**bold**' },
      { kind: 'tool', id: '3', title: 'npm test', status: 'in_progress' },
      { kind: 'notice', id: '4', text: 'A notice' },
    ],
    permissions: [{
      id: '9', title: 'Approve Plan', detail: null, plan: '## The plan',
      options: [{ id: 'yes', name: 'Allow', kind: 'allow_once' }, { id: 'no', name: 'Reject', kind: 'reject_once' }],
    }],
  }

  it('renders every item, the plan, and focuses the safe choice', async () => {
    const { api } = setup(state); await settle()
    expect(document.querySelector('strong')?.textContent).toBe('bold')
    expect(screen.getByText('Waiting')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'The plan' })).toBeTruthy()
    expect(document.activeElement?.textContent).toBe('Reject')
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }))
    expect(api.answer).toHaveBeenCalledWith('9', 'yes')
  })

  it('takes a prompt while the agent starts, and offers to stop it', async () => {
    const { api, push } = setup({ ...ready, status: 'starting' }); await settle()
    setPrompt(prompt(), 'early bird')
    fireEvent.keyDown(prompt(), { key: 'Enter' }); await settle()
    expect(api.prompt).toHaveBeenCalledWith('early bird')
    push({ ...ready, status: 'starting', queued: 'early bird', items: [{ kind: 'user', id: '1', text: 'early bird' }] })
    expect(screen.getByRole('status').textContent).toBe('Starting the agent. Your message goes next.')
    // One at a time: the next is kept in the composer.
    setPrompt(prompt(), 'and another')
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    expect(api.prompt).toHaveBeenCalledTimes(1)
    expect(prompt().textContent).toBe('and another')
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(api.stop).toHaveBeenCalled()
  })

  it('holds nothing while there is no daemon to hold it', async () => {
    const { api } = setup({ ...ready, status: 'starting', queued: undefined }); await settle()
    setPrompt(prompt(), 'too soon')
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    expect(api.prompt).not.toHaveBeenCalled()
    expect(prompt().textContent).toBe('too soon')
  })

  it('puts an unsent prompt back once, and never over a newer draft', async () => {
    const { push } = setup(ready); await settle()
    const failed: ThreadState = { ...ready, status: 'error', error: 'no', unsent: 'early bird' }
    push(failed)
    expect(prompt().textContent).toBe('early bird')
    setPrompt(prompt(), '')
    push({ ...failed })
    expect(prompt().textContent).toBe('')
    setPrompt(prompt(), 'newer')
    push({ ...failed, unsent: 'older' })
    expect(prompt().textContent).toBe('newer')
    // The same words, sent and stopped again, come back again.
    setPrompt(prompt(), '')
    push(ready)
    push(failed)
    expect(prompt().textContent).toBe('early bird')
  })

  it('shows progress, errors and a way back', async () => {
    const { api, push } = setup({ ...ready, status: 'starting' }); await settle()
    expect(screen.getByText('Starting the agent…')).toBeTruthy()
    push({ ...ready, status: 'running' })
    expect(screen.getByRole('status').textContent).toBe('Working…')
    push({ ...ready, status: 'error', error: 'not logged in' })
    expect(screen.getByRole('alert').textContent).toBe('not logged in')
    fireEvent.click(screen.getByRole('button', { name: 'Restart the agent' }))
    expect(api.openThread).toHaveBeenCalledWith('t1')
    push({ ...ready, status: 'error', error: 'gone' }, { activeId: 'unsaved' })
    fireEvent.click(screen.getByRole('button', { name: 'Restart the agent' }))
    expect(api.newThread).toHaveBeenCalled()
  })

  it('stops following the stream once the reader scrolls up', async () => {
    const { push } = setup(ready); await settle()
    const thread = document.querySelector<HTMLDivElement>('.thread')!
    Object.defineProperties(thread, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } })
    push({ ...ready, items: [{ kind: 'agent', id: '1', text: 'a' }] })
    expect(thread.scrollTop).toBe(1000)
    thread.scrollTop = 100; fireEvent.scroll(thread)
    push({ ...ready, items: [{ kind: 'agent', id: '1', text: 'ab' }] })
    expect(thread.scrollTop).toBe(100)
  })
})

describe('pure logic', () => {
  it('names a thread after its first prompt', () => {
    expect(threadTitle(initialApp.thread)).toBe('New thread')
    expect(threadTitle(reduce(ready, { type: 'prompt', id: '1', text: 'Fix it\nplease' }))).toBe('Fix it')
  })

  it('updates a tool in place and defaults an unnamed one', () => {
    let s = reduce(ready, { type: 'tool', id: 'a' })
    s = reduce(s, { type: 'tool', id: 'a', status: 'completed' })
    expect(s.items).toEqual([{ kind: 'tool', id: 'a', title: 'Tool', status: 'completed' }])
  })

  it('matches keys exactly and labels them', () => {
    const k = { key: 'K', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }
    const cmd = { ...k, ctrlKey: false, metaKey: true }
    expect(matches('mod+k', cmd, true)).toBe(true)
    expect(matches('mod+k', k, true)).toBe(false)
    expect(matches('mod+k', k, false)).toBe(true)
    expect(matches('mod+k', cmd, false)).toBe(false)
    expect(matches('mod+k', { ...cmd, shiftKey: true }, true)).toBe(false)
    expect(matches('mod+k', { ...cmd, altKey: true }, true)).toBe(false)
    expect(label('mod+shift+p')).toBe('⌘⇧P')
    expect(label('escape')).toBe('esc')
    const off: Command[] = [{ id: 'x', title: 'X', key: 'mod+k', enabled: () => false, run() {} }]
    expect(find(off, k)).toBeUndefined()
    expect(search(off, '')).toEqual([])
  })
})

describe('agents', () => {
  const thinking: ThreadState = { ...ready, mode: 'medium', modes: [{ id: 'low', name: 'Thinking: low' }, { id: 'medium', name: 'Thinking: medium' }] }
  const used: ThreadState = { ...ready, items: [{ kind: 'user', id: 'u', text: 'hi' }] }

  it('names the agent on the model button, with no model until one is offered', async () => {
    const { push } = setup(ready); await settle()
    const button = screen.getByRole('button', { name: 'Model: pi' })
    expect(button.textContent).toBe('pi')
    push(picking, { agent: 'claude' })
    expect(button.textContent).toBe('ClaudeSwift 2medium')
    expect(button.getAttribute('aria-label')).toBe('Model: Claude, Swift 2, medium')
  })

  it('starts a thread with either agent from the palette', async () => {
    const { api } = setup(used); await settle()
    key('k'); fireEvent.click(screen.getByRole('option', { name: 'New thread with Claude' })); await settle()
    expect(api.newThread).toHaveBeenCalledWith('claude')
    key('k')
    expect(screen.queryByRole('option', { name: 'New thread with pi' })).toBeNull()
  })

  it('calls levels offered as modes thinking, not modes', async () => {
    const { api } = setup(thinking); await settle()
    expect(screen.getByLabelText<HTMLSelectElement>('Thinking').value).toBe('medium')
    key('k')
    expect(screen.queryByRole('option', { name: /^Mode:/ })).toBeNull()
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Thinking: low' })); await settle()
    expect(api.setMode).toHaveBeenCalledWith('low')
  })

  it('names the agent that keeps the session when deleting a thread', async () => {
    setup(ready, { workspaces: [home, { ...demo, threads: [{ id: 't1', title: 'Fix it', agent: 'claude', running: false, waiting: false, used: 1 }] }] }); await settle()
    key('b')
    fireEvent.click(screen.getByRole('button', { name: 'Delete thread Fix it' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('stays with Claude')
  })
})

describe('model picker', () => {
  const dialog = () => screen.getByRole('dialog', { name: 'Choose model' })
  const search = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Search models' })
  const rows = () => within(dialog()).queryAllByRole('option').map((o) => o.querySelector('.name')!.textContent)
  const groups = () => [...dialog().querySelectorAll('li.group')].map((g) => g.textContent)
  const active = () => within(dialog()).getByRole('option', { selected: true }).querySelector('.name')!.textContent
  const press = (k: string, more = {}) => fireEvent.keyDown(document.activeElement!, { key: k, ...more })
  const open = async (state = picking, more?: Partial<AppState>) => {
    const made = setup(state, more); await settle()
    fireEvent.click(screen.getByRole('button', { name: /^Model:/ }))
    return made
  }

  it('opens on the search field, with the model in use active and checked', async () => {
    await open()
    expect(document.activeElement).toBe(search())
    expect(groups()).toEqual(['acme', 'cloud'])
    expect(rows()).toEqual(['Swift 2', 'Deep 2', 'Broken'])
    expect(active()).toBe('Swift 2')
    expect(within(dialog()).getByRole('option', { current: true }).textContent).toContain('Swift 2')
    expect(screen.getByRole('button', { name: /^Model:/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('lists recent models first, and each model once', async () => {
    await open(picking, { recent: ['acme/deep', 'gone/model', 'acme/swift'] })
    expect(groups()).toEqual(['Recent', 'cloud'])
    expect(rows()).toEqual(['Deep 2', 'Swift 2', 'Broken'])
    expect(active()).toBe('Swift 2')
  })

  it('searches name, id and provider in any order, and says when nothing matches', async () => {
    await open(picking, { recent: ['acme/deep'] })
    fireEvent.change(search(), { target: { value: '2 ACME' } })
    expect(groups()).toEqual(['Results'])
    expect(rows()).toEqual(['Swift 2', 'Deep 2'])
    expect(active()).toBe('Swift 2')
    fireEvent.change(search(), { target: { value: 'llama' } })
    expect(rows()).toEqual([])
    expect(dialog().textContent).toContain('No models match')
    press('Enter')
    expect(dialog()).toBeTruthy()
  })

  it('moves with arrows, chooses with Enter, and puts focus back on the prompt', async () => {
    const { api } = await open()
    press('ArrowUp'); press('ArrowDown'); press('ArrowDown'); press('ArrowUp')
    expect(active()).toBe('Deep 2')
    press('Enter'); await settle()
    expect(api.setOption).toHaveBeenCalledExactlyOnceWith('model', 'acme/deep')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(prompt())
  })

  it('chooses on click, follows the pointer, and does not switch to the model already in use', async () => {
    const { api } = await open()
    const [swift, deep] = within(dialog()).getAllByRole('option')
    fireEvent.mouseMove(deep!)
    expect(active()).toBe('Deep 2')
    fireEvent.click(swift!)
    expect(api.setOption).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('changes thinking with left and right while the search is empty, or by click', async () => {
    const { api, push } = await open()
    press('ArrowRight')
    expect(api.setOption).toHaveBeenLastCalledWith('thinking', 'high')
    press('ArrowLeft')
    expect(api.setOption).toHaveBeenLastCalledWith('thinking', 'low')
    fireEvent.click(screen.getByRole('radio', { name: 'high' }))
    expect(api.setOption).toHaveBeenCalledTimes(3)
    fireEvent.change(search(), { target: { value: 'a' } })
    press('ArrowRight')
    expect(api.setOption).toHaveBeenCalledTimes(3)
    fireEvent.change(search(), { target: { value: '' } })
    push({ ...picking, settings: { ...picking.settings, thinking: { ...picking.settings.thinking!, current: 'high' } } })
    press('ArrowRight') // already the highest
    expect(api.setOption).toHaveBeenCalledTimes(3)
  })

  it('clears the search before Esc closes, and keeps the keyboard after a click on nothing', async () => {
    await open()
    fireEvent.change(search(), { target: { value: 'deep' } })
    press('Escape')
    expect(search().value).toBe('')
    fireEvent.change(search(), { target: { value: 'deep' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(search().value).toBe('')
    act(() => dialog().focus())
    expect(document.activeElement).toBe(search())
    act(() => { window.dispatchEvent(new Event('resize')) })
    press('Escape')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps Tab inside, and closes on Esc, outside click or its key', async () => {
    await open()
    press('Tab')
    expect(document.activeElement!.textContent).toBe('medium')
    press('Tab')
    expect(document.activeElement!.textContent).toBe('pi')
    press('Tab', { shiftKey: true })
    press('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(search())
    press('Tab', { shiftKey: true })
    expect(document.activeElement!.textContent).toBe('pi')
    press('Enter') // on a tab, not a model
    press('Escape')
    expect(screen.queryByRole('dialog')).toBeNull()
    key('M'.toLowerCase()) // without shift it is not the shortcut
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'm', ctrlKey: true, shiftKey: true })
    expect(dialog()).toBeTruthy()
    fireEvent.keyDown(document.activeElement!, { key: 'm', ctrlKey: true, shiftKey: true })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Model:/ }))
    fireEvent.mouseDown(document.querySelector('.scrim')!)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('moves within agents and levels with arrows, choosing a level but not an agent', async () => {
    const { api } = await open()
    const tab = screen.getByRole('tab', { name: 'pi' })
    tab.focus()
    press('ArrowRight')
    expect(document.activeElement!.textContent).toBe('Claude')
    press('ArrowRight'); press('ArrowDown')
    expect(api.newThread).not.toHaveBeenCalled()
    screen.getByRole('radio', { name: 'medium' }).focus()
    press('ArrowLeft')
    expect(document.activeElement!.textContent).toBe('low')
    expect(api.setOption).toHaveBeenCalledExactlyOnceWith('thinking', 'low')
  })

  it('changes the agent of an unused thread and stays open while it starts', async () => {
    const { api, push } = await open()
    fireEvent.click(screen.getByRole('tab', { name: 'pi' }))
    expect(api.newThread).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: 'Claude' }))
    expect(api.newThread).toHaveBeenCalledWith('claude')
    push({ ...initialState, folder: '/work/demo', status: 'starting' }, { agent: 'claude' })
    expect(dialog().textContent).toContain('Starting Claude…')
    expect(screen.queryByRole('radiogroup')).toBeNull()
    push(picking, { agent: 'claude' })
    expect(rows()).toHaveLength(3)
  })

  it('offers a new thread for the other agent once the thread is used', async () => {
    const { api } = await open({ ...picking, items: [{ kind: 'user', id: 'u', text: 'hi' }] })
    fireEvent.click(screen.getByRole('button', { name: 'New thread with Claude' }))
    expect(api.newThread).toHaveBeenCalledWith('claude')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('cannot switch during a turn', async () => {
    const { api } = await open({ ...picking, status: 'running' })
    expect(dialog().textContent).toContain('Wait for the turn to finish')
    fireEvent.click(within(dialog()).getAllByRole('option')[1]!)
    press('Enter'); press('ArrowRight')
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'high' }).disabled).toBe(true)
    expect(api.setOption).not.toHaveBeenCalled()
  })

  it.each([
    [{ ...ready }, 'pi offers no choice of model.'],
    [{ ...ready, status: 'error' as const, error: 'gone' }, 'The agent is not running.'],
  ])('says why there is nothing to choose', async (state, why) => {
    await open(state)
    expect(dialog().textContent).toContain(why)
    expect(screen.getByRole('tab', { name: 'Claude' })).toBeTruthy()
  })

  it('reports a failed switch outside the thread, and clears it on the next', async () => {
    const { api } = await open({ ...picking, settings: { ...picking.settings, model: { ...picking.settings.model!, choices: [...picking.settings.model!.choices, { value: 'acme/broken', name: 'Bad', provider: 'acme', detail: null }] } } })
    fireEvent.click(within(dialog()).getByRole('option', { name: /Bad/ })); await settle()
    expect(screen.getByRole('alert').textContent).toBe('Could not switch: no key')
    setPrompt(prompt(), 'go on')
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    expect(screen.queryByRole('alert')).toBeNull()
    key('k'); fireEvent.click(screen.getByRole('option', { name: 'Thinking: low' })); await settle()
    expect(api.setOption).toHaveBeenLastCalledWith('thinking', 'low')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('is reachable from the palette, and shows the choice on its button', async () => {
    setup(picking); await settle()
    expect(screen.getByRole('button', { name: /^Model:/ }).textContent).toContain('Swift 2medium')
    key('k'); fireEvent.click(screen.getByRole('option', { name: /^Choose model…/ })); await settle()
    expect(document.activeElement).toBe(search())
  })

  it('shows a model’s description where there is no provider', async () => {
    await open({ ...picking, settings: { thinking: null, model: { id: 'model', current: 'sonnet', choices: [{ value: 'sonnet', name: 'Sonnet', provider: null, detail: 'Quick' }] } } })
    expect(groups()).toEqual(['Models'])
    expect(dialog().querySelector('small')!.textContent).toBe('Quick')
  })
})

describe('tool rows', () => {
  const items: ThreadState['items'] = [
    { kind: 'tool', id: 'old', title: 'cut off', status: 'pending' },
    { kind: 'user', id: 'u', text: 'go' },
    { kind: 'tool', id: 'e', title: 'edit', status: 'completed', verb: 'Edit', target: 'src/a.ts', added: 2, removed: 1 },
    { kind: 'tool', id: 'p', title: 'edit', status: 'pending', verb: 'Edit', target: 'src/b.ts', added: 9, removed: 9 },
    { kind: 'tool', id: 'f', title: 'write', status: 'failed', verb: 'Write', target: 'no.txt' },
  ]
  const rows = () => [...document.querySelectorAll('.tool')].map((r) => r.textContent)

  it('shows counts only once done, and an unfinished row as alive only in this turn', async () => {
    const { push } = setup({ ...ready, status: 'running', items }); await settle()
    expect(rows()).toEqual(['cut offNot run', 'Editsrc/a.ts+2 −1', 'Editsrc/b.tsRunning', 'Writeno.txtFailed'])
    push({ ...ready, items })
    expect(rows()[2]).toBe('Editsrc/b.tsNot run')
  })
})

describe('sign-in failure', () => {
  const failed = (signIn: { provider: string | null }): ThreadState => ({
    ...ready, items: [{ kind: 'user', id: 'u', text: 'hello' }, { kind: 'notice', id: 'n', text: 'The turn failed: Authentication required', signIn }],
  })
  const card = () => screen.getByRole('group', { name: 'Sign-in failed' })

  it('says who and what to do, with what the agent said still in view', async () => {
    const { api } = setup(failed({ provider: 'anthropic' })); await settle()
    expect(card().textContent).toContain('pi could not sign in to Anthropic')
    expect(card().textContent).toContain('pi auth login anthropic')
    expect(card().textContent).toContain('The turn failed: Authentication required')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(api.prompt).toHaveBeenCalledWith('hello')
    fireEvent.click(screen.getByRole('button', { name: 'Choose model' }))
    expect(screen.getByRole('dialog', { name: 'Choose model' })).toBeTruthy()
  })

  it('gives no command it cannot know, and acts only on the latest failure', async () => {
    const { push } = setup(failed({ provider: null }), { agent: 'claude' }); await settle()
    expect(card().querySelector('h2')!.textContent).toBe('Claude could not sign in')
    expect(card().querySelector('pre')).toBeNull()
    const state = failed({ provider: null })
    push({ ...state, items: [...state.items, { kind: 'user', id: 'later', text: 'next' }] }, { agent: 'claude' })
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})

describe('approval', () => {
  const asking: ThreadState = {
    ...ready, status: 'running', permissions: [{
      id: '1', title: 'Run this command?', detail: 'ls', plan: null,
      options: [{ id: 'always', name: 'Always allow', kind: 'allow_always' }, { id: 'yes', name: 'Allow once', kind: 'allow_once' }, { id: 'no', name: 'Reject', kind: 'reject_once' }],
    }],
  }
  const press = (more = {}) => fireEvent.keyDown(document.activeElement!, { key: 'Enter', ctrlKey: true, ...more })

  it('docks above the composer and says where it will run', async () => {
    setup(asking); await settle()
    const card = screen.getByRole('group', { name: 'Permission request' })
    expect(card.closest('.thread')).toBeNull()
    expect(card.textContent).toContain('in demo')
  })

  it('allows once with mod+enter from inside the card, never "always", never on a held key', async () => {
    const { api } = setup(asking); await settle()
    press({ repeat: true })
    expect(api.answer).not.toHaveBeenCalled()
    press()
    expect(api.answer).toHaveBeenCalledExactlyOnceWith('1', 'yes')
  })

  it('does nothing with mod+enter from the prompt', async () => {
    const { api, push } = setup(ready); await settle()
    setPrompt(prompt(), 'next')
    press()
    expect(api.prompt).not.toHaveBeenCalled()
    push(asking)
    prompt().focus()
    press()
    expect(api.answer).not.toHaveBeenCalled()
    expect(api.prompt).not.toHaveBeenCalled()
  })
})

describe('new and follow-up', () => {
  const used: ThreadState = { ...ready, items: [{ kind: 'user', id: 'u', text: 'hi' }] }
  const box = () => document.querySelector('.composer .box')!

  it('offers the last three threads under a new one, latest first', async () => {
    const threads = [1, 4, 2, 3].map((used) => ({ id: `r${used}`, title: `thread ${used}`, agent: 'pi' as const, running: used === 4, waiting: used === 3, used, ...(used === 2 && { updated: Date.now() - 120_000 }) }))
    const { api } = setup(ready, { workspaces: [home, { ...demo, threads }], activeId: 'new' }); await settle()
    const recent = screen.getByLabelText('Recent threads')
    expect([...recent.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['thread 4demo · running', 'thread 3demo · needs approval', 'thread 2demo · 2m'])
    fireEvent.click(within(recent).getByRole('button', { name: /thread 2/ }))
    expect(api.openThread).toHaveBeenCalledWith('r2')
    key('b')
    expect(screen.getByLabelText('Sidebar').textContent).toContain('2m')
    fireEvent.click(screen.getByRole('button', { name: 'New thread' }))
    expect(api.newThread).toHaveBeenCalled()
  })

  it('keeps a follow-up to one line until the text needs more', async () => {
    const { push } = setup(used); await settle()
    expect(screen.queryByLabelText('Recent threads')).toBeNull()
    expect(box().classList.contains('pill')).toBe(true)
    expect(screen.queryByLabelText('Workspace')).toBeNull()
    // The workspace can still be changed from the keyboard.
    key('o')
    expect(screen.getByRole('dialog', { name: 'Workspaces' })).toBeTruthy()
    key('o')
    const field = prompt()
    setPrompt(field, 'one\ntwo')
    expect(box().classList.contains('pill')).toBe(false)
    expect(screen.getByLabelText('Workspace')).toBeTruthy()
    expect(prompt()).toBe(field)
    setPrompt(field, 'one')
    expect(box().classList.contains('pill')).toBe(false)
    setPrompt(field, '')
    expect(box().classList.contains('pill')).toBe(true)
    push(ready)
    expect(box().classList.contains('pill')).toBe(false)
  })

  it('toggles the info pane from the header', async () => {
    setup(ready); await settle()
    const button = screen.getByRole('button', { name: 'Toggle info pane' })
    fireEvent.click(button)
    expect(screen.getByLabelText('Info')).toBeTruthy()
    expect(button.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('permission detail', () => {
  const asking = (detail: string): ThreadState => ({ ...ready, status: 'running', permissions: [{ id: '1', title: 'Run this command?', detail, plan: null, options: [{ id: 'no', name: 'Reject', kind: 'reject_once' }] }] })

  it('says how much there is when a command is too long to see whole', async () => {
    const { push } = setup(asking('echo one')); await settle()
    expect(screen.getByLabelText('What will happen').textContent).toBe('echo one')
    expect(screen.queryByText(/Scroll to read/)).toBeNull()
    push(asking(Array.from({ length: 14 }, (_, i) => `echo ${i}`).join('\n')))
    expect(screen.getByText('14 lines. Scroll to read all of them.')).toBeTruthy()
  })
})

describe('a card that appears while you are busy', () => {
  const ask = (options = [{ id: 'yes', name: 'Allow once', kind: 'allow_once' }, { id: 'no', name: 'Reject', kind: 'reject_once' }]): ThreadState =>
    ({ ...ready, status: 'running', permissions: [{ id: '1', title: 'Run this command?', detail: 'ls', plan: null, options }] })

  it('leaves the keyboard with someone who is writing', async () => {
    const { push } = setup({ ...ready, status: 'running' }); await settle()
    prompt().focus()
    setPrompt(prompt(), 'half a thought')
    push(ask())
    expect(document.activeElement).toBe(prompt())
  })

  it('leaves the keyboard in an open popover', async () => {
    const { push } = setup(picking); await settle()
    key('k')
    push(ask())
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Command' }))
  })

  it('gives mod+enter to nothing when more than one choice would approve', async () => {
    const two = [{ id: 'always', name: 'Always allow', kind: 'allow_once' }, { id: 'once', name: 'Allow once', kind: 'allow_once' }, { id: 'no', name: 'Deny', kind: 'reject_once' }]
    const { api } = setup(ask(two)); await settle()
    fireEvent.keyDown(document.activeElement!, { key: 'Enter', ctrlKey: true })
    expect(api.answer).not.toHaveBeenCalled()
    expect(screen.getByRole('group', { name: 'Permission request' }).querySelector('kbd')).toBeNull()
  })

  it('says when a plan or command is cut off', async () => {
    const tall = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(500)
    setup({ ...ask(), permissions: [{ id: '2', title: 'Approve this plan?', detail: null, plan: 'long', options: [] }] }); await settle()
    expect(screen.getByText('Scroll to read all of it.')).toBeTruthy()
    tall.mockRestore()
  })
})

describe('what a screen reader hears', () => {
  const news = () => document.querySelector('[aria-live]')!.textContent

  it('announces approval, the end of a turn and failures, not replies or thread switches', async () => {
    const { push } = setup(ready); await settle()
    expect(news()).toBe('')
    push({ ...ready, status: 'running' })
    push({ ...ready, status: 'running', items: [{ kind: 'agent', id: '1', text: 'secret reply' }] })
    expect(news()).toBe('')
    push({ ...ready, status: 'running', permissions: [{ id: '9', title: 'Run this command?', detail: 'ls', plan: null, options: [] }] })
    expect(news()).toBe('Approval needed: Run this command? ls')
    push({ ...ready, status: 'running' })
    expect(news()).toBe('')
    const twin = (id: string): ThreadState => ({ ...ready, status: 'running', permissions: [{ id, title: 'Run this command?', detail: 'ls', plan: null, options: [] }] })
    push(twin('10'))
    const first = news()
    push(twin('11'))
    expect(news()).not.toBe(first)
    push({ ...ready, status: 'running' })
    push(ready)
    expect(news()).toBe('pi finished.')
    push({ ...ready, status: 'running' })
    push({ ...ready, items: [{ kind: 'notice', id: '2', text: 'Stopped.' }] })
    expect(news()).toBe('The turn ended early. See the last message.')
    push({ ...ready, status: 'error', error: 'x' })
    expect(news()).toBe('The agent stopped with an error.')
    push({ ...ready, status: 'running' }, { activeId: 'other' })
    expect(news()).toBe('')
  })
})

describe('menus', () => {
  it('runs the same commands as the keyboard', async () => {
    const { api, menu } = setup(ready); await settle()
    menu('sidebar')
    expect(screen.getByLabelText('Sidebar')).toBeTruthy()
    menu('thread.new')
    expect(api.newThread).toHaveBeenCalled()
    menu('stop')
    expect(api.stop).not.toHaveBeenCalled()
  })

  it('does nothing behind a dialog', async () => {
    const { api, menu } = setup(ready); await settle()
    menu('thread.delete')
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    menu('thread.new')
    menu('thread.delete:t1')
    expect(api.newThread).not.toHaveBeenCalled()
  })

  it('opens or deletes the row that was right-clicked, asking first', async () => {
    const { api, menu } = setup(ready); await settle()
    menu('sidebar')
    fireEvent.contextMenu(within(screen.getByLabelText('Sidebar')).getByRole('button', { name: (n) => n.startsWith('Fix it') }))
    expect(api.threadMenu).toHaveBeenCalledWith('t1')
    menu('thread.open:t1')
    expect(api.openThread).toHaveBeenCalledWith('t1')
    menu('thread.delete:gone')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    menu('thread.delete:t1')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(api.removeThread).toHaveBeenCalledWith('t1')
  })

  it('runs a shortcut once, whichever of the page and the menu hears it first', async () => {
    const { menu } = setup(ready); await settle()
    const open = () => screen.queryByLabelText('Sidebar') !== null
    key('b'); menu('sidebar', true)
    expect(open()).toBe(true)
    await act(() => new Promise<void>((r) => setTimeout(r, 300)))
    menu('sidebar', true); key('b')
    expect(open()).toBe(false)
    // The pointer is not a shortcut, and a repeat of the same source is meant.
    menu('sidebar'); key('b')
    expect(open()).toBe(false)
  })

  it('offers to undo a delete for a while, and keeps it in the menu after', async () => {
    const gone = { id: 'x', title: 'Old notes' }
    const { api, push, menu } = setup(ready, { deleted: gone }); await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    push(ready, { deleted: gone, activeId: 'another' })
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    menu('thread.restore')
    expect(api.restoreThread).toHaveBeenCalledTimes(2)
  })

  it('takes the offer away on a send and after ten seconds', async () => {
    vi.useFakeTimers()
    const { push } = setup(ready, { deleted: { id: 'a', title: 'A' } })
    await act(() => vi.advanceTimersByTimeAsync(5))
    setPrompt(prompt(), 'go')
    fireEvent.keyDown(prompt(), { key: 'Enter' })
    await act(async () => { /* flush promise microtasks */ })
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    push(ready, { deleted: { id: 'b', title: 'B' } })
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    vi.useRealTimers()
  })
})

describe('dialog and panes', () => {
  it('closes on Escape or a click outside, not on a click inside', async () => {
    const { menu } = setup(ready); await settle()
    menu('thread.delete')
    fireEvent.mouseDown(screen.getByRole('heading', { name: 'Delete thread?' }))
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    menu('thread.delete')
    fireEvent.mouseDown(screen.getByRole('alertdialog'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('keeps the keyboard on the sidebar button as it moves', async () => {
    setup(ready); await settle()
    const button = () => screen.getByRole('button', { name: 'Toggle sidebar' })
    button().focus()
    fireEvent.click(button())
    expect(screen.getByLabelText('Sidebar')).toBeTruthy()
    expect(document.activeElement).toBe(button())
  })

  it('resizes a pane from the keyboard, within limits, and remembers it', async () => {
    const { menu } = setup(ready); await settle()
    menu('sidebar'); menu('info')
    const [left, right] = screen.getAllByRole('separator')
    const width = (s: HTMLElement) => s.getAttribute('aria-valuenow')
    fireEvent.keyDown(left!, { key: 'ArrowRight' })
    expect(width(left!)).toBe('232')
    fireEvent.keyDown(left!, { key: 'End' })
    expect(width(left!)).toBe('320')
    fireEvent.keyDown(right!, { key: 'ArrowLeft' })
    expect(width(right!)).toBe('248')
    fireEvent.keyDown(right!, { key: 'Home' })
    expect(width(right!)).toBe('200')
    fireEvent.keyDown(right!, { key: 'a' })
    expect(localStorage.getItem('sidebar.width')).toBe('320')
    fireEvent.doubleClick(left!)
    expect(width(left!)).toBe('216')
  })

  it('resizes a pane by dragging', async () => {
    const { menu } = setup(ready); await settle()
    menu('sidebar')
    const handle = screen.getByRole('separator')
    handle.setPointerCapture = vi.fn()
    Object.defineProperty(handle.previousElementSibling!, 'offsetWidth', { value: 216 })
    const at = (type: string, x: number) => fireEvent(handle, new MouseEvent(type, { clientX: x, bubbles: true }))
    at('pointerdown', 100); at('pointermove', 150)
    expect(handle.getAttribute('aria-valuenow')).toBe('266')
    at('lostpointercapture', 150); at('pointermove', 400)
    expect(handle.getAttribute('aria-valuenow')).toBe('266')
  })
})

it('links the command field to the highlighted entry', async () => {
  setup(ready); await settle()
  key('k')
  const field = screen.getByRole('combobox', { name: 'Command' })
  const selected = () => document.getElementById(field.getAttribute('aria-activedescendant')!)!
  expect(selected().getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(selected().textContent).toContain('Choose model')
  fireEvent.change(field, { target: { value: 'zzz' } })
  expect(field.hasAttribute('aria-activedescendant')).toBe(false)
})


describe('side chat', () => {
  const conversation: ThreadState = {
    ...ready,
    items: [
      { kind: 'user', id: 'u', text: 'Fix it please' },
      { kind: 'agent', id: 'a', text: 'Done' },
      { kind: 'tool', id: 't', title: 'Read', status: 'completed', verb: 'Read', target: 'a.ts' },
      { kind: 'notice', id: 'n', text: 'Note' },
    ],
  }
  const sideState = (extra: Partial<SideChatState> = {}): SideChatState => ({
    id: 's1', parentId: 't1', title: 'Side chat: Fix it', agent: 'pi',
    context: [{ kind: 'user', text: 'Fix it' }, { kind: 'agent', text: 'Done' }],
    thread: { ...ready, items: [{ kind: 'user', id: 'su', text: 'Why?' }, { kind: 'agent', id: 'sa', text: 'Because' }] },
    ...extra,
  })

  const mockRect = (rect: DOMRect) => {
    const before = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect')
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
    return () => {
      if (before) Object.defineProperty(Range.prototype, 'getBoundingClientRect', before)
      else delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
    }
  }

  it('shows a Cursor-style action beside a native text selection and moves it to a side chat', async () => {
    const rect = { left: 100, top: 200, right: 200, bottom: 220, width: 100, height: 20, x: 100, y: 200, toJSON: () => ({}) } as DOMRect
    const restore = mockRect(rect)
    const { api } = setup(conversation); await settle()
    const user = document.querySelector('.user[data-item-id="u"]')!
    const range = document.createRange()
    range.selectNodeContents(user)
    const selection = window.getSelection()!
    selection.removeAllRanges(); selection.addRange(range)
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    const action = screen.getByRole('button', { name: 'Move to side chat' })
    expect(action.style.left).toBe('150px')
    expect(action.style.top).toBe('192px')
    fireEvent.click(action)
    expect(api.sideChat).toHaveBeenCalledExactlyOnceWith([{ kind: 'user', text: 'Fix it please' }])
    expect(screen.queryByRole('button', { name: 'Move to side chat' })).toBeNull()
    expect(window.getSelection()!.isCollapsed).toBe(true)
    restore()
  })

  it('hides the action when the selection collapses or changes thread, and offers the palette command', async () => {
    const restore = mockRect({ left: 10, top: 120, right: 80, bottom: 140, width: 70, height: 20, x: 10, y: 120, toJSON: () => ({}) } as DOMRect)
    const { api, push } = setup(conversation); await settle()
    const agent = document.querySelector('.agent[data-item-id="a"]')!
    const range = document.createRange()
    range.selectNodeContents(agent)
    const selection = window.getSelection()!
    selection.removeAllRanges(); selection.addRange(range)
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    expect(screen.getByRole('button', { name: 'Move to side chat' })).toBeTruthy()
    key('k')
    const option = screen.getByRole('option', { name: /Move selection to side chat/ })
    fireEvent.click(option); await settle()
    expect(api.sideChat).toHaveBeenCalledWith([{ kind: 'agent', text: 'Done' }])

    // Selecting in the side panel or collapsing the selection does not show the action.
    push(conversation, { sideChat: sideState() })
    selection.removeAllRanges()
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    expect(screen.queryByRole('button', { name: 'Move to side chat' })).toBeNull()
    push(conversation, { activeId: 't2' })
    restore()
  })

  it('shows the side chat in the existing right pane with its context and own composer', async () => {
    const side = sideState()
    const { api } = setup(conversation, { workspaces: [home, demo], activeId: 't1', sideChat: side }); await settle()
    const panel = screen.getByLabelText('Side chat')
    expect(panel.closest('.pane')).toBeTruthy()
    expect(within(panel).getByRole('heading', { name: 'Side chat: Fix it' })).toBeTruthy()
    expect(within(panel).getByRole('note').textContent).toBe('Moved from “Fix it”')
    expect(panel.textContent).toContain('You')
    expect(panel.textContent).toContain('Fix it')
    expect(panel.textContent).toContain('Assistant')
    expect(panel.textContent).toContain('Side chat')
    // The main conversation is still there beside it.
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Fix it please')
    expect(document.querySelector('.thread[data-main]')).toBeTruthy()
    // Its own composer talks to the side session, with a separate draft.
    const sidePrompt = within(panel).getByLabelText<HTMLDivElement>('Prompt')
    setPrompt(sidePrompt, 'why that?')
    fireEvent.keyDown(sidePrompt, { key: 'Enter' }); await settle()
    expect(api.sidePrompt).toHaveBeenCalledExactlyOnceWith('why that?')
    expect(sidePrompt.textContent).toBe('')
    expect(within(panel).getByRole('button', { name: /^Model:/ })).toBeTruthy()
    expect(within(panel).queryByLabelText('Workspace')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close side chat' }))
    expect(api.closeSideChat).toHaveBeenCalled()
  })

  it('closes the side chat from its header button and the palette shortcut', async () => {
    const { api, push } = setup(conversation, { workspaces: [home, demo], activeId: 't1', sideChat: sideState() }); await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Hide side chat' }))
    expect(api.closeSideChat).toHaveBeenCalledTimes(1)
    push(conversation, { sideChat: sideState() })
    key('j')
    expect(api.closeSideChat).toHaveBeenCalledTimes(2)
  })

  it('offers the side chat’s own model picker without agent tabs, and reports a failed switch', async () => {
    const side = sideState({
      thread: { ...ready, settings: picking.settings, items: [{ kind: 'user', id: 'su', text: 'hi' }] },
    })
    const { api } = setup(conversation, { sideChat: side }); await settle()
    const panel = screen.getByLabelText('Side chat')
    fireEvent.click(within(panel).getByRole('button', { name: /^Model:/ }))
    const dialog = screen.getByRole('dialog', { name: 'Choose model' })
    expect(within(dialog).queryByRole('tab', { name: 'pi' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('option', { name: /Broken/ })); await settle()
    expect(api.sideSetOption).toHaveBeenCalledWith('model', 'cloud/broken')
    expect(within(panel).getByRole('alert').textContent).toBe('Could not switch: no key')
  })

  it('docks the side chat’s permission card and approves its own card with mod+enter', async () => {
    const permission = {
      id: 'sp', title: 'Run this command?', detail: 'ls', plan: null,
      options: [{ id: 'yes', name: 'Allow once', kind: 'allow_once' }, { id: 'no', name: 'Reject', kind: 'reject_once' }],
    }
    const side = sideState({ thread: { ...ready, status: 'running', permissions: [permission] } })
    const { api } = setup(conversation, { sideChat: side }); await settle()
    const card = within(screen.getByLabelText('Side chat')).getByRole('group', { name: 'Permission request' })
    expect(card.textContent).toContain('in demo')
    expect(document.activeElement?.textContent).toContain('Reject')
    fireEvent.keyDown(document.activeElement!, { key: 'Enter', ctrlKey: true })
    expect(api.sideAnswer).toHaveBeenCalledExactlyOnceWith('sp', 'yes')
    expect(api.answer).not.toHaveBeenCalled()
    fireEvent.click(within(card).getByRole('button', { name: /Allow once/ }))
    expect(api.sideAnswer).toHaveBeenCalledTimes(2)
  })

  it('shows a side error with a way back, and returns an unsent side prompt once', async () => {
    const side = sideState({ thread: { ...ready, status: 'error', error: 'gone', unsent: 'try again' } })
    const { api, push } = setup(conversation, { sideChat: side }); await settle()
    const panel = screen.getByLabelText('Side chat')
    expect(within(panel).getByRole('alert').textContent).toBe('gone')
    fireEvent.click(within(panel).getByRole('button', { name: 'Restart the agent' }))
    expect(api.openThread).toHaveBeenCalledWith('s1')
    expect(within(panel).getByLabelText<HTMLDivElement>('Prompt').textContent).toBe('try again')
    push(conversation, { sideChat: side })
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(within(panel).getByLabelText<HTMLDivElement>('Prompt').textContent).toBe('try again')
  })

  it('names a side chat after its first moved excerpt, with labels and agent context', () => {
    const moved = [{ kind: 'user' as const, text: 'Fix it\nplease' }, { kind: 'agent' as const, text: 'Done' }]
    expect(sideChatTitle(moved, 'Parent')).toBe('Side chat: Fix it')
    expect(sideChatTitle(moved.slice(1), 'Parent')).toBe('Side chat: Done')
    expect(sideChatTitle([], 'Parent')).toBe('Side chat: Parent')
    expect(contextRole('user')).toBe('You')
    expect(contextRole('agent')).toBe('Assistant')
    expect(contextRole('tool')).toBe('Tool')
    expect(contextRole('notice')).toBe('Notice')
    expect(sideChatContext(moved)).toContain('User: Fix it\nplease')
    expect(sideChatContext([{ kind: 'tool', text: 'Read a.ts' }])).toContain('Tool: Read a.ts')
    expect(sideChatContext([{ kind: 'notice', text: 'Stopped.' }])).toContain('Notice: Stopped.')
  })
})
