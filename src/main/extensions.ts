import { app, protocol, shell } from 'electron'
import type { IpcMain } from 'electron'
import { execFile } from 'node:child_process'
import { watch } from 'node:fs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mcpServerConfig, readMcpServers, writeMcpServers, type McpServers } from './mcp'

export interface ExtStatus {
  name: string
  folder: string
  disabled: boolean
  error?: string
  /** planflow-ext:// URL for the renderer to import */
  uiEntry?: string
}

interface ExtManifest {
  name?: unknown
  apiVersion?: unknown
  entry?: { main?: unknown; ui?: unknown }
}

export interface PlanFlowMain {
  handle(id: string, fn: (...args: unknown[]) => unknown): void
  git(args: string[]): Promise<string>
}

type Handler = (...args: unknown[]) => unknown

function runGit(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd }, (err, stdout) => {
      if (err) reject(err)
      else resolve(stdout)
    })
  })
}

const CURRENT_API_VERSION = '1'

export function loadExtensions(ipcMain: IpcMain, root: string, safe: boolean): void {
  const extDir = join(root, 'extensions')
  const handlers = new Map<string, Map<string, Handler>>()
  const statuses: ExtStatus[] = []
  let windows: Electron.WebContents[] = []
  const watchers: Array<ReturnType<typeof watch>> = []

  function broadcast(channel: string, ...args: unknown[]): void {
    windows = windows.filter((wc) => !wc.isDestroyed())
    for (const wc of windows) wc.send(channel, ...args)
  }

  ipcMain.handle('extensions:list', () => ({ statuses, safe }))

  ipcMain.handle('ext:call', (_event, extName: unknown, id: unknown, ...args: unknown[]) => {
    const fn = handlers.get(String(extName))?.get(String(id))
    if (!fn) throw new Error(`no handler: ${String(extName)}:${String(id)}`)
    return fn(...args)
  })

  ipcMain.handle('extension:disable', (_event, name: unknown) => {
    const idx = statuses.findIndex((s) => s.name === String(name))
    if (idx >= 0) {
      const existing = statuses[idx]
      if (existing) {
        statuses[idx] = { ...existing, disabled: true }
        handlers.delete(String(name))
        broadcast('extensions:changed', statuses)
      }
    }
  })

  ipcMain.handle('extensions:open-folder', async () => {
    await shell.openPath(extDir)
  })

  /** MCP servers registered by extensions, kept where the agents' daemon reads them. */
  const mcpServers: McpServers = readMcpServers(root)
  ipcMain.handle('mcpServers:add', (_event, id: unknown, config: unknown) => {
    const server = mcpServerConfig(config)
    mcpServers[String(id)] = server
    writeMcpServers(root, mcpServers)
  })
  ipcMain.handle('mcpServers:list', () => ({ ...mcpServers }))

  const onRegister = (event: Electron.IpcMainEvent): void => {
    windows = windows.filter((wc) => !wc.isDestroyed())
    if (!windows.includes(event.sender)) {
      windows.push(event.sender)
      event.sender.once('destroyed', () => { windows = windows.filter((wc) => wc !== event.sender) })
    }
  }
  ipcMain.on('extensions:register-window', onRegister)

  if (safe) return

  async function loadMainEntry(extName: string, folder: string, mainFile: string): Promise<void> {
    const url = pathToFileURL(join(folder, mainFile)).href
    const mod = await import(/* @vite-ignore */ url) as { default?: (api: PlanFlowMain) => void }
    if (typeof mod.default !== 'function') return
    const extMap = new Map<string, Handler>()
    handlers.set(extName, extMap)
    mod.default({
      handle(id, fn) { extMap.set(id, fn) },
      git: (args) => runGit(args, join(root, 'workspace')),
    })
  }

  async function loadExt(folderName: string): Promise<ExtStatus> {
    const folder = join(extDir, folderName)
    try {
      const manifest = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8')) as ExtManifest
      const { name, apiVersion, entry = {} } = manifest
      if (typeof name !== 'string' || typeof apiVersion !== 'string') {
        throw new Error('manifest must have name and apiVersion strings')
      }
      if (apiVersion !== CURRENT_API_VERSION) {
        throw new Error(`apiVersion ${apiVersion} is not supported (need ${CURRENT_API_VERSION})`)
      }
      const mainFile = typeof entry.main === 'string' ? entry.main : 'main.js'
      const uiFile = typeof entry.ui === 'string' ? entry.ui : undefined

      try {
        await loadMainEntry(name, folder, mainFile)
      } catch (err) {
        if (typeof entry.main === 'string') throw err
        // main entry not explicitly declared — silently skip if missing
      }

      return {
        name, folder, disabled: false,
        uiEntry: uiFile ? `planflow-ext://${name}/${uiFile}` : undefined,
      }
    } catch (error) {
      return {
        name: folderName, folder, disabled: true,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async function reload(folderName: string): Promise<void> {
    const folder = join(extDir, folderName)
    const idx = statuses.findIndex((s) => s.folder === folder)
    if (idx >= 0) handlers.delete(statuses[idx]!.name)
    const updated = await loadExt(folderName)
    if (idx >= 0) statuses[idx] = updated
    else statuses.push(updated)
    broadcast('extensions:changed', statuses)
    broadcast('extension:reload', updated.name)
  }

  void (async () => {
    try {
      await mkdir(extDir, { recursive: true })
      const entries = await readdir(extDir, { withFileTypes: true })
      await Promise.all(entries
        .filter((e) => e.isDirectory())
        .map(async (e) => {
          statuses.push(await loadExt(e.name))
          try {
            watchers.push(watch(join(extDir, e.name), { recursive: true }, () => void reload(e.name)))
          } catch {}
        }),
      )
    } catch {}
  })()

  void app.whenReady().then(() => {
    try {
      protocol.handle('planflow-ext', async (request) => {
        const url = new URL(request.url)
        const extName = url.hostname
        const relPath = decodeURIComponent(url.pathname.slice(1))
        const target = join(extDir, extName, relPath)
        if (!target.startsWith(extDir + '/') && target !== extDir) {
          return new Response('', { status: 403 })
        }
        try {
          return new Response(await readFile(target), {
            headers: { 'content-type': 'application/javascript' },
          })
        } catch {
          return new Response('', { status: 404 })
        }
      })
    } catch {}
  })
}
