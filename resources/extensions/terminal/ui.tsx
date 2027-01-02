import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import type { Api } from '../../../src/shared/api'

/**
 * Output is pushed to the window whether or not a tab shows it. What no
 * terminal reads now is kept here, so a tab opened later starts with it.
 */
let sink: ((chunk: string) => void) | null = null
let hooked = false
const backlog: string[] = []

function keep(chunk: string): void {
  backlog.push(chunk)
  if (backlog.length > 800) backlog.splice(0, backlog.length - 800)
}

function hookData(api: Api): void {
  if (hooked) return
  hooked = true
  api.onExtensionEvent('terminal:data', (chunk: unknown) => {
    const data = String(chunk)
    if (sink) return sink(data)
    keep(data)
  })
}

/** Reads the theme's own tokens; the terminal carries no colours of its own. */
function theme(): ITheme {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string): string => style.getPropertyValue(name).trim()
  return {
    background: token('--bg'),
    foreground: token('--text'),
    cursor: token('--text'),
    selectionBackground: token('--select'),
  }
}

function useDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (e: MediaQueryListEvent): void => setDark(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return dark
}

export function TerminalTab({ api }: { api: Api }): React.ReactNode {
  // undefined: not known yet; null: no thread, so nowhere to open.
  const [folder, setFolder] = useState<string | null | undefined>(undefined)
  const [problem, setProblem] = useState<string | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const dark = useDark()

  useEffect(() => {
    let live = true
    void api.getState().then((state) => { if (live) setFolder(state.thread.folder) })
    const off = api.onState((state) => setFolder(state.thread.folder))
    return () => { live = false; off() }
  }, [api])

  useEffect(() => { if (term.current) term.current.options.theme = theme() }, [dark])

  useEffect(() => {
    const div = host.current
    if (!div || folder === null) return
    const t = new Terminal({
      fontFamily: 'ui-monospace, Menlo, monospace',
      fontSize: 12,
      lineHeight: 1.6,
      cursorBlink: false,
      theme: theme(),
    })
    term.current = t
    const fit = new FitAddon()
    t.loadAddon(fit)
    t.open(div)
    fit.fit()
    t.focus()

    // Output from before the shell answers is kept, never lost.
    let gone = false
    sink = keep
    hookData(api)
    const asked = { cols: t.cols, rows: t.rows }
    const ro = new ResizeObserver(() => {
      try { fit.fit() } catch { return }
      if (asked.cols === t.cols && asked.rows === t.rows) return
      asked.cols = t.cols
      asked.rows = t.rows
      void api.callExtension('terminal', 'terminal:resize', t.cols, t.rows).catch(() => {})
    })
    ro.observe(div)
    t.onData((data) => void api.callExtension('terminal', 'terminal:write', data).catch(() => {}))
    void (async () => {
      const failed = await api.callExtension('terminal', 'terminal:open', folder, t.cols, t.rows).catch((error) => String(error))
      if (gone) return
      if (typeof failed === 'string' && failed) return setProblem(failed)
      setProblem(null)
      for (const chunk of backlog.splice(0)) t.write(chunk)
      sink = (chunk) => t.write(chunk)
    })()

    return () => {
      gone = true
      sink = keep
      ro.disconnect()
      t.dispose()
      term.current = null
    }
  }, [api, folder])

  if (folder === null) {
    return <div className="tab-view terminal-tab terminal-empty">Open a thread to use a terminal.</div>
  }
  return (
    <div className="tab-view terminal-tab">
      <div ref={host} className="terminal-host" />
      {problem && <div className="terminal-error">{problem}</div>}
    </div>
  )
}
