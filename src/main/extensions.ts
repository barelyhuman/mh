import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { API_VERSION, type ExtensionInfo, type ExtensionsState } from '../shared/extension'
import type { FromHost, ToHost } from './host'

export const SCHEME = 'planflow-ext'

/** An extension's process, as the loader uses it. */
export interface Child {
  post: (message: ToHost) => void
  onMessage: (listener: (message: FromHost) => void) => void
  onExit: (listener: (code: number) => void) => void
  kill: () => void
}

export interface ExtensionsOptions {
  /** The folder of extensions, one folder each. */
  dir: string
  /** The ones that ship with the app. One of these wins over a folder of the same name. */
  bundled?: string
  /** The app's own folder, whose packages a Node side may load. */
  app: string
  onEvent?: (name: string, version: number, event: string, args: unknown[]) => void
  /** Where built bundles go. Emptied on start. */
  cache: string
  /** Remembers which are disabled. */
  settings: string
  safe: boolean
  build: (input: string, output: string, platform: 'browser' | 'node') => Promise<void>
  fork: (name: string) => Child
  onChange: (state: ExtensionsState) => void
  /** How long a Node side may take to activate. */
  patience?: number
}

interface Waiting { resolve: (value: unknown) => void; reject: (error: Error) => void }

/** A running Node side. */
interface Host {
  child: Child
  waiting: Map<number, Waiting>
  gone: boolean
}

interface Loaded extends ExtensionInfo {
  folder: string
  signature: string
  host: Host | null
}

const said = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Differs when anything in the folder does. */
function signatureOf(folder: string): string {
  const hash = createHash('sha256')
  const walk = (path: string): void => {
    for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const at = join(path, entry.name)
      if (entry.isDirectory()) walk(at)
      else if (entry.isFile()) hash.update(`${at}\0${statSync(at).size}\0`).update(readFileSync(at))
    }
  }
  walk(folder)
  return hash.digest('hex')
}

/** Loads what is in the extensions folder, and keeps it in step with the files. */
export class Extensions {
  private loaded = new Map<string, Loaded>()
  private queue: Promise<void> = Promise.resolve()
  private watchers: FSWatcher[] = []
  private timer: NodeJS.Timeout | null = null
  private versions = 0
  private requests = 0

  constructor(private options: ExtensionsOptions) {}

  async start(): Promise<void> {
    if (this.options.safe) return this.publish()
    rmSync(this.options.cache, { recursive: true, force: true })
    mkdirSync(this.options.dir, { recursive: true })
    for (const root of this.roots()) {
      this.watchers.push(watch(root, { recursive: true }, () => {
        if (this.timer) clearTimeout(this.timer)
        // A save is often several events.
        this.timer = setTimeout(() => void this.refresh(), 150)
      }))
    }
    await this.refresh()
  }

  state(): ExtensionsState {
    const list = [...this.loaded.values()].map(({ name, version, url, disabled, error, bundled }) => ({ name, version, url, disabled, error, bundled }))
    return { safe: this.options.safe, list: list.sort((a, b) => a.name.localeCompare(b.name)) }
  }

  /** One at a time, so that an older build never lands after a newer one. */
  refresh(): Promise<void> {
    if (this.options.safe) return this.queue
    this.queue = this.queue.then(() => this.scan()).catch((error: unknown) => console.error(error))
    return this.queue
  }

  /** Starts every one afresh: the window that was using them has gone. */
  reload(): Promise<void> {
    for (const entry of this.loaded.values()) entry.signature = ''
    return this.refresh()
  }

  setDisabled(name: string, disabled: boolean): Promise<void> {
    const names = new Set(this.disabled())
    if (disabled) names.add(name)
    else names.delete(name)
    writeFileSync(this.options.settings, JSON.stringify({ disabled: [...names].sort() }))
    const entry = this.loaded.get(name)
    if (entry) entry.signature = ''
    return this.refresh()
  }

  call(name: string, version: number, handler: string, args: unknown[]): Promise<unknown> {
    const entry = this.loaded.get(name)
    if (!entry || entry.version !== version) return Promise.reject(new Error('This extension has since been reloaded.'))
    const host = entry.host
    if (!host) return Promise.reject(new Error('It has no Node side.'))
    if (host.gone) return Promise.reject(new Error('Its Node side has stopped.'))
    const id = ++this.requests
    return new Promise((resolve, reject) => {
      host.waiting.set(id, { resolve, reject })
      host.child.post({ type: 'call', id, name: handler, args })
    })
  }

  /** The built file behind a URL path, or null if it is not one of ours. */
  file(path: string): string | null {
    const root = resolve(this.options.cache)
    const at = resolve(root, `.${decodeURIComponent(path)}`)
    return at.startsWith(root + sep) && existsSync(at) ? at : null
  }

  dispose(): void {
    for (const watcher of this.watchers) watcher.close()
    if (this.timer) clearTimeout(this.timer)
    for (const entry of this.loaded.values()) this.stop(entry)
  }

