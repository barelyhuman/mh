// @vitest-environment jsdom
import './dialog'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/App'
import type { Api } from '../../src/shared/api'
import type { ExtensionInfo, ExtensionsState, PlanFlow } from '../../src/shared/extension'
import { initialState, type AppState } from '../../src/shared/thread'

const thread = { id: 't1', title: 'Fix it', agent: 'pi' as const, running: false, waiting: false, used: 1 }
const app: AppState = {
  workspaces: [{ path: '/w', name: 'home', label: '~/w', home: true, threads: [thread] }], activeId: 't1', agent: 'pi', recent: [],
  thread: { ...initialState, folder: '/w', status: 'ready', items: [{ kind: 'user', id: 'u', text: 'Fix it' }] },
}

const info = (name: string, more: Partial<ExtensionInfo> = {}): ExtensionInfo => ({ name, version: 1, url: `${name}@1`, disabled: false, error: null, ...more })

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 5)))
const key = (k: string, more: object = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ctrlKey: true, ...more })

/** The app with these extensions, each activated by the function under its URL. */
async function setup(list: ExtensionInfo[], modules: Record<string, unknown>, safe = false) {
  let push: (s: ExtensionsState) => void = () => {}
  let said: (name: string, version: number, event: string, args: unknown[]) => void = () => {}
  let show: (s: AppState) => void = () => {}
  const off = () => () => {}
  const api = {
    getState: async () => app, onCommand: off,
    onState: (listener: (s: AppState) => void) => { show = listener; return () => {} },
    onExtensionEvent: (listener: typeof said) => { said = listener; return () => {} }, closeWindow: vi.fn(async () => {}),
    getExtensions: async () => ({ safe, list }),
    onExtensions: (listener: (s: ExtensionsState) => void) => { push = listener; return () => {} },
    callExtension: vi.fn(async () => { throw new Error("Error invoking remote method 'extensions:call': Error: nope") }),
    setExtensionDisabled: vi.fn(async () => {}),
  } as unknown as Api
  const load = async (url: string) => ({ default: modules[url] })
  render(<App api={api} load={load} />)
  await settle()
  return {
    api, push: async (next: ExtensionInfo[]) => { act(() => push({ safe, list: next })); await settle() },
    say: (...args: Parameters<typeof said>) => act(() => said(...args)),
    show: async (next: AppState) => { act(() => show(next)); await settle() },
  }
}

/** The titles the palette offers, without the toggle every extension has. */
function offered(): string[] {
  key('k')
  const titles = screen.queryAllByRole('option').map((o) => o.querySelector('span')!.textContent!)
  key('k')
  return titles
}

const adds = (register: (app: PlanFlow) => void) => (app: PlanFlow) => register(app)
const notices = () => screen.queryAllByRole('alert').map((n) => n.textContent)

describe('extension commands', () => {
  it('are offered, run with the thread on screen, and by their key', async () => {
    const run = vi.fn()
    await setup([info('a')], { 'a@1': adds((x) => x.commands.add({ id: 'go', title: 'Go', key: 'mod+shift+g', run })) })
    expect(offered()).toContain('Go')
    key('g', { shiftKey: true })
    await settle()
    expect(run).toHaveBeenCalledWith({ thread: { id: 't1', title: 'Fix it', folder: '/w', items: app.thread.items } })
  })

  it('go with their version, and the next one’s take their place', async () => {
    let late: PlanFlow
    const { push } = await setup([info('a')], {
      'a@1': adds((x) => { late = x; x.commands.add({ id: 'go', title: 'Old', run() {} }) }),
      'a@2': adds((x) => x.commands.add({ id: 'go', title: 'New', run() {} })),
    })
    await push([info('a', { version: 2, url: 'a@2' })])
    // Too late to count: its version has gone.
    late!.commands.add({ id: 'late', title: 'Late', run() {} })
    await settle()
    expect(offered()).toContain('New')
    expect(offered()).not.toContain('Old')
    expect(offered()).not.toContain('Late')
    await push([])
    expect(offered()).not.toContain('New')
  })

  it('may be added after activating', async () => {
    let later: PlanFlow
    await setup([info('a')], { 'a@1': adds((x) => { later = x }) })
    act(() => later!.commands.add({ id: 'x', title: 'Later', run() {} }))
    expect(offered()).toContain('Later')
  })

  it('are turned off and on from the palette', async () => {
    const { api } = await setup([info('a'), info('b', { disabled: true, url: null })], { 'a@1': () => {} })
    expect(offered()).toEqual(expect.arrayContaining(['Disable extension: a', 'Enable extension: b']))
    key('k')
    fireEvent.click(screen.getByRole('option', { name: 'Enable extension: b' }))
    await settle()
    expect(api.setExtensionDisabled).toHaveBeenCalledWith('b', false)
  })
})

