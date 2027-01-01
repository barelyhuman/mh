import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Api, ExtInfo } from '../shared/api'
import type { McpServerConfig } from '../main/mcp'
import type { Command } from './commands'

export type RowActionPoint = string

export interface RowAction {
  id: string
  title: string
  key?: string
  run: (context: unknown) => void
}

export interface TabDef {
  title: string
  /** If provided, renders this inside the tab pill instead of title. */
  renderTitle?: () => ReactNode
  render: () => ReactNode
}

export interface InfoSection {
  title: string
  render: () => ReactNode
}

export interface MentionItem {
  id: string
  label: string
  detail?: string
}

export interface MentionSource {
  id: string
  trigger: string
  search(query: string): Promise<MentionItem[]>
  render?(item: MentionItem): ReactNode
}

export type BeforeSendFn = (prompt: string) => string

interface ExtRegs {
  commands: Command[]
  rowActions: Map<RowActionPoint, RowAction[]>
  tabs: Array<{ id: string } & TabDef>
  info: Array<{ id: string } & InfoSection>
  beforeSend: BeforeSendFn[]
  mentions: MentionSource[]
}

interface PlanFlow {
  commands: { add(id: string, def: { title: string; key?: string; run: () => void }): void }
  rowActions: { add(point: RowActionPoint, def: { id: string; title: string; key?: string; run: (ctx: unknown) => void }): void }
  tabs: { add(id: string, def: TabDef): void }
  info: { add(id: string, def: InfoSection): void }
  beforeSend: { add(fn: BeforeSendFn): void }
  composer: { addMention(id: string, def: { trigger: string; search(query: string): Promise<MentionItem[]>; render?(item: MentionItem): ReactNode }): void }
  mcpServers: { add(id: string, def: McpServerConfig): void }
  main: { call(id: string, ...args: unknown[]): Promise<unknown> }
}

export interface ExtensionsCtx {
  commands: Command[]
  rowActions: Map<RowActionPoint, RowAction[]>
  tabs: Array<{ id: string } & TabDef>
  infoSections: Array<{ id: string } & InfoSection>
  beforeSend: BeforeSendFn[]
  mentions: MentionSource[]
  crashed: Array<{ name: string; error: string }>
  safeMode: boolean
  disableExtension(name: string): void
}

export const ExtensionsContext = createContext<ExtensionsCtx>({
  commands: [], rowActions: new Map(), tabs: [], infoSections: [], beforeSend: [], mentions: [], crashed: [], safeMode: false, disableExtension: () => {},
})

export function useExtensions(): ExtensionsCtx {
  return useContext(ExtensionsContext)
}

function mergeRegs(all: Map<string, ExtRegs>): { commands: Command[]; rowActions: Map<RowActionPoint, RowAction[]>; tabs: Array<{ id: string } & TabDef>; infoSections: Array<{ id: string } & InfoSection>; beforeSend: BeforeSendFn[]; mentions: MentionSource[] } {
  const commands: Command[] = []
  const rowActions = new Map<RowActionPoint, RowAction[]>()
  const tabs: Array<{ id: string } & TabDef> = []
  const infoSections: Array<{ id: string } & InfoSection> = []
  const beforeSend: BeforeSendFn[] = []
  const mentions: MentionSource[] = []
  for (const regs of all.values()) {
    commands.push(...regs.commands)
    for (const [point, actions] of regs.rowActions) {
      rowActions.set(point, [...(rowActions.get(point) ?? []), ...actions])
    }
    tabs.push(...regs.tabs)
    infoSections.push(...regs.info)
    beforeSend.push(...regs.beforeSend)
    mentions.push(...regs.mentions)
  }
  return { commands, rowActions, tabs, infoSections, beforeSend, mentions }
}

export function ExtensionsProvider({ api, bundled, children }: { api: Api; bundled?: (app: PlanFlow) => void; children: ReactNode }): ReactNode {
  const [safeMode, setSafeMode] = useState(false)
  const [crashed, setCrashed] = useState<Array<{ name: string; error: string }>>([])
  const regsRef = useRef(new Map<string, ExtRegs>())
  const [tick, setTick] = useState(0)
  const refresh = useCallback((): void => setTick((n) => n + 1), [])

  // Register bundled extensions synchronously before useMemo so they appear from tick=0.
  const bundledInit = useRef(false)
  if (!bundledInit.current && bundled) {
    bundledInit.current = true
    const extRegs: ExtRegs = { commands: [], rowActions: new Map(), tabs: [], info: [], beforeSend: [], mentions: [] }
    regsRef.current.set('__bundled__', extRegs)
    bundled({
      commands: { add: (id, def) => { extRegs.commands.push({ id: `bundled:${id}`, title: def.title, key: def.key, run: def.run, group: 'bundled' }) } },
      rowActions: { add: (point, def) => { extRegs.rowActions.set(point, [...(extRegs.rowActions.get(point) ?? []), def]) } },
      tabs: { add: (id, def) => { extRegs.tabs.push({ id, ...def }) } },
      info: { add: (id, def) => { extRegs.info.push({ id, ...def }) } },
      beforeSend: { add: (fn) => { extRegs.beforeSend.push(fn) } },
      composer: { addMention: (id, def) => { extRegs.mentions.push({ id, ...def }) } },
      mcpServers: { add: (id, def) => { void api.addMcpServer(id, def).catch(() => {}) } },
      main: { call: () => Promise.resolve() },
    })
  }

  const merged = useMemo(() => mergeRegs(regsRef.current), [tick])

  const loadUi = useCallback(async (ext: ExtInfo): Promise<void> => {
    if (!ext.uiEntry || ext.disabled || regsRef.current.has(ext.name)) return
    const extRegs: ExtRegs = { commands: [], rowActions: new Map(), tabs: [], info: [], beforeSend: [], mentions: [] }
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
          tabs: {
            add: (id, def) => { extRegs.tabs.push({ id, ...def }) },
          },
          info: {
            add: (id, def) => { extRegs.info.push({ id, ...def }) },
          },
          beforeSend: {
            add: (fn) => { extRegs.beforeSend.push(fn) },
          },
          composer: {
            addMention: (id, def) => { extRegs.mentions.push({ id, ...def }) },
          },
          mcpServers: {
            add: (id, def) => { void api.addMcpServer(id, def).catch(() => {}) },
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
    <ExtensionsContext.Provider value={{ commands: merged.commands, rowActions: merged.rowActions, tabs: merged.tabs, infoSections: merged.infoSections, beforeSend: merged.beforeSend, mentions: merged.mentions, crashed, safeMode, disableExtension }}>
      {children}
    </ExtensionsContext.Provider>
  )
}
