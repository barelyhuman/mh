import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import activate from '../../resources/extensions/terminal/main'

function setup() {
  const handlers = new Map<string, (...args: any[]) => any>()
  const emitted: unknown[][] = []
  const made: Record<string, any>[] = []
  const spawn = vi.fn((...options: unknown[]) => {
    let data: (text: string) => void = () => {}
    let exit: (event: { exitCode: number }) => void = () => {}
    const pty = {
      options, say: (text: string) => data(text), end: (exitCode: number) => exit({ exitCode }),
      onData: (l: typeof data) => { data = l }, onExit: (l: typeof exit) => { exit = l },
      write: vi.fn(), resize: vi.fn(), pause: vi.fn(), resume: vi.fn(), kill: vi.fn(),
    }
    made.push(pty)
    return pty
  })
  activate({
    handle: (name, handler) => void handlers.set(name, handler), emit: (...event) => void emitted.push(event),
    require: () => ({ spawn }), resolve: () => import.meta.filename,
  })
  const call = (name: string, ...args: unknown[]) => handlers.get(name)!(...args)
  return { call, emitted, made }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('the terminal’s Node side', () => {
  it('starts a login shell in the folder, without the app’s own variables', () => {
    vi.stubEnv('PLANFLOW_SHELL', '')
    vi.stubEnv('SHELL', '/bin/zsh')
    vi.stubEnv('ELECTRON_RUN_AS_NODE', '1')
    const { call, made } = setup()
    call('open', 'a', '/work', 0, 5000)
    const [file, args, options] = made[0]!['options'] as [string, string[], { cwd: string; cols: number; rows: number; env: Record<string, string> }]
    expect([file, args, options.cwd, options.cols, options.rows]).toEqual(['/bin/zsh', ['-l'], '/work', 80, 1000])
    expect(Object.keys(options.env).filter((k) => /^(ELECTRON|PLANFLOW)_/.test(k))).toEqual([])
    expect(options.env['TERM']).toBe('xterm-256color')
    expect(call('wasm').length).toBeGreaterThan(0)
  })

  it('sends output a screen’s worth at a time, and says when the shell ends', () => {
    const { call, emitted, made } = setup()
    call('open', 'a', '/work', 80, 24)
    made[0]!['say']('one ')
    made[0]!['say']('two')
    expect(emitted).toEqual([])
    vi.advanceTimersByTime(16)
    made[0]!['say']('last')
    made[0]!['end'](3)
    expect(emitted).toEqual([['data', 'a', 'one two'], ['data', 'a', 'last'], ['exit', 'a', 3]])
    call('write', 'a', 'x')
    expect(made[0]!['write']).not.toHaveBeenCalled()
  })

  it('makes the shell wait while the screen is far behind', () => {
    const { call, made } = setup()
    call('open', 'a', '/work', 80, 24)
    const pty = made[0]!
    pty['say']('x'.repeat(1_000_001))
    pty['say']('y')
    expect(pty['pause']).toHaveBeenCalledTimes(1)
    call('seen', 'a', 400_000)
    expect(pty['resume']).not.toHaveBeenCalled()
    call('seen', 'a', 400_000)
    expect(pty['resume']).toHaveBeenCalledTimes(1)
    call('seen', 'gone', 1)
  })

  it('passes on keys, size and closing', () => {
    const { call, made } = setup()
    call('open', 'a', '/work', 80, 24)
    call('write', 'a', 'ls\r')
    call('resize', 'a', 100, -1)
    call('close', 'a')
    expect(made[0]!['write']).toHaveBeenCalledWith('ls\r')
    expect(made[0]!['resize']).toHaveBeenCalledWith(100, 24)
    expect(made[0]!['kill']).toHaveBeenCalled()
  })
})