  private roots(): string[] {
    const { bundled, dir } = this.options
    return bundled && existsSync(bundled) ? [bundled, dir] : [dir]
  }

  /** Which folder each name is loaded from. */
  private found(): Map<string, string> {
    const found = new Map<string, string>()
    for (const root of this.roots()) {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        const folder = join(root, entry.name)
        if (!entry.isDirectory() || entry.name.startsWith('.') || !existsSync(join(folder, 'package.json'))) continue
        if (!found.has(entry.name)) found.set(entry.name, folder)
      }
    }
    return found
  }

  private publish(): void {
    this.options.onChange(this.state())
  }

  private disabled(): string[] {
    try {
      const { disabled } = JSON.parse(readFileSync(this.options.settings, 'utf8')) as { disabled?: unknown }
      return Array.isArray(disabled) ? disabled.map(String) : []
    } catch {
      return []
    }
  }

  private async scan(): Promise<void> {
    const found = this.found()
    for (const [name, entry] of this.loaded) {
      if (found.has(name)) continue
      this.stop(entry)
      this.loaded.delete(name)
      this.publish()
    }
    const off = new Set(this.disabled())
    for (const [name, folder] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
      let signature: string
      try {
        signature = signatureOf(folder)
      } catch {
        // Changing as it is read; the change will bring us back.
        continue
      }
      const before = this.loaded.get(name)
      if (before?.signature === signature) continue
      const version = ++this.versions
      const entry: Loaded = { name, version, url: null, disabled: off.has(name), error: null, bundled: dirname(folder) === this.options.bundled, folder, signature, host: null }
      if (!entry.disabled) {
        try {
          await this.load(entry, before)
        } catch (error) {
          this.stop(entry)
          entry.url = null
          entry.error = said(error)
        }
      }
      if (before) this.stop(before)
      this.loaded.set(name, entry)
      this.publish()
    }
  }

  /** Builds everything before stopping the old Node side. A build that fails removes the old version too. */
  private async load(entry: Loaded, before: Loaded | undefined): Promise<void> {
    const { folder } = entry
    const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { apiVersion?: unknown; ui?: unknown; main?: unknown }
    if (manifest.apiVersion !== API_VERSION) {
      throw new Error(`It was written for extension API ${String(manifest.apiVersion)}; this app has ${API_VERSION}.`)
    }
    const out = join(this.options.cache, entry.name, String(entry.version))
    const source = (value: unknown): string => {
      const at = resolve(folder, String(value))
      if (!at.startsWith(resolve(folder) + sep)) throw new Error(`${String(value)} is outside the extension’s folder.`)
      return at
    }
    if (manifest.ui !== undefined) await this.options.build(source(manifest.ui), join(out, 'ui.mjs'), 'browser')
    if (manifest.main !== undefined) await this.options.build(source(manifest.main), join(out, 'main.mjs'), 'node')
    if (before) this.stop(before)
    if (manifest.main !== undefined) await this.run(entry, join(out, 'main.mjs'))
    if (manifest.ui !== undefined) entry.url = `${SCHEME}://bundle/${encodeURIComponent(entry.name)}/${entry.version}/ui.mjs`
  }

  private run(entry: Loaded, file: string): Promise<void> {
    const host: Host = { child: this.options.fork(entry.name), waiting: new Map(), gone: false }
    entry.host = host
    return new Promise((done, failed) => {
      const slow = setTimeout(() => failed(new Error('Its Node side did not finish activating.')), this.options.patience ?? 5000)
      const settle = (error?: Error): void => {
        clearTimeout(slow)
        if (error) failed(error)
        else done()
      }
      host.child.onMessage((message) => {
        if (message.type === 'event') return host.gone ? undefined : this.options.onEvent?.(entry.name, entry.version, message.name, message.args)
        if (message.type === 'ready') return settle()
        if (message.type === 'failed') return settle(new Error(message.error))
        const waiting = host.waiting.get(message.id)
        host.waiting.delete(message.id)
        if (message.error === undefined) waiting?.resolve(message.result)
        else waiting?.reject(new Error(message.error))
      })
      host.child.onExit((code) => {
        const stopped = host.gone
        host.gone = true
        const error = new Error(`Its Node side stopped (exit ${code}).`)
        for (const { reject } of host.waiting.values()) reject(error)
        host.waiting.clear()
        settle(error)
        // One that was stopped on purpose has nothing to report.
        if (!stopped && this.loaded.get(entry.name) === entry) {
          entry.error = error.message
          this.publish()
        }
      })
      host.child.post({ type: 'load', file, app: this.options.app })
    })
  }

  private stop(entry: Loaded): void {
    const host = entry.host
    if (!host || host.gone) return
    host.gone = true
    for (const { reject } of host.waiting.values()) reject(new Error('This extension has since been reloaded.'))
    host.waiting.clear()
    host.child.kill()
  }
}
