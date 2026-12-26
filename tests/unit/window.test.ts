import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { enabled, menuTemplate } from '../../src/main/menu'
import { background, permitted, safeMode, saveBounds, savedBounds, textMenu } from '../../src/main/window'
import { initialState, type AppState } from '../../src/shared/thread'

type Item = { id?: string; label?: string; role?: string; submenu?: Item[]; click?: (item: unknown, window: unknown, event: unknown) => void }

describe('menu bar', () => {
  const build = (development = false) => {
    const sent: [string, boolean][] = []
    const menus = menuTemplate((c, byKey) => sent.push([c, byKey]), development) as Item[]
    const items = menus.flatMap((m) => m.submenu ?? [])
    return { sent, items, menus, item: (id: string) => items.find((i) => i.id === id)! }
  }

  it('sends commands, saying whether a shortcut chose them', () => {
    const { sent, item } = build()
    item('sidebar').click!(null, {}, { triggeredByAccelerator: true })
    item('stop').click!(null, {}, {})
    expect(sent).toEqual([['sidebar', true], ['stop', false]])
  })

  it('never offers approval, and reload only in development', () => {
    expect(build().items.map((i) => i.id)).not.toContain('approve')
    expect(build().items.map((i) => i.role)).not.toContain('reload')
    expect(build(true).items.map((i) => i.role)).toContain('reload')
    expect(build().menus.map((m) => m.role ?? m.label)).toEqual(['appMenu', 'File', 'editMenu', 'View', 'Agent', 'windowMenu'])
  })

  it('enables what can be used', () => {
    const state: AppState = {
      workspaces: [{ path: '/a', name: 'a', label: '/a', home: true, threads: [] }], activeId: 'x', agent: 'pi', recent: [], thread: initialState,
    }
    expect(enabled(state)).toEqual({ 'thread.delete': false, 'thread.restore': false, stop: false })
    state.workspaces[0]!.threads = [{ id: 'x', title: 't', agent: 'pi', running: true, waiting: false, used: 1 }]
    expect(enabled({ ...state, deleted: { id: 'y', title: 'y' }, thread: { ...initialState, status: 'running' } })).toEqual({ 'thread.delete': true, 'thread.restore': true, stop: true })
  })
})

describe('window', () => {
  const screen = [{ x: 0, y: 25, width: 1440, height: 875 }]
  const file = () => join(mkdtempSync(join(tmpdir(), 'planflow-window-')), 'window.json')

  it('comes back where it was, unless that is off the screen', () => {
    const at = file()
    expect(savedBounds(at, screen)).toBeUndefined()
    saveBounds(at, { x: 40, y: 60, width: 900, height: 600 })
    expect(savedBounds(at, screen)).toEqual({ x: 40, y: 60, width: 900, height: 600 })
    for (const lost of [{ x: 3000, y: 60 }, { x: 40, y: -500 }, { x: -880, y: 60 }]) {
      saveBounds(at, { ...lost, width: 900, height: 600 })
      expect(savedBounds(at, screen)).toBeUndefined()
    }
    for (const bad of ['null', '{"x":1}', 'nonsense']) {
      writeFileSync(at, bad)
      expect(savedBounds(at, screen)).toBeUndefined()
    }
    saveBounds('/no/such/folder/window.json', { x: 0, y: 0, width: 1, height: 1 })
    expect(readFileSync(at, 'utf8')).toBe('nonsense')
  })

  it('loads no extensions when asked, or with ⇧ held', async () => {
    const held = async () => '131072\n'
    const not = async () => '256\n'
    expect(await safeMode(['app', '--safe-mode'], 'linux', not)).toBe(true)
    expect(await safeMode(['app'], 'darwin', held)).toBe(true)
    expect(await safeMode(['app'], 'darwin', not)).toBe(false)
    expect(await safeMode(['app'], 'darwin', async () => '')).toBe(false)
    expect(await safeMode(['app'], 'linux', held)).toBe(false)
  })

  it('lets a page write the clipboard, and ask for nothing else', () => {
    expect(permitted('clipboard-sanitized-write')).toBe(true)
    expect(['clipboard-read', 'media', 'geolocation', 'notifications', 'openExternal'].filter(permitted)).toEqual([])
  })

  it('paints the page’s own colour before the page', () => {
    expect([background(true), background(false)]).toEqual(['#181818', '#f9f8f8'])
  })

  it('offers only what can be done with the text clicked', () => {
    const flags = { canCut: false, canCopy: true, canPaste: true, canSelectAll: true } as Electron.EditFlags
    const roles = (p: Partial<Parameters<typeof textMenu>[0]>) => textMenu({ isEditable: false, selectionText: '', linkURL: '', editFlags: flags, ...p }, copy).map((i) => i.role ?? i.label ?? i.type)
    const copy = vi.fn()
    expect(roles({ isEditable: true })).toEqual(['cut', 'copy', 'paste', 'separator', 'selectAll'])
    expect(roles({ selectionText: 'hi' })).toEqual(['copy'])
    expect(roles({})).toEqual([])
    const [link] = textMenu({ isEditable: false, selectionText: '', linkURL: 'https://example.com', editFlags: flags }, copy)
    ;(link!.click as () => void)()
    expect(copy).toHaveBeenCalledWith('https://example.com')
  })
})
