import type { PlanFlowMain } from '../shared/extension'

export type ToHost = { type: 'load'; file: string } | { type: 'call'; id: number; name: string; args: unknown[] }
export type FromHost = { type: 'ready' } | { type: 'failed'; error: string } | { type: 'result'; id: number; result?: unknown; error?: string }

export interface Port {
  on: (event: 'message', listener: (event: { data: ToHost }) => void) => unknown
  postMessage: (message: FromHost) => void
}

const said = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** The inside of an extension's process: loads its Node side and answers calls to it. */
export function runHost(port: Port, load: (file: string) => Promise<{ default?: unknown }>): void {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const app: PlanFlowMain = { handle: (name, handler) => void handlers.set(name, handler) }
  port.on('message', ({ data }) => {
    if (data.type === 'load') {
      void load(data.file)
        .then((module) => {
          if (typeof module.default !== 'function') throw new Error('main.ts has no default export to activate.')
          return module.default(app) as unknown
        })
        .then(() => port.postMessage({ type: 'ready' }), (error: unknown) => port.postMessage({ type: 'failed', error: said(error) }))
      return
    }
    const { id, name, args } = data
    void Promise.resolve()
      .then(() => {
        const handler = handlers.get(name)
        if (!handler) throw new Error(`No handler called “${name}”.`)
        return handler(...args)
      })
      .then((result) => port.postMessage({ type: 'result', id, result }))
      // A result that cannot be sent is reported too.
      .catch((error: unknown) => port.postMessage({ type: 'result', id, error: said(error) }))
  })
}
