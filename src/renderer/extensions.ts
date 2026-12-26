import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Api } from '../shared/api'
import type { Command, ExtensionsState, PlanFlow, RowAction, Tab } from '../shared/extension'

export type Load = (url: string) => Promise<{ default?: unknown }>
const importModule: Load = (url) => import(/* @vite-ignore */ url)

/** What one version of one extension registered. */
interface Registered {
  version: number
  commands: Command[]
  rows: RowAction[]
  tabs: Tab[]
  listeners: Map<string, Set<(...args: unknown[]) => void>>
  /** Set once activation succeeds: nothing is offered before then. */
  live: boolean
}

export interface Problem {
  /** Tells one occurrence from the next, so that dismissing one hides only it. */
  id: string
  extension: string
  text: string
}

export interface Owned<T> { extension: string; action: T; key?: string }

export interface Extensions {
  safe: boolean
  list: ExtensionsState['list']
  commands: (Owned<Command> & { run: (context: Parameters<Command['run']>[0]) => void })[]
  rows: (Owned<RowAction> & { run: (row: Parameters<RowAction['run']>[0]) => void })[]
  tabs: { extension: string; version: number; tab: Tab; key?: string }[]
  report: (extension: string, error: unknown) => void
  problems: Problem[]
  dismiss: (id: string) => void
  setDisabled: (name: string, disabled: boolean) => void
}

/** The menu bar's own, and the edit keys, which no command of ours lists. */
const SYSTEM = ['mod+.', 'mod+w', 'mod+q', 'mod+h', 'mod+m', 'mod+c', 'mod+v', 'mod+x', 'mod+a', 'mod+z', 'mod+shift+z', 'mod+0', 'mod+=', 'mod+-', 'mod+r']

/** Without what Electron puts in front of an error from the main process. */
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error))
  .replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
const normal = (key: string): string => {
  const parts = key.toLowerCase().split('+')
  const last = parts.pop()!
  return [...parts.sort(), last].join('+')
}

/**
 * Runs the UI side of every extension and collects what they add. `reserved` are
 * the app's own keys, which an extension never gets, whether or not they are usable now.
 */
