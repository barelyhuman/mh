import type { AgentName, AppState, ContextSegment, OptionKind } from './thread'
import type { McpServerConfig, McpServers } from '../main/mcp'

export interface DiffFile {
  path: string
  status: string
  before: string
  after: string
  language: string
}

export interface BranchInfo {
  branch: string
  ahead: number
  behind: number
}

export interface ExtInfo {
  name: string
  folder: string
  disabled: boolean
  error?: string
  uiEntry?: string
}

export interface ExtListResult {
  statuses: ExtInfo[]
  safe: boolean
}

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
  prompt(text: string): Promise<void>
  /** Moves the selected part of the active thread into its side chat. */
  sideChat(segments: ContextSegment[]): Promise<void>
  stop(): Promise<void>
  answer(permissionId: string, optionId: string): Promise<void>
  setMode(mode: string): Promise<void>
  /** Returns why it could not switch, or null. */
  setOption(kind: OptionKind, value: string): Promise<string | null>
  sidePrompt(text: string): Promise<void>
  sideStop(): Promise<void>
  sideAnswer(permissionId: string, optionId: string): Promise<void>
  sideSetMode(mode: string): Promise<void>
  sideSetOption(kind: OptionKind, value: string): Promise<string | null>
  closeSideChat(): Promise<void>
  getExtensions(): Promise<ExtListResult>
  onExtensionsChange(listener: (statuses: ExtInfo[]) => void): () => void
  onExtensionReload(listener: (name: string) => void): () => void
  disableExtension(name: string): Promise<void>
  callExtension(extName: string, id: string, ...args: unknown[]): Promise<unknown>
  openExtensionsFolder(): Promise<void>
  /** Registers an MCP server an agent is started with, overwriting one with the same id. */
  addMcpServer(id: string, config: McpServerConfig): Promise<void>
  /** The MCP servers an extension registered, by id. */
  listMcpServers(): Promise<McpServers>
  editorRead(path: string): Promise<{ content?: string; language?: string; error?: string }>
  editorWrite(path: string, content: string): Promise<{ ok?: boolean; error?: string }>
  editorWatch(path: string): Promise<void>
  onEditorChanged(listener: (path: string) => void): () => void
  editorListFiles(folder: string): Promise<{ files: string[] }>
  reviewDiff(folder: string): Promise<DiffFile[]>
  branchInfo(folder: string): Promise<BranchInfo>
}
