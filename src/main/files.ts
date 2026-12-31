import { exec } from 'node:child_process'
import { extname } from 'node:path'
import { readFile, watch, writeFile } from 'node:fs'
import type { BrowserWindow, IpcMain } from 'electron'

const LANGUAGE_MAP: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  json: 'json', jsonc: 'json',
  css: 'css', scss: 'scss', less: 'less',
  html: 'html', htm: 'html', xml: 'xml', svg: 'xml',
  md: 'markdown', mdx: 'markdown',
  py: 'python', rs: 'rust', go: 'go',
  sh: 'shell', bash: 'shell', zsh: 'shell', fish: 'shell',
  yaml: 'yaml', yml: 'yaml', toml: 'toml',
  c: 'c', cpp: 'cpp', cc: 'cpp', h: 'cpp', cs: 'csharp',
  java: 'java', kt: 'kotlin', swift: 'swift',
  rb: 'ruby', php: 'php', r: 'r', sql: 'sql',
  tf: 'hcl',
}

function languageFor(path: string): string {
  const ext = extname(path).replace('.', '').toLowerCase()
  return LANGUAGE_MAP[ext] ?? 'plaintext'
}

let activeWatcher: ReturnType<typeof watch> | null = null

export function registerFileHandlers(ipcMain: IpcMain, getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('editor:read', async (_event, path: unknown) => {
    if (typeof path !== 'string') return { error: 'Invalid path' }
    return new Promise<{ content?: string; language?: string; error?: string }>((resolve) => {
      readFile(path, 'utf8', (err, content) => {
        if (err) resolve({ error: err.message })
        else resolve({ content, language: languageFor(path) })
      })
    })
  })

  ipcMain.handle('editor:write', async (_event, path: unknown, content: unknown) => {
    if (typeof path !== 'string' || typeof content !== 'string') return { error: 'Invalid args' }
    return new Promise<{ ok?: boolean; error?: string }>((resolve) => {
      writeFile(path, content, 'utf8', (err) => {
        if (err) resolve({ error: err.message })
        else resolve({ ok: true })
      })
    })
  })

  ipcMain.handle('editor:watch', (_event, path: unknown) => {
    if (activeWatcher) { activeWatcher.close(); activeWatcher = null }
    if (typeof path !== 'string') return
    try {
      activeWatcher = watch(path, () => {
        const win = getWindow()
        if (win && !win.isDestroyed()) win.webContents.send('editor:changed', path)
      })
    } catch {
      // File not found — nothing to watch
    }
  })

  ipcMain.handle('editor:listFiles', async (_event, folder: unknown) => {
    if (typeof folder !== 'string') return { files: [] }
    return new Promise<{ files: string[] }>((resolve) => {
      exec('git ls-files', { cwd: folder, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
        if (err) {
          exec(
            'find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/out/*"',
            { cwd: folder, maxBuffer: 2 * 1024 * 1024 },
            (err2, stdout2) => {
              resolve(err2 ? { files: [] } : { files: stdout2.trim().split('\n').filter(Boolean) })
            },
          )
        } else {
          resolve({ files: stdout.trim().split('\n').filter(Boolean) })
        }
      })
    })
  })
}
