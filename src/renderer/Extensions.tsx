import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Api, ExtInfo } from '../shared/api'
import type { Command } from './commands'

export type RowActionPoint = string

export interface RowAction {
  id: string
  title: string
  key?: string
  run: (context: unknown) => void
}

interface ExtRegs {
  commands: Command[]
  rowActions: Map<RowActionPoint, RowAction[]>
}

interface PlanFlow {
  commands: { add(id: string, def: { title: string; key?: string; run: () => void }): void }
  rowActions: { add(point: RowActionPoint, def: { id: string; title: string; key?: string; run: (ctx: unknown) => void }): void }
  main: { call(id: string, ...args: unknown[]): Promise<unknown> }
}

export interface ExtensionsCtx {
  commands: Command[]
  rowActions: Map<RowActionPoint, RowAction[]>
  crashed: Array<{ name: string; error: string }>
  safeMode: boolean
  disableExtension(name: string): void
}

export const ExtensionsContext = createContext<ExtensionsCtx>({
  commands: [], rowActions: new Map(), crashed: [], safeMode: false, disableExtension: () => {},
})

export function useExtensions(): ExtensionsCtx {
  return useContext(ExtensionsContext)
}

function mergeRegs(all: Map<string, ExtRegs>): { commands: Command[]; rowActions: Map<RowActionPoint, RowAction[]> } {
  const commands: Command[] = []
  const rowActions = new Map<RowActionPoint, RowAction[]>()
  for (const regs of all.values()) {
    commands.push(...regs.commands)
    for (const [point, actions] of regs.rowActions) {
      rowActions.set(point, [...(rowActions.get(point) ?? []), ...actions])
    }
  }
  return { commands, rowActions }
}

export function ExtensionsProvider({ api, children }: { api: Api; children: ReactNode }): ReactNode {
  const [safeMode, setSafeMode] = useState(false)
  const [crashed, setCrashed] = useState<Array<{ name: string; error: string }>>([])
  const regsRef = useRef(new Map<string, ExtRegs>())
  const [tick, setTick] = useState(0)
  const refresh = useCallback((): void => setTick((n) => n + 1), [])
  const merged = useMemo(() => mergeRegs(regsRef.current), [tick])

  const loadUi = useCallback(async (ext: ExtInfo): Promise<void> => {
    if (!ext.uiEntry || ext.disabled || regsRef.current.has(ext.name)) return
    const extRegs: ExtRegs = { commands: [], rowActions: new Map() }
    // Mark as loading before the async import to prevent double-loads.
    regsRef.current.set(ext.name, extRegs)
    try {
      const mod = await import(/* @vite-ignore */ ext.uiEntry) as { default?: (app: PlanFlow) => void }
      if (typeof mod.default === 'function') {
        mod.default({
          commands: {
            add: (id, def) => {
              extRegs.commands.push({ id: `ext:${ext.name}:${id}`, title: def.title, key: def.key, run: def.run, group: ext.name })
            },
          },
          rowActions: {
            add: (point, def) => {
              extRegs.rowActions.set(point, [...(extRegs.rowActions.get(point) ?? []), def])
            },
          },
          main: { call: (id, ...args) => api.callExtension(ext.name, id, ...args) },
        })
      }
      refresh()
    } catch (error) {
      regsRef.current.delete(ext.name)
      setCrashed((prev) => [
        ...prev.filter((c) => c.name !== ext.name),
        { name: ext.name, error: error instanceof Error ? error.message : String(error) },
      ])
    }
  }, [api, refresh])

  useEffect(() => {
    void api.getExtensions().then(({ statuses, safe }) => {
      setSafeMode(safe)
      for (const ext of statuses) void loadUi(ext)
    })

    const offChanged = api.onExtensionsChange((statuses) => {
      for (const ext of statuses) {
        if (ext.disabled) {
          regsRef.current.delete(ext.name)
          refresh()
        } else {
          void loadUi(ext)
        }
      }
    })

    const offReload = api.onExtensionReload((name) => {
      regsRef.current.delete(name)
      refresh()
      // extensions:changed will follow with the updated status, triggering loadUi again
    })

    return () => { offChanged(); offReload() }
  }, [api, loadUi, refresh])

  const disableExtension = useCallback((name: string) => {
    regsRef.current.delete(name)
    setCrashed((prev) => prev.filter((c) => c.name !== name))
    refresh()
    void api.disableExtension(name)
  }, [api, refresh])

  return (
    <ExtensionsContext.Provider value={{ commands: merged.commands, rowActions: merged.rowActions, crashed, safeMode, disableExtension }}>
      {children}
    </ExtensionsContext.Provider>
  )
}
