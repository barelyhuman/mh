import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { agentCommand } from '../../src/main/agent'
import type { McpServers } from '../../src/main/mcp'
import { Session } from '../../src/main/session'
import type { ThreadState } from '../../src/shared/thread'

export const FAKE = resolve(import.meta.dirname, '../fixtures/fake-agent.mjs')
export const folder = (): string => mkdtempSync(join(tmpdir(), 'planflow-'))

export function fakeSession(env: Record<string, string> = {}, registered: () => McpServers = () => ({})) {
  const listeners = new Set<(s: ThreadState) => void>()
  const session = new Session(
    agentCommand('pi', { ...process.env, ...env, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath),
    (state) => listeners.forEach((l) => l(state)),
    registered,
  )
  const until = (test: (s: ThreadState) => boolean): Promise<ThreadState> => new Promise((done) => {
    if (test(session.state)) return done(session.state)
    const listener = (state: ThreadState): void => { if (test(state)) { listeners.delete(listener); done(state) } }
    listeners.add(listener)
  })
  return { session, until, listeners }
}
