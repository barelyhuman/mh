import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, protocol, screen, session, shell, utilityProcess } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildExtension } from './build-extension'
import { Client } from './client'
import { Extensions, SCHEME, type Child } from './extensions'
import { daemonId, spawnDaemon } from './launch'
import { enabled, menuTemplate } from './menu'
import { socketPath } from './protocol'
import { background, permitted, safeMode, saveBounds, savedBounds, textMenu } from './window'
import { initialApp, type AppState } from '../shared/thread'

if (process.env['PLANFLOW_USER_DATA']) app.setPath('userData', process.env['PLANFLOW_USER_DATA'])

let window: BrowserWindow | null = null

const root = process.env['PLANFLOW_HOME'] || join(homedir(), '.planflow')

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

function fork(name: string): Child {
  const child = utilityProcess.fork(here('./extension-host.js'), [], { serviceName: `Plan Flow extension ${name}`, stdio: 'inherit' })
  return {
    post: (message) => child.postMessage(message),
    onMessage: (listener) => void child.on('message', listener),
    onExit: (listener) => void child.on('exit', listener),
    kill: () => void child.kill(),
  }
}

// Extension UI is served from the build cache, and from nowhere else.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])
let extensions: Extensions | null = null

async function startExtensions(): Promise<void> {
  extensions = new Extensions({
    dir: join(root, 'extensions'), bundled: here('../../resources/extensions'), app: here('../..'), cache: join(root, 'cache', 'extensions'), settings: join(root, 'extensions.json'),
    safe: await safeMode(process.argv, process.platform), build: buildExtension, fork,
    onChange: (state) => { if (window && !window.isDestroyed()) window.webContents.send('extensions', state) },
    onEvent: (name, version, event, args) => {
      if (window && !window.isDestroyed()) window.webContents.send('extensions:event', name, version, event, args)
    },
  })
  await extensions.start()
}

const boundsFile = join(root, 'window.json')

/** Chosen while there was no window; delivered once the new one is listening. */
let held: string | null = null

/** From the menu bar, which on macOS outlives the window. */
function send(command: string, byKey = false): void {
  if (window && !window.isDestroyed()) return window.webContents.send('command', command, byKey)
  // Nothing is left to close, and opening a window to do it would be absurd.
  if (command === 'close') return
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
  // What a page had running in an extension ends with the page.
  opened.on('closed', () => void extensions?.reload())
  let loaded = false
  opened.webContents.on('did-finish-load', () => {
    if (loaded) void extensions?.reload()
    loaded = true
  })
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
  'thread:restore': 'restoreThread', 'prompt:send': 'prompt', 'turn:stop': 'stop', 'permission:answer': 'answer', 'mode:set': 'setMode',
  'option:set': 'setOption',
}
for (const [channel, method] of Object.entries(forwarded)) ipcMain.handle(channel, (_event, ...args: unknown[]) => daemon.call(method, ...args))
ipcMain.handle('window:close', (event) => BrowserWindow.fromWebContents(event.sender)?.close())
ipcMain.handle('agents:restart', () => daemon.restart())
ipcMain.handle('extensions:get', () => extensions?.state() ?? { safe: false, list: [] })
ipcMain.handle('extensions:call', (_event, name: unknown, version: unknown, handler: unknown, args: unknown) => {
  if (!extensions) throw new Error('Extensions are still loading.')
  return extensions.call(String(name), Number(version), String(handler), Array.isArray(args) ? args : [])
})
ipcMain.handle('extensions:disable', (_event, name: unknown, disabled: unknown) => extensions?.setDisabled(String(name), Boolean(disabled)))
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
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => done(permitted(permission)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => permitted(permission))
  protocol.handle(SCHEME, async (request) => {
    const file = extensions?.file(new URL(request.url).pathname)
    if (!file) return new Response(null, { status: 404 })
    const response = await net.fetch(pathToFileURL(file).href)
    return new Response(response.body, { headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' } })
  })
  createWindow()
  startExtensions().catch((error: unknown) => console.error('Extensions did not load:', error))
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || process.env['PLANFLOW_USER_DATA']) app.quit() })
// Only the connection: agents and running turns carry on.
app.on('before-quit', () => { quitting = true })
app.on('will-quit', () => {
  daemon.close()
  extensions?.dispose()
})
