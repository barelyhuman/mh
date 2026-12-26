import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LuX } from 'react-icons/lu'
import type { AppState } from '../shared/thread'
import type { Extensions } from './extensions'

/** One open tab of one thread. */
interface Opened { key: string; thread: string; folder: string; extension: string; tab: string }

export interface Tabs {
  /** Every tab of every thread: each stays mounted while it is open. */
  all: Opened[]
  /** This thread's, in the order opened. */
  open: (Opened & { title: string })[]
  /** The one on screen, or null for the chat. */
  current: string | null
  can: boolean
  show: (extension: string, tab: string) => void
  /** Closes one of any thread's, on screen or not. */
  drop: (key: string) => void
  /** 0 is the chat. */
  go: (index: number) => void
  close: (key?: string) => void
}

export function useTabs(app: AppState, extensions: Extensions): Tabs {
  const [all, setAll] = useState<Opened[]>([])
  const [chosen, setChosen] = useState<Record<string, string | null>>({})
  const thread = app.activeId
  const folder = app.thread.folder
  const title = (o: Opened): string | undefined => extensions.tabs.find((t) => t.extension === o.extension && t.tab.id === o.tab)?.tab.title
  const open = useMemo(
    () => all.flatMap((o) => (o.thread === thread && title(o) !== undefined ? [{ ...o, title: title(o)! }] : [])),
    [all, thread, extensions.tabs],
  )
  const current = open.find((o) => o.key === chosen[thread ?? ''])?.key ?? null

  // A thread that has gone takes its tabs with it, and so does an extension.
  useEffect(() => {
    const there = new Set([app.activeId, ...app.workspaces.flatMap((w) => w.threads.map((t) => t.id))])
    setAll((tabs) => {
      const kept = tabs.filter((o) => there.has(o.thread) && title(o) !== undefined)
      return kept.length === tabs.length ? tabs : kept
    })
  }, [app.activeId, app.workspaces, extensions.tabs])

  const show = useCallback((extension: string, tab: string) => {
    if (!thread || !folder) return
    const key = `${thread}/${extension}/${tab}`
    setAll((tabs) => (tabs.some((o) => o.key === key) ? tabs : [...tabs, { key, thread, folder, extension, tab }]))
    setChosen((was) => ({ ...was, [thread]: key }))
  }, [thread, folder])
  const go = useCallback((index: number) => {
    if (thread) setChosen((was) => ({ ...was, [thread]: index === 0 ? null : open[index - 1]?.key ?? null }))
  }, [thread, open])
  const drop = useCallback((key: string) => setAll((tabs) => tabs.filter((o) => o.key !== key)), [])
  const close = useCallback((key = current ?? undefined) => {
    const at = open.findIndex((o) => o.key === key)
    if (at < 0 || !thread) return
    drop(key!)
    // Closing the one on screen goes to the one before it, or to the chat.
    if (key === current) setChosen((was) => ({ ...was, [thread]: open[at - 1]?.key ?? null }))
  }, [open, current, thread, drop])

  return { all, open, current, can: Boolean(thread && folder), show, go, close, drop }
}

/** Only there while the thread has a tab open: the header keeps its height either way. */
export function TabPills({ tabs }: { tabs: Tabs }) {
  if (tabs.open.length === 0) return null
  return (
    <div className="pills" role="tablist" aria-label="Tabs">
      <button type="button" role="tab" aria-selected={tabs.current === null} onClick={() => tabs.go(0)}>Chat</button>
      {tabs.open.map((o, i) => (
        <span key={o.key} className="pills">
          <button type="button" role="tab" aria-selected={tabs.current === o.key} onClick={() => tabs.go(i + 1)}>{o.title}</button>
          <button type="button" className="icon" aria-label={`Close ${o.title}`} onClick={() => tabs.close(o.key)}><LuX aria-hidden /></button>
        </span>
      ))}
    </div>
  )
}

function View({ opened, shown, title, version, extensions, onFail }: {
  opened: Opened; shown: boolean; title: string; version: number; extensions: Extensions; onFail: (key: string) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const found = useRef(extensions)
  found.current = extensions
  const visible = useRef(shown)
  visible.current = shown
  const focus = (): void => element.current?.querySelector<HTMLElement>('[tabindex], textarea, input')?.focus()
  useEffect(() => {
    // The extension gets an element of its own: what it does to it leaves the panel as it is.
    const at = element.current!.appendChild(document.createElement('div'))
    const { tab } = found.current.tabs.find((t) => t.extension === opened.extension && t.tab.id === opened.tab)!
    let cleanup: unknown
    let gone = false
    const tidy = (): void => {
      try {
        if (typeof cleanup === 'function') cleanup()
      } catch (error) {
        found.current.report(opened.extension, error)
      }
    }
    void Promise.resolve()
      .then(() => tab.mount(at, { thread: { id: opened.thread, folder: opened.folder } }))
      .then((result) => {
        cleanup = result
        if (gone) tidy()
        else if (visible.current) focus()
      })
      .catch((error: unknown) => {
        if (gone) return
        found.current.report(opened.extension, error)
        onFail(opened.key)
      })
    return () => {
      gone = true
      tidy()
      at.remove()
    }
  // Mounted once for each version of its extension.
  }, [version])
  // Coming to a tab is coming to type in it.
  useEffect(() => {
    if (shown) focus()
  }, [shown])
  return <div ref={element} className="tab-view" role="tabpanel" aria-label={title} hidden={!shown} />
}

export function TabViews({ tabs, extensions }: { tabs: Tabs; extensions: Extensions }) {
  return tabs.all.map((o) => {
    const found = extensions.tabs.find((t) => t.extension === o.extension && t.tab.id === o.tab)
    if (!found) return null
    // Dropped, not closed: it may have failed while another thread was on screen.
    return <View key={o.key} opened={o} shown={tabs.current === o.key} title={found.tab.title} version={found.version} extensions={extensions} onFail={tabs.drop} />
  })
}
