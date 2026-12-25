/** The extension API, as an extension sees it. Views and more points arrive as something needs them. */
import type { Item, ThreadInfo } from './thread'

export const API_VERSION = 1

/** The thread on screen, as it was when a command was run. */
export interface ThreadSnapshot { id: string; title: string; folder: string | null; items: Item[] }

export interface Command {
  id: string
  title: string
  /** With mod (⌘): "mod+shift+h". A key the app or another extension has is not given. */
  key?: string
  run: (context: { thread: ThreadSnapshot | null }) => unknown
}

export interface RowAction {
  id: string
  title: string
  /** One plain character, heard only while the row has focus. */
  key?: string
  run: (row: ThreadInfo) => unknown
}

/** What `ui.tsx` is activated with. */
export interface PlanFlow {
  commands: { add: (command: Command) => void }
  rowActions: { add: (point: 'thread', action: RowAction) => void }
  /** Calls a handler this extension's `main.ts` registered. */
  main: { call: (name: string, ...args: unknown[]) => Promise<any> }
}

/** What `main.ts` is activated with, in a process of the extension's own. */
export interface PlanFlowMain {
  handle: (name: string, handler: (...args: any[]) => unknown) => void
}

export interface ExtensionInfo {
  /** The folder it is in. */
  name: string
  /** Changes whenever its files do. */
  version: number
  /** Where its built UI is, if it has one that can run. */
  url: string | null
  disabled: boolean
  error: string | null
}

export interface ExtensionsState {
  /** Started with none loaded. */
  safe: boolean
  list: ExtensionInfo[]
}
