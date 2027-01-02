import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlanFlowMain } from '../../src/main/extensions'
import activateTerminal from '../../resources/extensions/terminal/main'

interface SpawnedAt { file: string; args: string[]; options: { name?: string; cols?: number; rows?: number; cwd?: string; env?: unknown } }

const mocks = vi.hoisted(() => ({
  spawns: [] as Array<{
    data: ((data: string) => void) | null
    exit: ((event: { exitCode: number }) => void) | null
    write: ReturnType<typeof vi.fn>
    resize: ReturnType<typeof vi.fn>
    kill: ReturnType<typeof vi.fn>
    at: SpawnedAt
  }>,
  /** When set, the next spawn fails with it, as a missing folder does. */
  fail: null as (unknown),
}))

vi.mock('node-pty', () => ({
  spawn: (file: string, args: string[], options: SpawnedAt['options']) => {
    if (mocks.fail) throw mocks.fail
    const made: (typeof mocks.spawns)[number] = { data: null, exit: null, write: vi.fn(), resize: vi.fn(), kill: vi.fn(), at: { file, args, options } }
    mocks.spawns.push(made)
    return {
      onData: (listener: (data: string) => void) => { made.data = listener },
      onExit: (listener: (event: { exitCode: number }) => void) => { made.exit = listener },
      write: made.write,
      resize: made.resize,
      kill: made.kill,
    }
  },
}))

function host() {
  const handles = new Map<string, (...args: unknown[]) => unknown>()
  const emit = vi.fn()
  activateTerminal({
    handle: (id: string, fn: (...args: unknown[]) => unknown) => { handles.set(id, fn) },
    git: async () => '',
    emit,
  } as unknown as PlanFlowMain)
  return { handles, emit }
}

const call = (sh: ReturnType<typeof host>, id: string, ...args: unknown[]) =>
  sh.handles.get(id)!(...args) as Promise<unknown>

beforeEach(() => {
  process.env['SHELL'] = '/bin/test-shell'
  mocks.spawns.length = 0
  mocks.fail = null
})
afterEach(() => { delete process.env['SHELL'] })

describe('the bundled terminal', () => {
  it('spawns a shell in the folder asked for, at the size the tab is', async () => {
    const sh = host()
    await expect(call(sh, 'terminal:open', '/work/tree', 100, 30)).resolves.toBeNull()
    expect(mocks.spawns).toHaveLength(1)
    const made = mocks.spawns[0]!
    expect(made.at.file).toBe('/bin/test-shell')
    expect(made.at.args).toEqual([])
    expect(made.at.options).toMatchObject({ name: 'xterm-256color', cols: 100, rows: 30, cwd: '/work/tree' })
  })

  it('streams the output of its shell to the window', async () => {
    const sh = host()
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    mocks.spawns[0]!.data?.('hi\r\n')
    expect(sh.emit).toHaveBeenCalledWith('terminal:data', 'hi\r\n')
  })

  it('keeps its shell for the same folder, and replaces it for another', async () => {
    const sh = host()
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    expect(mocks.spawns).toHaveLength(1)
    await call(sh, 'terminal:open', '/other/tree', 80, 24)
    expect(mocks.spawns).toHaveLength(2)
    expect(mocks.spawns[0]!.kill).toHaveBeenCalledTimes(1)
  })

  it('carries what is typed, and takes a resize', async () => {
    const sh = host()
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    expect(call(sh, 'terminal:write', 'ls\r')).toBeNull()
    expect(call(sh, 'terminal:resize', 120, 40)).toBeNull()
    expect(mocks.spawns[0]!.write).toHaveBeenCalledWith('ls\r')
    expect(mocks.spawns[0]!.resize).toHaveBeenCalledWith(120, 40)
  })

  it('takes nothing from a resize the pty cannot hold', async () => {
    const sh = host()
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    expect(call(sh, 'terminal:resize', 'x', 1)).toBeNull()
    expect(call(sh, 'terminal:resize', 2, 1)).toBeNull()
    expect(mocks.spawns[0]!.resize).not.toHaveBeenCalled()
    expect(call(sh, 'terminal:write', 'ls')).toBeNull()
    expect(mocks.spawns[0]!.write).toHaveBeenCalledWith('ls')
  })

  it('stops with a shell that exits, and starts another when next asked', async () => {
    const sh = host()
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    mocks.spawns[0]!.exit!({ exitCode: 2 })
    expect(sh.emit).toHaveBeenCalledWith('terminal:data', '\r\n[shell exited: 2]\r\n')
    expect(call(sh, 'terminal:write', 'ls')).toBeNull()
    expect(mocks.spawns[0]!.write).not.toHaveBeenCalled()
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    expect(mocks.spawns).toHaveLength(2)
  })

  it('answers why a shell could not open', async () => {
    const sh = host()
    await expect(call(sh, 'terminal:open', '', 80, 24)).resolves.toBe('No folder to open a shell in.')
    mocks.fail = new Error('no such worktree')
    await expect(call(sh, 'terminal:open', '/gone', 80, 24)).resolves.toBe('Could not start a shell in /gone: Error: no such worktree')
    await expect(call(sh, 'terminal:open', '', 80, 24)).resolves.toBe('No folder to open a shell in.')
    mocks.fail = null
    await call(sh, 'terminal:open', '/back', 80, 24)
    expect(mocks.spawns).toHaveLength(1)
  })

  it('falls back to the plain shell when none is set', async () => {
    delete process.env['SHELL']
    const sh = host()
    await call(sh, 'terminal:open', '/work/tree', 80, 24)
    expect(mocks.spawns[0]!.at.file).toBe('/bin/bash')
  })

  it('clamps sizes a pty cannot hold', async () => {
    const sh = host()
    await call(sh, 'terminal:open', '/work/tree', 'x', 1)
    expect(mocks.spawns[0]!.at.options.cols).toBe(80)
    expect(mocks.spawns[0]!.at.options.rows).toBe(24)
  })
})
