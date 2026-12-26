import type { ExtensionsState } from './extension'
import type { AgentName, AppState, OptionKind } from './thread'

export interface Api {
  getState(): Promise<AppState>
  onState(listener: (state: AppState) => void): () => void
  /** Both return why the folder could not be opened, or null. */
  openWorkspace(path: string): Promise<string | null>
  browse(): Promise<string | null>
  openThread(id: string): Promise<void>
  /** In the current workspace unless another is named. */
  newThread(agent?: AgentName, workspace?: string): Promise<void>
  removeThread(id: string): Promise<void>
  restoreThread(): Promise<void>
  /** Opens the right-click menu of a thread; what is chosen arrives as a command. */
  threadMenu(id: string): Promise<void>
  /** Commands chosen from a native menu. */
  onCommand(listener: (id: string, byKey: boolean) => void): () => void
  removeWorkspace(path: string): Promise<void>
  /** Stops the background daemon and every agent in it, then starts afresh. */
  restartAgents(): Promise<void>
  getExtensions(): Promise<ExtensionsState>
  onExtensions(listener: (state: ExtensionsState) => void): () => void
  /** A call from an extension's UI to its own Node side. */
  callExtension(name: string, version: number, handler: string, args: unknown[]): Promise<unknown>
  setExtensionDisabled(name: string, disabled: boolean): Promise<void>
  onExtensionEvent(listener: (name: string, version: number, event: string, args: unknown[]) => void): () => void
  closeWindow(): Promise<void>
  prompt(text: string): Promise<void>
  stop(): Promise<void>
  answer(permissionId: string, optionId: string): Promise<void>
  setMode(mode: string): Promise<void>
  /** Returns why it could not switch, or null. */
  setOption(kind: OptionKind, value: string): Promise<string | null>
}
