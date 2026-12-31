import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { AGENTS, type AgentName, type AppState, type ContextSegment } from '../shared/thread'
import type { AgentCommands } from './agent'
import { lines, PROTOCOL, socketPath, type Hello } from './protocol'
import { Store } from './store'
import { Threads, type ThreadOptions } from './threads'

export interface ServerOptions {
  root: string
  commands: AgentCommands
  /** Says which build and environment this daemon runs, so that a client can tell an old one. */
  id: string
  threads?: ThreadOptions
  /** Called once everything is saved and closed after a request to shut down. */
  onExit?: () => void
}

export interface Server { close(): Promise<void> }

/**
 * One daemon per data folder. The lock is the operating system's, so it is
 * released however the holder ends, and two starting at once cannot both win.
 */
function lock(root: string): DatabaseSync | null {
  const db = new DatabaseSync(join(root, 'daemon.lock'))
  try {
    db.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT')
    return db
  } catch {
    db.close()
    return null
  }
}

/** Null when another daemon already serves this folder. */
export async function serve({ root, commands, id, threads: options, onExit }: ServerOptions): Promise<Server | null> {
  mkdirSync(root, { recursive: true })
  const held = lock(root)
  if (!held) return null

  const clients = new Set<Socket>()
  let pending: NodeJS.Timeout | null = null
  const store = new Store(root)
  const send = (socket: Socket, message: object): void => { if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`) }
  /** Streaming produces many small updates; send at most one per frame. */
  const publish = (): void => {
    pending ??= setTimeout(() => {
      pending = null
      const state: AppState = threads.state()
      for (const socket of clients) send(socket, { state })
    }, 16)
  }
  const threads = new Threads(store, commands, root, publish, { watched: () => clients.size > 0, ...options })
  const agent = (value: unknown): AgentName | undefined => (Object.hasOwn(AGENTS, String(value)) ? value as AgentName : undefined)

  const calls: Record<string, (...args: unknown[]) => unknown> = {
    state: () => threads.state(),
    busy: () => threads.busy,
    attach: () => threads.attach(),
    openWorkspace: (path) => threads.openWorkspace(String(path)),
    removeWorkspace: (path) => threads.removeWorkspace(String(path)),
    openThread: (thread) => threads.openThread(String(thread)),
    newThread: (name, workspace) => threads.newThread(agent(name), typeof workspace === 'string' ? workspace : undefined),
    removeThread: (thread) => threads.removeThread(String(thread)),
    restoreThread: () => threads.restoreThread(),
    sideChat: (segments) => threads.sideChat(Array.isArray(segments) ? segments as ContextSegment[] : []),
    // Not awaited: the turn is followed through the state.
    prompt: (text) => { if (typeof text === 'string') void threads.active?.prompt(text) },
    stop: () => threads.active?.stop(),
    answer: (permission, option) => threads.active?.answer(String(permission), String(option)),
    setMode: (mode) => threads.active?.setMode(String(mode)),
    setOption: (kind, value) => (kind === 'model' || kind === 'thinking' ? threads.setOption(kind, String(value)) : null),
    sidePrompt: (text) => { if (typeof text === 'string') void threads.side?.prompt(text) },
    sideStop: () => threads.side?.stop(),
    sideAnswer: (permission, option) => threads.side?.answer(String(permission), String(option)),
    sideSetMode: (mode) => threads.side?.setMode(String(mode)),
    sideSetOption: (kind, value) => (kind === 'model' || kind === 'thinking' ? threads.setSideOption(kind, String(value)) : null),
    closeSideChat: () => threads.closeSideChat(),
    shutdown: () => { setImmediate(() => void close().then(onExit)) },
  }

  const server = createServer((socket) => {
    clients.add(socket)
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('close', () => clients.delete(socket))
    socket.on('data', lines((message) => {
      const { id: request, method, args = [] } = message as { id: number; method: string; args?: unknown[] }
      const call = Object.hasOwn(calls, method) ? calls[method]! : null
      void Promise.resolve()
        .then(() => {
          if (!call) throw new Error(`Unknown request: ${method}`)
          return call(...args)
        })
        .then((result) => send(socket, { id: request, result: result ?? null }))
        .catch((error: unknown) => send(socket, { id: request, error: error instanceof Error ? error.message : String(error) }))
    }))
    const hello: Hello = { protocol: PROTOCOL, id, pid: process.pid }
    send(socket, { hello })
    send(socket, { state: threads.state() })
  })

  const path = socketPath(root)
  let closing: Promise<void> | null = null
  /** Saves what is in flight, stops every agent and lets the next daemon in. */
  function close(): Promise<void> {
    closing ??= new Promise((done) => {
      threads.dispose()
      if (pending) clearTimeout(pending)
      store.close()
      // The socket goes while the lock is still held, so it cannot be a successor's.
      server.close()
      rmSync(path, { force: true })
      held!.close()
      for (const socket of clients) socket.end()
      done()
    })
    return closing
  }

  try {
    // Left behind by a daemon that was killed; the lock says none is alive.
    rmSync(path, { force: true })
    await new Promise<void>((listening, failed) => {
      server.once('error', failed)
      server.listen(path, () => listening())
    })
    // It runs whatever an agent may run, for whoever connects: its owner only.
    chmodSync(path, 0o600)
  } catch (error) {
    await close()
    throw error
  }
  return { close }
}
