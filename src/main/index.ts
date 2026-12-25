import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, screen, shell } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agentCommands } from './agent'
import { Store } from './store'
import { enabled, menuTemplate } from './menu'
import { Threads } from './threads'
import { background, saveBounds, savedBounds, textMenu } from './window'
import { AGENTS, type AgentName, type AppState } from '../shared/thread'

if (process.env['PLANFLOW_USER_DATA']) app.setPath('userData', process.env['PLANFLOW_USER_DATA'])

let window: BrowserWindow | null = null
let pending: NodeJS.Timeout | null = null

/** Streaming produces many small updates; send at most one per frame. */
function publish(): void {
  pending ??= setTimeout(() => {
    pending = null
    const state: AppState = threads.state()
    if (window && !window.isDestroyed()) window.webContents.send('state', state)
    for (const [id, on] of Object.entries(enabled(state))) {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id)
      if (item) item.enabled = on
    }
  }, 16)
}

const root = process.env['PLANFLOW_HOME'] || join(homedir(), '.planflow')
const store = new Store(root)
const threads = new Threads(store, agentCommands(process.env, process.execPath), root, publish)

const boundsFile = join(root, 'window.json')

/** Chosen while there was no window; delivered once the new one is listening. */
let held: string | null = null

/** From the menu bar, which on macOS outlives the window. */
function send(command: string, byKey = false): void {
  if (window && !window.isDestroyed()) return window.webContents.send('command', command, byKey)
  held = command
  createWindow()
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1100, height: 720, minWidth: 820, minHeight: 480,
    ...savedBounds(boundsFile, screen.getAllDisplays().map((d) => d.workArea)),
    // Painted before the page is, so a dark launch does not flash white.
    backgroundColor: background(nativeTheme.shouldUseDarkColors),
    titleBarStyle: 'hiddenInset',
    // Centred in the 48px header, in line with the sidebar button and the title.
    trafficLightPosition: { x: 12, y: 17 },
    webPreferences: {
      preload: fileURLToPath(new URL('../preload/index.cjs', import.meta.url)),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  })
  const opened = window
  opened.on('close', () => saveBounds(boundsFile, opened.getNormalBounds()))
  opened.webContents.on('context-menu', (_event, params) => {
    const items = textMenu(params, (url) => clipboard.writeText(url))
    if (items.length) Menu.buildFromTemplate(items).popup({ window: opened })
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

ipcMain.handle('state:get', (event) => {
  // The page asks for state as it starts listening.
  const command = held
  held = null
  if (command) setImmediate(() => event.sender.send('command', command, false))
  return threads.state()
})
ipcMain.handle('workspace:open', (_event, path: unknown) => threads.openWorkspace(String(path)))
ipcMain.handle('workspace:browse', async () => {
  const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'] })
  return result.filePaths[0] ? threads.openWorkspace(result.filePaths[0]) : null
})
ipcMain.handle('workspace:remove', (_event, path: unknown) => threads.removeWorkspace(String(path)))
ipcMain.handle('thread:open', (_event, id: unknown) => threads.openThread(String(id)))
ipcMain.handle('thread:new', (_event, agent: unknown) => threads.newThread(Object.hasOwn(AGENTS, String(agent)) ? agent as AgentName : undefined))
ipcMain.handle('thread:remove', (_event, id: unknown) => threads.removeThread(String(id)))
ipcMain.handle('thread:restore', () => threads.restoreThread())
ipcMain.handle('thread:menu', (event, id: unknown) => {
  Menu.buildFromTemplate([
    { id: 'row.open', label: 'Open Thread', click: () => send(`thread.open:${String(id)}`) },
    { type: 'separator' },
    { id: 'row.delete', label: 'Delete Thread…', click: () => send(`thread.delete:${String(id)}`) },
  ]).popup({ window: BrowserWindow.fromWebContents(event.sender) ?? undefined })
})
ipcMain.handle('prompt:send', (_event, text: unknown) => { if (typeof text === 'string') void threads.active?.prompt(text) })
ipcMain.handle('turn:stop', () => threads.active?.stop())
ipcMain.handle('permission:answer', (_event, id: unknown, option: unknown) => threads.active?.answer(String(id), String(option)))
ipcMain.handle('mode:set', (_event, mode: unknown) => threads.active?.setMode(String(mode)))
ipcMain.handle('option:set', (_event, kind: unknown, value: unknown) => (kind === 'model' || kind === 'thinking' ? threads.setOption(kind, String(value)) : null))

void app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(send, !app.isPackaged)))
  nativeTheme.on('updated', () => {
    if (window && !window.isDestroyed()) window.setBackgroundColor(background(nativeTheme.shouldUseDarkColors))
  })
  createWindow()
  void threads.start()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || process.env['PLANFLOW_USER_DATA']) app.quit() })
app.on('will-quit', () => {
  threads.dispose()
  store.close()
})
