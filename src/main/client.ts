import { statSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import type { AppState } from '../shared/thread'
import { lines, PROTOCOL, type Hello } from './protocol'

export interface ClientOptions {
  socket: string
  /** What a daemon started now would report. A different one is out of date. */
  id: string
  /** Starts a daemon, detached. It gives way if one is already there. */
  spawn: () => void
  onState: (state: AppState) => void
  timeout?: number
}

interface Waiting { resolve: (value: unknown) => void; reject: (error: Error) => void }

interface Connection {
  socket: Socket
  /** Out of date, and kept only until its turns end. */
  stale?: boolean
  hello: Hello
  waiting: Map<number, Waiting>
  closed: Promise<void>
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** Rejects if a daemon does not come back to us in time. */
function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The background agents did not answer. See daemon.log in the Plan Flow folder.')), ms)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/** The app's end of the daemon. Calls made while there is none wait for it. */
export class Client {
  private connection: Promise<Connection> | null = null
  /** The connection in use, once it has been found usable. */
  private current: Connection | null = null
  private requests = 0
  private stopped = false
  private replacing = false
  /** An out of date daemon is replaced once, on first connecting: two apps must not take it from each other. */
  private settled = false
  state: AppState | null = null

  constructor(private options: ClientOptions) {}

  /** Connects, starting or replacing the daemon as needed. */
  async start(): Promise<void> {
    await this.ready()
  }

  async call<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
    return this.request<T>(await this.ready(), method, args)
  }

  /** Stops the daemon and every agent it keeps, and starts afresh. */
  async restart(): Promise<void> {
    const connection = await this.ready()
    await this.shutdown(connection)
    await within(3000, connection.closed).catch(() => connection.socket.destroy())
    await this.ready()
  }

  /** Leaves the daemon running. */
  close(): void {
    this.stopped = true
    void this.connection?.then((c) => c.socket.destroy(), () => {})
  }

  private ready(): Promise<Connection> {
    this.connection ??= this.establish().catch((error: unknown) => {
      this.connection = null
      throw error
    })
    return this.connection
  }

  private async establish(): Promise<Connection> {
    const deadline = Date.now() + (this.options.timeout ?? 10_000)
    const patience = Math.min(this.options.timeout ?? 3000, 3000)
    let spawned = 0
    for (;;) {
      if (this.stopped) throw new Error('Closed.')
      const connection = await this.open(patience).catch(() => null)
      if (connection) {
        if (await within(patience, this.usable(connection)).catch(() => false)) {
          this.settled = true
          return (this.current = connection)
        }
        await within(patience, this.shutdown(connection).then(() => connection.closed)).catch(() => connection.socket.destroy())
        // What appears next is taken as it is: another app may have started it.
        if (connection.hello.protocol === PROTOCOL) this.settled = true
        spawned = 0
      } else if (Date.now() - spawned > 2000) {
        // Again after a while: the first may have met one that was just leaving.
        this.options.spawn()
        spawned = Date.now()
      }
      if (Date.now() > deadline) throw new Error('The background agents did not start. See daemon.log in the Plan Flow folder.')
      await pause(25)
    }
  }

  /** An out of date daemon is kept only while it has turns to finish and can still be understood. */
  private async usable(connection: Connection): Promise<boolean> {
    if (connection.hello.protocol !== PROTOCOL) return false
    if (connection.hello.id === this.options.id || this.settled) return true
    connection.stale = await this.request<boolean>(connection, 'busy', [])
    return connection.stale
  }

  private shutdown(connection: Connection): Promise<unknown> {
    return this.request(connection, 'shutdown', []).catch(() => {})
  }

  private request<T>(connection: Connection, method: string, args: unknown[]): Promise<T> {
    const id = ++this.requests
    return new Promise<T>((resolve, reject) => {
      if (connection.socket.destroyed) return reject(new Error('The background agents stopped.'))
      connection.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject })
      connection.socket.write(`${JSON.stringify({ id, method, args })}\n`)
    })
  }

  private open(patience: number): Promise<Connection> {
    return new Promise((resolve, reject) => {
      // Never another user's socket, which could be waiting at a guessable path.
      if (statSync(this.options.socket).uid !== process.getuid?.()) return reject(new Error('Not our socket.'))
      const socket = connect(this.options.socket)
      // One that accepts and says nothing is stuck.
      const silent = setTimeout(() => socket.destroy(), patience)
      const waiting = new Map<number, Waiting>()
      let connection: Connection | null = null
      let left!: () => void
      const closed = new Promise<void>((done) => { left = done })
      socket.setEncoding('utf8')
      socket.on('error', reject)
      socket.on('close', () => {
        clearTimeout(silent)
        reject(new Error('Closed before saying hello.'))
        for (const { reject: fail } of waiting.values()) fail(new Error('The background agents stopped.'))
        left()
        if (connection) this.lost(connection)
      })
      socket.on('data', lines((message) => {
        const { hello, state, id, result, error } = message as { hello?: Hello; state?: AppState; id?: number; result?: unknown; error?: string }
        if (hello) {
          clearTimeout(silent)
          connection = { socket, hello, waiting, closed }
          resolve(connection)
        } else if (state) this.receive(connection!, state)
        else if (id !== undefined) {
          const request = waiting.get(id)
          waiting.delete(id)
          if (error === undefined) request?.resolve(result)
          else request?.reject(new Error(error))
        }
      }))
    })
  }

  private receive(connection: Connection, state: AppState): void {
    this.state = state
    this.options.onState(state)
    const side = state.sideChat?.thread
    const idle = !state.workspaces.some((w) => w.threads.some((t) => t.running))
      && state.thread.status !== 'running' && side?.status !== 'running' && !side?.queued
    // Kept for its turns; once they are over there is nothing to keep it for.
    if (!connection.stale || !idle || this.replacing) return
    this.replacing = true
    void this.shutdown(connection).finally(() => { this.replacing = false })
  }

  /** Cleared at once, so that nothing asked from now on goes down the old connection. */
  private lost(connection: Connection): void {
    if (this.current !== connection || this.stopped) return
    this.current = null
    const state = this.state
    // Nothing can be sent until there is an agent to send it to, and the window has to show that.
    if (state) this.options.onState({ ...state, thread: { ...state.thread, status: 'starting', queued: undefined, permissions: [] } })
    // Back to the thread that was on screen, before anything that was waiting to be asked.
    this.connection = this.establish().then((next) => {
      void this.request(next, 'attach', []).catch(() => {})
      if (state?.activeId) void this.request(next, 'openThread', [state.activeId]).catch(() => {})
      if (state?.sideChat?.id) void this.request(next, 'openThread', [state.sideChat.id]).catch(() => {})
      return next
    })
    this.connection.catch((error: unknown) => {
      this.connection = null
      // The window offers to restart the agent, which tries again.
      if (state && !this.stopped) this.options.onState({ ...state, thread: { ...state.thread, status: 'error', error: String(error), permissions: [] } })
    })
  }
}
