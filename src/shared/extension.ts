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

/** A view in the middle of the window, one per thread that has it open. */
export interface Tab {
  id: string
  title: string
  /** Opens it, or goes to it. With mod, like a command's. */
  key?: string
  /** Fills the element. What it returns is called as the tab closes. */
  mount: (element: HTMLElement, context: { thread: { id: string; folder: string } }) => unknown
}

/** What `ui.tsx` is activated with. */
export interface PlanFlow {
  commands: { add: (command: Command) => void }
  rowActions: { add: (point: 'thread', action: RowAction) => void }
  tabs: { add: (tab: Tab) => void }
  main: {
    /** Calls a handler this extension's `main.ts` registered. */
    call: (name: string, ...args: unknown[]) => Promise<any>
    /** Hears what `main.ts` emits. Returns how to stop. */
    on: (name: string, listener: (...args: any[]) => void) => () => void
  }
}

/** What `main.ts` is activated with, in a process of the extension's own. */
export interface PlanFlowMain {
  handle: (name: string, handler: (...args: any[]) => unknown) => void
  /** Tells `ui.tsx` something it did not ask for. */
  emit: (name: string, ...args: unknown[]) => void
  /** Loads a package the app ships with, such as one with native code. */
  require: (name: string) => any
  /** Where such a package keeps a file. */
  resolve: (name: string) => string
}

export interface ExtensionInfo {
  /** The folder it is in. */
  name: string
  /** Ships with the app: its keys are given out first. */
  bundled?: boolean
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
