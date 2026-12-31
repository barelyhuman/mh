import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api } from '../shared/api'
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
  prompt: (text) => ipcRenderer.invoke('prompt:send', text),
  sideChat: (segments) => ipcRenderer.invoke('thread:sidechat', segments),
  stop: () => ipcRenderer.invoke('turn:stop'),
  answer: (id, option) => ipcRenderer.invoke('permission:answer', id, option),
  setMode: (mode) => ipcRenderer.invoke('mode:set', mode),
  setOption: (kind, value) => ipcRenderer.invoke('option:set', kind, value),
  sidePrompt: (text) => ipcRenderer.invoke('sidechat:prompt', text),
  sideStop: () => ipcRenderer.invoke('sidechat:stop'),
  sideAnswer: (id, option) => ipcRenderer.invoke('sidechat:answer', id, option),
  sideSetMode: (mode) => ipcRenderer.invoke('sidechat:mode', mode),
  sideSetOption: (kind, value) => ipcRenderer.invoke('sidechat:option', kind, value),
  closeSideChat: () => ipcRenderer.invoke('sidechat:close'),
}

contextBridge.exposeInMainWorld('planflow', api)
