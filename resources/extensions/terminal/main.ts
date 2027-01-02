import type { PlanFlowMain } from '../../../src/main/extensions'

interface Host {
  pty: Pty
  folder: string
}

type PtyModule = typeof import('node-pty')
type Pty = Awaited<ReturnType<PtyModule['spawn']>>

/** The person's own shell. */
function shell(): string {
  return process.env['SHELL'] || (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash')
}

/** Only columns and rows a pty can hold, with a fallback where there is none yet. */
function size(value: unknown, fallback: number): number {
  const columns = Math.floor(Number(value))
  return Number.isFinite(columns) && columns >= 2 ? Math.min(columns, 9999) : fallback
}

/**
 * The Node side of the bundled terminal extension: one shell per open at a
 * time, spawned in the folder the tab asks for — a thread's worktree, or the
 * workspace folder when the thread has none.
 */
export default function activate(app: PlanFlowMain): void {
  let ptyModule: PtyModule | null = null
  let host: Host | null = null

  app.handle('terminal:open', async (folder: unknown, cols: unknown, rows: unknown) => {
    if (typeof folder !== 'string' || folder === '') return 'No folder to open a shell in.'
    if (host?.folder === folder) return null
    if (!ptyModule) {
      try {
        ptyModule = await import('node-pty')
      } catch (error) {
        return `Terminal support failed to load: ${String(error)}`
      }
    }
    host?.pty.kill()
    host = null
    try {
      const pty = ptyModule.spawn(shell(), [], {
        name: 'xterm-256color',
        cols: size(cols, 80),
        rows: size(rows, 24),
        cwd: folder,
        env: process.env as { [key: string]: string },
      })
      pty.onData((data) => app.emit('terminal:data', data))
      pty.onExit(({ exitCode }) => {
        if (host?.pty !== pty) return
        host = null
        app.emit('terminal:data', `\r\n[shell exited: ${exitCode}]\r\n`)
      })
      host = { pty, folder }
      return null
    } catch (error) {
      // The folder is gone — a worktree can have been removed while open.
      return `Could not start a shell in ${folder}: ${String(error)}`
    }
  })

  app.handle('terminal:write', (data: unknown) => {
    host?.pty.write(String(data))
    return null
  })

  app.handle('terminal:resize', (cols: unknown, rows: unknown) => {
    if (!host) return null
    const columns = Math.floor(Number(cols))
    const lines = Math.floor(Number(rows))
    if (!Number.isFinite(columns) || columns < 2 || !Number.isFinite(lines) || lines < 2) return null
    host.pty.resize(columns, lines)
    return null
  })
}
