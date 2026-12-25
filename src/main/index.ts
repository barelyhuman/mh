import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agentCommands } from './agent'
import { Store } from './store'
import { Threads } from './threads'
import { AGENTS, type AgentName, type AppState } from '../shared/thread'

if (process.env['PLANFLOW_USER_DATA']) app.setPath('userData', process.env['PLANFLOW_USER_DATA'])

let window: BrowserWindow | null = null
let pending: NodeJS.Timeout | null = null

/** Streaming produces many small updates; send at most one per frame. */
function publish(): void {
  pending ??= setTimeout(() => {
    pending = null
    if (window && !window.isDestroyed()) window.webContents.send('state', threads.state() satisfies AppState)
  }, 16)
}

const root = process.env['PLANFLOW_HOME'] || join(homedir(), '.planflow')
const store = new Store(root)
const threads = new Threads(store, agentCommands(process.env, process.execPath), root, publish)

function createWindow(): void {
  window = new BrowserWindow({
    width: 1100, height: 720, minWidth: 820, minHeight: 480,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: fileURLToPath(new URL('../preload/index.cjs', import.meta.url)),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  })
  const external = (url: string): void => { if (/^https?:/.test(url)) void shell.openExternal(url) }
  window.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' } })
  window.webContents.on('will-navigate', (event, url) => {
    if (url === window?.webContents.getURL()) return
    event.preventDefault()
    external(url)
  })
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) void window.loadURL(dev)
  else void window.loadFile(fileURLToPath(new URL('../renderer/index.html', import.meta.url)))
}

ipcMain.handle('state:get', () => threads.state())
ipcMain.handle('workspace:open', (_event, path: unknown) => threads.openWorkspace(String(path)))
ipcMain.handle('workspace:browse', async () => {
  const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'] })
  return result.filePaths[0] ? threads.openWorkspace(result.filePaths[0]) : null
})
ipcMain.handle('workspace:remove', (_event, path: unknown) => threads.removeWorkspace(String(path)))
ipcMain.handle('thread:open', (_event, id: unknown) => threads.openThread(String(id)))
ipcMain.handle('thread:new', (_event, agent: unknown) => threads.newThread(Object.hasOwn(AGENTS, String(agent)) ? agent as AgentName : undefined))
ipcMain.handle('thread:remove', (_event, id: unknown) => threads.removeThread(String(id)))
ipcMain.handle('prompt:send', (_event, text: unknown) => { if (typeof text === 'string') void threads.active?.prompt(text) })
ipcMain.handle('turn:stop', () => threads.active?.stop())
ipcMain.handle('permission:answer', (_event, id: unknown, option: unknown) => threads.active?.answer(String(id), String(option)))
ipcMain.handle('mode:set', (_event, mode: unknown) => threads.active?.setMode(String(mode)))
ipcMain.handle('option:set', (_event, kind: unknown, value: unknown) => (kind === 'model' || kind === 'thinking' ? threads.setOption(kind, String(value)) : null))

void app.whenReady().then(() => {
  createWindow()
  void threads.start()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || process.env['PLANFLOW_USER_DATA']) app.quit() })
app.on('will-quit', () => {
  threads.dispose()
  store.close()
})