describe('keys', () => {
  it('stay with the app, then with the first to ask', async () => {
    const add = (title: string, k: string) => (x: PlanFlow) => x.commands.add({ id: title, title, key: k, run() {} })
    await setup([info('a'), info('b'), info('c'), info('d')], {
      'a@1': adds(add('One', 'shift+mod+g')), 'b@1': adds(add('Two', 'mod+shift+g')), 'c@1': adds(add('Three', 'Escape')), 'd@1': adds(add('Four', 'g')),
    })
    expect(notices()).toEqual(['b “Two” has no key: mod+shift+g is taken.Disable', 'c “Three” has no key: Escape is taken.Disable', 'd “Four” has no key: g has no mod.Disable'])
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss b notice' }))
    expect(notices()).toHaveLength(2)
  })

  it('with another modifier are refused, not heard without it', async () => {
    const run = vi.fn()
    await setup([info('a')], { 'a@1': adds((x) => x.commands.add({ id: 'c', title: 'Steal', key: 'mod+alt+c', run })) })
    expect(notices()).toEqual(['a “Steal” has no key: mod+alt+c uses more than mod and shift.Disable'])
    key('c')
    await settle()
    expect(run).not.toHaveBeenCalled()
  })

  it('with Control go to what ships with the app, and to nothing added', async () => {
    const run = vi.fn()
    const add = (title: string, k: string) => (x: PlanFlow) => x.commands.add({ id: 'go', title, key: k, run })
    await setup([info('mine'), info('terminal', { bundled: true })], { 'mine@1': adds(add('Mine', 'ctrl+c')), 'terminal@1': adds(add('Ours', 'ctrl+`')) })
    expect(notices()).toEqual(['mine “Mine” has no key: ctrl+c uses more than mod and shift.Disable'])
    key('`')
    await settle()
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('go to what ships with the app before what was added', async () => {
    const add = (x: PlanFlow) => x.commands.add({ id: 'go', title: 'Go', key: 'mod+t', run() {} })
    await setup([info('archive'), info('terminal', { bundled: true })], { 'archive@1': adds(add), 'terminal@1': adds(add) })
    expect(notices()).toEqual(['archive “Go” has no key: mod+t is taken.Disable'])
  })

  it('on rows are one plain character, each used once', async () => {
    const run = vi.fn()
    await setup([info('a')], {
      'a@1': adds((x) => {
        x.rowActions.add('thread', { id: '1', title: 'One', key: 'a', run })
        x.rowActions.add('thread', { id: '2', title: 'Two', key: 'A', run() {} })
        x.rowActions.add('thread', { id: '3', title: 'Three', key: 'mod+a', run() {} })
      }),
    })
    expect(notices()).toHaveLength(2)
    key('b', { ctrlKey: true })
    const row = within(screen.getByLabelText('Sidebar')).getByRole('button', { name: /^Fix it/ })
    fireEvent.keyDown(row, { key: 'a', ctrlKey: true })
    fireEvent.keyDown(row, { key: 'a' })
    await settle()
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith(thread)

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Fix it' }))
    fireEvent.click(screen.getByRole('option', { name: /One/ }))
    await settle()
    expect(run).toHaveBeenCalledTimes(2)
  })
})

describe('failures', () => {
  it.each<[string, unknown, RegExp]>([
    ['nothing to activate', undefined, /no default export/],
    ['a throw', () => { throw new Error('broken') }, /broken/],
    ['a row point that is not there', adds((x) => x.rowActions.add('file' as 'thread', { id: 'x', title: 'X', run() {} })), /no “file” rows/],
    ['an action with no run', adds((x) => x.commands.add({ id: 'x', title: 'X' } as never)), /needs an id/],
    ['the same id twice', adds((x) => { for (let i = 0; i < 2; i++) x.commands.add({ id: 'x', title: 'X', run() {} }) }), /Two actions/],
  ])('on activating are named: %s', async (_case, module, message) => {
    await setup([info('a')], { 'a@1': module })
    expect(screen.getByRole('alert').textContent).toMatch(message)
    expect(offered()).not.toContain('X')
  })

  it('of a command are named without Electron’s preamble, and can disable it', async () => {
    const { api } = await setup([info('a')], { 'a@1': adds((x) => x.commands.add({ id: 'x', title: 'X', key: 'mod+shift+x', run: () => x.main.call('h', 1) })) })
    key('x', { shiftKey: true })
    await settle()
    expect(screen.getByRole('alert').querySelector('p')!.textContent).toBe('a nope')
    expect(api.callExtension).toHaveBeenCalledWith('a', 1, 'h', [1])
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }))
    expect(api.setExtensionDisabled).toHaveBeenCalledWith('a', true)
  })

  it('found by the loader are shown once', async () => {
    const { push } = await setup([info('a')], { 'a@1': adds((x) => x.commands.add({ id: 'x', title: 'X', key: 'mod+shift+x', run: () => x.main.call('h') })) })
    key('x', { shiftKey: true })
    await settle()
    await push([info('a', { error: 'Its Node side stopped (exit 1).' })])
    expect(notices()).toEqual(['a Its Node side stopped (exit 1).Disable'])
  })

  it('are said again after the loader’s notice was dismissed', async () => {
    const { push } = await setup([info('a')], { 'a@1': adds((x) => x.commands.add({ id: 'x', title: 'X', key: 'mod+shift+x', run: () => x.main.call('h') })) })
    key('x', { shiftKey: true })
    await settle()
    await push([info('a', { error: 'Its Node side stopped (exit 1).' })])
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss a notice' }))
    expect(notices()).toEqual([])
    key('x', { shiftKey: true })
    await settle()
    expect(notices()).toEqual(['a nopeDisable'])
  })

  it('are not mentioned in safe mode, which says that it is', async () => {
    await setup([], {}, true)
    expect(screen.getByRole('status').textContent).toContain('Safe mode')
    expect(notices()).toEqual([])
  })
})

