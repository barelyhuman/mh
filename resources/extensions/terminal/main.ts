import { readFileSync } from 'node:fs'
import type { PlanFlowMain } from 'planflow'

/** As much of node-pty as is used here. */
interface Pty {
  onData: (listener: (data: string) => void) => void
  onExit: (listener: (event: { exitCode: number }) => void) => void
  write: (data: string) => void
  resize: (columns: number, rows: number) => void
  pause: () => void
  resume: () => void
  kill: () => void
}

interface Shell { pty: Pty; waiting: string; unseen: number; paused: boolean; timer: ReturnType<typeof setTimeout> | null }

/** How much the screen may be behind before the shell is made to wait. */
const BEHIND = 1_000_000

/** The app's own variables, which a shell should not inherit. */
const OURS = /^(ELECTRON_|PLANFLOW_)/

const size = (value: unknown, otherwise: number): number => (Number.isInteger(value) && (value as number) > 0 ? Math.min(value as number, 1000) : otherwise)

export default function activate(app: PlanFlowMain) {
  const shells = new Map<string, Shell>()
  const flush = (id: string, shell: Shell): void => {
    shell.timer = null
    const data = shell.waiting
    shell.waiting = ''
    if (data) app.emit('data', id, data)
  }

  app.handle('wasm', () => readFileSync(app.resolve('ghostty-web/ghostty-vt.wasm')))

  app.handle('open', (id: string, folder: string, columns: number, rows: number) => {
    const { spawn } = app.require('node-pty') as { spawn: (file: string, args: string[], options: object) => Pty }
    const own = process.env['PLANFLOW_SHELL']
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !OURS.test(key)))
    const pty = spawn(own || process.env['SHELL'] || '/bin/zsh', own ? [] : ['-l'], {
      name: 'xterm-256color', cwd: folder, cols: size(columns, 80), rows: size(rows, 24),
      env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'PlanFlow' },
    })
    const shell: Shell = { pty, waiting: '', unseen: 0, paused: false, timer: null }
    shells.set(id, shell)
    pty.onData((data) => {
      shell.waiting += data
      shell.unseen += data.length
      if (!shell.paused && shell.unseen > BEHIND) {
        shell.paused = true
        pty.pause()
      }
      // A screen's worth at a time, however fast it comes.
      shell.timer ??= setTimeout(() => flush(id, shell), 16)
    })
    pty.onExit(({ exitCode }) => {
      if (shell.timer) clearTimeout(shell.timer)
      flush(id, shell)
      shells.delete(id)
      app.emit('exit', id, exitCode)
    })
  })

  app.handle('write', (id: string, data: string) => shells.get(id)?.pty.write(String(data)))
  app.handle('resize', (id: string, columns: number, rows: number) => shells.get(id)?.pty.resize(size(columns, 80), size(rows, 24)))
  app.handle('seen', (id: string, length: number) => {
    const shell = shells.get(id)
    if (!shell) return
    shell.unseen = Math.max(0, shell.unseen - length)
    if (shell.paused && shell.unseen < BEHIND / 2) {
      shell.paused = false
      shell.pty.resume()
    }
  })
  app.handle('close', (id: string) => shells.get(id)?.pty.kill())
}
