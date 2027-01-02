import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, protocol, screen, shell } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from './client'
import { loadExtensions } from './extensions'
import { registerFileHandlers } from './files'
import terminalMain from '../../resources/extensions/terminal/main'
import { daemonId, spawnDaemon } from './launch'
import { enabled, menuTemplate } from './menu'
import { socketPath } from './protocol'
import { background, saveBounds, savedBounds, textMenu } from './window'
import { initialApp, type AppState } from '../shared/thread'

if (process.env['PLANFLOW_USER_DATA']) app.setPath('userData', process.env['PLANFLOW_USER_DATA'])

protocol.registerSchemesAsPrivileged([
  { scheme: 'planflow-ext', privileges: { secure: true, standard: true, supportFetchAPI: true } },
])

let window: BrowserWindow | null = null

const root = process.env['PLANFLOW_HOME'] || join(homedir(), '.planflow')
const safeMode = process.argv.includes('--safe-mode')
// The built-in bundled extensions, activated with the same API as folder ones.
loadExtensions(ipcMain, root, safeMode, [{ name: 'terminal', activate: terminalMain }])
registerFileHandlers(ipcMain, () => window)

function publish(state: AppState): void {
  if (window && !window.isDestroyed()) window.webContents.send('state', state)
  for (const [id, on] of Object.entries(enabled(state))) {
    const item = Menu.getApplicationMenu()?.getMenuItemById(id)
    if (item) item.enabled = on
  }
}

// The agents live in a daemon of their own, which carries on when the app quits.
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url))
const script = here('./daemon.js')
const id = daemonId(process.env, [here('.'), here('../../resources/pi')])
const daemon = new Client({
  socket: socketPath(root),
  id,
  spawn: () => spawnDaemon(process.execPath, script, root, id, process.env),
  onState: publish,
})
const connected = daemon.start()
// Not awaited by the window: a thread shows as starting until its agent is ready.
let quitting = false
connected.then(() => daemon.call('attach')).catch((error: unknown) => {
  // Quitting cuts the call off, and a dialog then would stop the app from closing.
  if (!quitting) dialog.showErrorBox('Plan Flow', String(error))
})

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

ipcMain.handle('state:get', async (event) => {
  // The page asks for state as it starts listening.
  const command = held
  held = null
  if (command) setImmediate(() => event.sender.send('command', command, false))
  await connected.catch(() => {})
  return daemon.call('state').catch(() => initialApp)
})
ipcMain.handle('workspace:open', (_event, path: unknown) => daemon.call('openWorkspace', path))
ipcMain.handle('workspace:browse', async () => {
  const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'] })
  return result.filePaths[0] ? daemon.call('openWorkspace', result.filePaths[0]) : null
})
/** Requests the daemon answers as they are. */
const forwarded = {
  'workspace:remove': 'removeWorkspace', 'thread:open': 'openThread', 'thread:new': 'newThread', 'thread:remove': 'removeThread',
  'thread:restore': 'restoreThread', 'thread:sidechat': 'sideChat', 'prompt:send': 'prompt', 'turn:stop': 'stop', 'permission:answer': 'answer', 'mode:set': 'setMode',
  'option:set': 'setOption', 'sidechat:prompt': 'sidePrompt', 'sidechat:stop': 'sideStop', 'sidechat:answer': 'sideAnswer',
  'sidechat:mode': 'sideSetMode', 'sidechat:option': 'sideSetOption', 'sidechat:close': 'closeSideChat',
}
for (const [channel, method] of Object.entries(forwarded)) ipcMain.handle(channel, (_event, ...args: unknown[]) => daemon.call(method, ...args))
ipcMain.handle('agents:restart', () => daemon.restart())
ipcMain.handle('thread:menu', (event, id: unknown) => {
  Menu.buildFromTemplate([
    { id: 'row.open', label: 'Open Thread', click: () => send(`thread.open:${String(id)}`) },
    { type: 'separator' },
    { id: 'row.delete', label: 'Delete Thread…', click: () => send(`thread.delete:${String(id)}`) },
  ]).popup({ window: BrowserWindow.fromWebContents(event.sender) ?? undefined })
})
void app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(send, !app.isPackaged)))
  nativeTheme.on('updated', () => {
    if (window && !window.isDestroyed()) window.setBackgroundColor(background(nativeTheme.shouldUseDarkColors))
  })
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || process.env['PLANFLOW_USER_DATA']) app.quit() })
// Only the connection: agents and running turns carry on.
app.on('before-quit', () => { quitting = true })
app.on('will-quit', () => daemon.close())
