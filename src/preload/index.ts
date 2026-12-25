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
  newThread: (agent) => ipcRenderer.invoke('thread:new', agent),
  removeThread: (id) => ipcRenderer.invoke('thread:remove', id),
  prompt: (text) => ipcRenderer.invoke('prompt:send', text),
  stop: () => ipcRenderer.invoke('turn:stop'),
  answer: (id, option) => ipcRenderer.invoke('permission:answer', id, option),
  setMode: (mode) => ipcRenderer.invoke('mode:set', mode),
  setOption: (kind, value) => ipcRenderer.invoke('option:set', kind, value),
}

contextBridge.exposeInMainWorld('planflow', api)
