import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api } from '../shared/api'
import type { ExtensionsState } from '../shared/extension'
import type { AppState } from '../shared/thread'

const api: Api = {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (listener) => {
    const handle = (_event: IpcRendererEvent, state: AppState): void => listener(state)
    ipcRenderer.on('state', handle)
    return () => ipcRenderer.removeListener('state', handle)
  },
  openWorkspace: (path) => ipcRenderer.invoke('workspace:open', path),
  browse: () => ipcRenderer.invoke('workspace:browse'),
  removeWorkspace: (path) => ipcRenderer.invoke('workspace:remove', path),
  openThread: (id) => ipcRenderer.invoke('thread:open', id),
  newThread: (agent, workspace) => ipcRenderer.invoke('thread:new', agent, workspace),
  removeThread: (id) => ipcRenderer.invoke('thread:remove', id),
  restoreThread: () => ipcRenderer.invoke('thread:restore'),
  threadMenu: (id) => ipcRenderer.invoke('thread:menu', id),
  onCommand: (listener) => {
    const handle = (_event: IpcRendererEvent, id: string, byKey: boolean): void => listener(id, byKey)
    ipcRenderer.on('command', handle)
    return () => ipcRenderer.removeListener('command', handle)
  },
  restartAgents: () => ipcRenderer.invoke('agents:restart'),
  getExtensions: () => ipcRenderer.invoke('extensions:get'),
  onExtensions: (listener) => {
    const handle = (_event: IpcRendererEvent, state: ExtensionsState): void => listener(state)
    ipcRenderer.on('extensions', handle)
    return () => ipcRenderer.removeListener('extensions', handle)
  },
  callExtension: (name, version, handler, args) => ipcRenderer.invoke('extensions:call', name, version, handler, args),
  setExtensionDisabled: (name, disabled) => ipcRenderer.invoke('extensions:disable', name, disabled),
  onExtensionEvent: (listener) => {
    const handle = (_event: IpcRendererEvent, name: string, version: number, event: string, args: unknown[]): void => listener(name, version, event, args)
    ipcRenderer.on('extensions:event', handle)
    return () => ipcRenderer.removeListener('extensions:event', handle)
  },
  closeWindow: () => ipcRenderer.invoke('window:close'),
  prompt: (text) => ipcRenderer.invoke('prompt:send', text),
  stop: () => ipcRenderer.invoke('turn:stop'),
  answer: (id, option) => ipcRenderer.invoke('permission:answer', id, option),
  setMode: (mode) => ipcRenderer.invoke('mode:set', mode),
  setOption: (kind, value) => ipcRenderer.invoke('option:set', kind, value),
}

contextBridge.exposeInMainWorld('planflow', api)
