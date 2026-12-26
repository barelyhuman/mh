import { FitAddon, Ghostty, Terminal } from 'ghostty-web'
import type { PlanFlow } from 'planflow'

/** What a paste may not hold: the escape that would end it early and have the rest run as typed. */
const clean = (text: string): string => text.replace(/\x1b/g, '')

export default function activate(app: PlanFlow) {
  let library: Promise<Ghostty> | null = null
  /** Ghostty's parser, handed over as bytes: the page fetches nothing. */
  const load = (): Promise<Ghostty> => (library ??= app.main.call('wasm')
    .then((bytes: Uint8Array) => WebAssembly.instantiate(new Uint8Array(bytes), { env: { log: () => {} } }))
    .then(({ instance }) => new Ghostty(instance)))
  let shells = 0

  app.tabs.add({
    id: 'terminal',
    title: 'Terminal',
    key: 'ctrl+`',
    async mount(element, { thread }) {
      const ghostty = await load()
      const style = getComputedStyle(document.documentElement)
      const colour = (name: string): string => style.getPropertyValue(name).trim()
      const terminal = new Terminal({
        ghostty, fontSize: 12, fontFamily: 'ui-monospace, Menlo, monospace', cursorBlink: false, scrollback: 5_000_000,
        theme: { background: colour('--bg'), foreground: colour('--text'), cursor: colour('--text'), selectionBackground: colour('--select'), selectionForeground: colour('--text') },
      })
      const fit = new FitAddon()
      terminal.loadAddon(fit)
      terminal.open(element)
      fit.fit()

      const id = `${thread.id}:${++shells}:${Date.now()}`
      const off = [
        app.main.on('data', (from: string, data: string) => {
          if (from !== id) return
          terminal.write(data)
          // Taken in by now. The library's own callback waits for a frame, which a hidden window may not draw.
          void app.main.call('seen', id, data.length).catch(() => {})
        }),
        app.main.on('exit', (from: string, code: number) => {
          if (from === id) terminal.write(`\r\n[The shell ended with ${code}. Close the tab.]\r\n`)
        }),
      ]
      const opened = app.main.call('open', id, thread.folder, terminal.cols, terminal.rows)
      // What fails after the tab is gone has nobody to tell.
      const send = (name: string, ...args: unknown[]): void => void app.main.call(name, id, ...args).catch(() => {})
      // Listening at once: calls arrive in order, so what is typed early reaches the shell once it is there.
      terminal.onData((data) => send('write', data))
      terminal.onResize(({ cols, rows }) => send('resize', cols, rows))
      terminal.focus()
      await opened
      fit.observeResize()

      const paste = (event: ClipboardEvent): void => {
        event.preventDefault()
        // The library listens on this element too.
        event.stopImmediatePropagation()
        const text = event.clipboardData?.getData('text/plain')
        if (text) terminal.paste(clean(text))
      }
      element.addEventListener('paste', paste, true)
      // ⌘C: what is selected on a canvas is nothing the page knows about.
      const copy = (event: ClipboardEvent): void => {
        if (!terminal.hasSelection()) return
        event.preventDefault()
        event.clipboardData?.setData('text/plain', terminal.getSelection())
      }
      element.addEventListener('copy', copy, true)

      return () => {
        element.removeEventListener('paste', paste, true)
        element.removeEventListener('copy', copy, true)
        for (const stop of off) stop()
        fit.dispose()
        terminal.dispose()
        send('close')
      }
    },
  })
}