export function useExtensions(api: Api, reserved: string[], load: Load = importModule): Extensions {
  const [state, setState] = useState<ExtensionsState>({ safe: false, list: [] })
  const registry = useRef(new Map<string, Registered>())
  const [changes, setChanges] = useState(0)
  const changed = useCallback(() => setChanges((n) => n + 1), [])
  const [failures, setFailures] = useState<Record<string, Problem>>({})
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const occurrences = useRef(0)

  const report = useCallback((extension: string, error: unknown) => {
    const id = `${extension}#${++occurrences.current}`
    setFailures((all) => ({ ...all, [extension]: { id, extension, text: said(error) } }))
  }, [])

  useEffect(() => {
    let pushed = false
    const off = api.onExtensions((next) => { pushed = true; setState(next) })
    void api.getExtensions().then((snapshot) => { if (!pushed) setState(snapshot) })
    return off
  }, [api])

  useEffect(() => api.onExtensionEvent((name, version, event, args) => {
    const registered = registry.current.get(name)
    if (registered?.version !== version) return
    for (const listener of registered.listeners.get(event) ?? []) {
      try {
        listener(...args)
      } catch (error) {
        report(name, error)
      }
    }
  }), [api, report])

  useEffect(() => {
    const wanted = new Map(state.list.filter((e) => e.url && !e.disabled).map((e) => [e.name, e]))
    // Everything an old version registered goes before the new one registers anything.
    for (const [name, registered] of registry.current) {
      if (wanted.get(name)?.version === registered.version) continue
      registry.current.delete(name)
      setFailures(({ [name]: _, ...rest }) => rest)
      changed()
    }
    for (const [name, { url, version }] of wanted) {
      if (registry.current.has(name)) continue
      const mine: Registered = { version, commands: [], rows: [], tabs: [], listeners: new Map(), live: false }
      registry.current.set(name, mine)
      const current = (): boolean => registry.current.get(name) === mine
      const add = <T extends { id: string; title: string }>(into: T[], item: T, does: 'run' | 'mount' = 'run'): void => {
        if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof (item as unknown as Record<string, unknown>)[does] !== 'function') {
          throw new Error(does === 'run' ? 'An action needs an id, a title and a run function.' : 'A tab needs an id, a title and a mount function.')
        }
        if (into.some((other) => other.id === item.id)) throw new Error(`Two actions are called “${item.id}”.`)
        into.push(item)
        if (mine.live && current()) changed()
      }
      const app: PlanFlow = {
        commands: { add: (command) => add(mine.commands, command) },
        rowActions: {
          add: (point, action) => {
            if (point !== 'thread') throw new Error(`There are no “${String(point)}” rows.`)
            add(mine.rows, action)
          },
        },
        tabs: { add: (tab) => add(mine.tabs, tab, 'mount') },
        main: {
          call: (handler, ...args) => api.callExtension(name, version, handler, args),
          on: (event, listener) => {
            const heard = mine.listeners.get(event) ?? new Set()
            mine.listeners.set(event, heard.add(listener))
            return () => void heard.delete(listener)
          },
        },
      }
      void load(url!)
        .then((module) => {
          if (typeof module.default !== 'function') throw new Error('ui.tsx has no default export to activate.')
          return module.default(app) as unknown
        })
        .then(() => {
          if (!current()) return
          mine.live = true
          changed()
        })
        .catch((error: unknown) => { if (current()) report(name, error) })
    }
  }, [state, api, load, changed, report])

  const built = useMemo(() => {
    const commands: Extensions['commands'] = []
    const rows: Extensions['rows'] = []
    const clashes: Problem[] = []
    const tabs: Extensions['tabs'] = []
    const taken = new Set([...reserved, ...SYSTEM].map(normal))
    const rowKeys = new Set<string>()
    const attempt = (extension: string, run: () => unknown): void => {
      void Promise.resolve().then(run).catch((error: unknown) => report(extension, error))
    }
    const refuse = (extension: string, title: string, why: string): void => {
      clashes.push({ id: `${extension}:${title}:${why}`, extension, text: `“${title}” has no key: ${why}` })
    }
    const bundled = new Set(state.list.filter((e) => e.bundled).map((e) => e.name))
    const claim = (name: string, title: string, wanted: string | undefined): string | undefined => {
      if (!wanted) return undefined
      const key = normal(wanted)
      // matches() does not look at other modifiers: "mod+alt+c" would be heard as ⌘C.
      // Control belongs to text fields and the terminal, so only what ships with the app takes it.
      const own = bundled.has(name) ? ['mod', 'shift', 'ctrl'] : ['mod', 'shift']
      const parts = key.split('+').slice(0, -1)
      if (parts.some((part) => !own.includes(part))) refuse(name, title, `${wanted} uses more than mod and shift.`)
      else if (taken.has(key)) refuse(name, title, `${wanted} is taken.`)
      else if (!parts.includes('mod') && !parts.includes('ctrl')) refuse(name, title, `${wanted} has no mod.`)
      else {
        taken.add(key)
        return key
      }
      return undefined
    }
    // Built-ins win: what ships with the app is served first, then the rest by name.
    const rank = (name: string): number => (bundled.has(name) ? 0 : 1)
    for (const [name, registered] of [...registry.current].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))) {
      if (!registered.live) continue
      for (const tab of registered.tabs) tabs.push({ extension: name, version: registered.version, tab, key: claim(name, tab.title, tab.key) })
      for (const command of registered.commands) {
        const key = claim(name, command.title, command.key)
        commands.push({ extension: name, action: command, key, run: (context) => attempt(name, () => command.run(context)) })
      }
      for (const action of registered.rows) {
        let key = action.key?.toLowerCase()
        if (key && (key.length !== 1 || key === ' ')) { refuse(name, action.title, `${action.key} is not one plain character.`); key = undefined }
        else if (key && rowKeys.has(key)) { refuse(name, action.title, `${action.key} is taken.`); key = undefined }
        else if (key) rowKeys.add(key)
        rows.push({ extension: name, action, key, run: (row) => attempt(name, () => action.run(row)) })
      }
    }
    return { commands, rows, tabs, clashes }
  // The reserved keys never change while the app runs.
  }, [changes, reserved.join(' '), report])

  const loader = state.list
    .flatMap((e) => (e.error ? [{ id: `${e.name}@${e.version}:${e.error}`, extension: e.name, text: e.error }] : []))
    .filter((p) => !dismissed.has(p.id))
  const problems = [
    ...loader,
    // A call that failed because the Node side died says nothing more than that it died.
    ...Object.values(failures).filter((f) => !dismissed.has(f.id) && !loader.some((p) => p.extension === f.extension)),
    ...built.clashes.filter((p) => !dismissed.has(p.id)),
  ]
  const dismiss = (id: string): void => {
    // What the loader's notice stood in for goes with it; what fails after this is new.
    const covered = loader.find((p) => p.id === id)
    if (covered) setFailures(({ [covered.extension]: _, ...rest }) => rest)
    setDismissed((all) => new Set(all).add(id))
  }

  return {
    safe: state.safe, list: state.list, commands: built.commands, rows: built.rows, tabs: built.tabs, report, problems,
    dismiss,
    setDisabled: (name, disabled) => void api.setExtensionDisabled(name, disabled),
  }
}