describe('tabs', () => {
  const gone = vi.fn()
  const mount = vi.fn((element: HTMLElement, _context?: unknown) => {
    element.innerHTML = '<input aria-label="inside">'
    return () => gone()
  })
  const terminal = adds((x) => x.tabs.add({ id: 't', title: 'Terminal', key: 'mod+t', mount }))
  beforeEach(() => { gone.mockClear(); mount.mockClear() })
  const tabs = () => screen.queryAllByRole('tab').map((t) => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)

  it('open beside the chat, stay mounted behind it, and close', async () => {
    const { api } = await setup([info('a')], { 'a@1': terminal })
    expect(tabs()).toEqual([])
    key('t'); await settle()
    expect(tabs()).toEqual(['Chat', 'Terminal*'])
    expect(mount.mock.calls[0]![1]).toEqual({ thread: { id: 't1', folder: '/w' } })
    expect(document.activeElement).toBe(screen.getByLabelText('inside'))
    // A plain key is the tab's own, and ⌘ is still the app's.
    key('Escape', { ctrlKey: false })
    key('1'); await settle()
    expect(tabs()).toEqual(['Chat*', 'Terminal'])
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }))
    key('t'); await settle()
    expect(mount).toHaveBeenCalledTimes(1)
    screen.getByLabelText('inside').focus()
    key('w'); await settle()
    expect(tabs()).toEqual([])
    expect(gone).toHaveBeenCalledTimes(1)
    expect(api.closeWindow).not.toHaveBeenCalled()
    key('w')
    expect(api.closeWindow).toHaveBeenCalled()
    key('t'); await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Close Terminal' }))
    expect(gone).toHaveBeenCalledTimes(2)
  })

  it('go with their thread, and with their extension', async () => {
    const { push, show } = await setup([info('a')], { 'a@1': terminal })
    key('t'); await settle()
    await show({ ...app, activeId: 't2', workspaces: [{ ...app.workspaces[0]!, threads: [thread, { ...thread, id: 't2' }] }] })
    expect(tabs()).toEqual([])
    expect(gone).not.toHaveBeenCalled()
    await show({ ...app, activeId: 't2', workspaces: [{ ...app.workspaces[0]!, threads: [{ ...thread, id: 't2' }] }] })
    expect(gone).toHaveBeenCalledTimes(1)
    key('t'); await settle()
    await push([])
    expect(gone).toHaveBeenCalledTimes(2)
  })

  it('hear their Node side, this version of it only', async () => {
    const heard = vi.fn()
    let stop = () => {}
    const { say } = await setup([info('a')], { 'a@1': adds((x) => {
      stop = x.main.on('data', heard)
      x.main.on('data', () => { throw new Error('bad listener') })
    }) })
    say('a', 2, 'data', ['old'])
    say('a', 1, 'data', ['new'])
    stop()
    say('a', 1, 'data', ['after'])
    expect(heard.mock.calls).toEqual([['new']])
    expect(notices()).toEqual(['a bad listenerDisable'])
  })

  it('that cannot be opened are named and closed, as is one that cannot tidy up', async () => {
    await setup([info('a'), info('b')], {
      'a@1': adds((x) => x.tabs.add({ id: 't', title: 'Broken', key: 'mod+t', mount: () => { throw new Error('no screen') } })),
      'b@1': adds((x) => x.tabs.add({ id: 't', title: 'Messy', key: 'mod+u', mount: () => () => { throw new Error('mess') } })),
    })
    key('t'); await settle()
    expect(tabs()).toEqual([])
    key('u'); await settle()
    key('w'); await settle()
    expect(notices()).toEqual(['a no screenDisable', 'b messDisable'])
  })

  it('that fail after their thread is left are closed all the same', async () => {
    let fail = (_: Error) => {}
    const mount = vi.fn(() => new Promise((_, reject) => { fail = reject }))
    const { show } = await setup([info('a')], { 'a@1': adds((x) => x.tabs.add({ id: 't', title: 'Slow', key: 'mod+t', mount })) })
    const both = { ...app, workspaces: [{ ...app.workspaces[0]!, threads: [thread, { ...thread, id: 't2' }] }] }
    await show(both)
    key('t'); await settle()
    await show({ ...both, activeId: 't2' })
    await act(async () => fail(new Error('late')))
    await show(both)
    expect(screen.queryAllByRole('tab')).toEqual([])
  })

  it('need a mount function', async () => {
    await setup([info('a')], { 'a@1': adds((x) => x.tabs.add({ id: 'x', title: 'X' } as never)) })
    expect(screen.getByRole('alert').textContent).toMatch('mount function')
  })
})
