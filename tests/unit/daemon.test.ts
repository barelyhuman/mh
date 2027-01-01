import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentCommands } from '../../src/main/agent'
import { Client } from '../../src/main/client'
import { daemonId, spawnDaemon } from '../../src/main/launch'
import { writeMcpServers } from '../../src/main/mcp'
import { lines, socketPath } from '../../src/main/protocol'
import { serve, type Server } from '../../src/main/server'
import type { AppState } from '../../src/shared/thread'
import { FAKE, folder } from './support'

const servers: Server[] = []
const clients: Client[] = []
afterEach(async () => {
  clients.splice(0).forEach((c) => c.close())
  for (const server of servers.splice(0)) await server.close()
})

const commands = () => agentCommands({ ...process.env, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath)

async function daemon(root: string, id = 'one') {
  const server = await serve({ root, commands: commands(), id })
  if (server) servers.push(server)
  return server
}

/** A client whose "spawn" serves from this process. */
function client(root: string, id = 'one', onState: (state: AppState) => void = () => {}) {
  const spawn = vi.fn(() => void daemon(root, id))
  const made = new Client({ socket: socketPath(root), id, spawn, onState })
  clients.push(made)
  return { client: made, spawn }
}
const state = (c: Client) => c.call<AppState>('state')
const until = (c: Client, test: (s: AppState) => boolean) => vi.waitFor(async () => {
  const now = await state(c)
  expect(test(now)).toBe(true)
  return now
})
const ready = (c: Client) => until(c, (s) => s.thread.status === 'ready')

async function started(root = folder(), id = 'one') {
  const made = client(root, id)
  await made.client.call('attach')
  await ready(made.client)
  return { root, ...made }
}

describe('the daemon', () => {
  it('is started when there is none, and answers on an owner-only socket', async () => {
    const { root, client: a, spawn } = await started()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(statSync(socketPath(root)).mode & 0o777).toBe(0o600)
    await a.call('prompt', 'hello')
    const after = await until(a, (s) => s.thread.status === 'ready' && s.thread.items.length > 1)
    expect(after.thread.items.at(-1)).toMatchObject({ text: 'You said: hello' })
    expect(a.state).not.toBeNull()
  })

  it('carries a turn and a question on while no app is there, approving nothing', async () => {
    const { root, client: a } = await started()
    await a.call('prompt', 'write a note')
    await until(a, (s) => s.thread.permissions.length === 1)
    a.close()
    const note = join(root, 'workspace', 'note.txt')
    const b = client(root)
    await b.client.call('attach')
    const asked = await until(b.client, (s) => s.thread.permissions.length === 1)
    expect(b.spawn).not.toHaveBeenCalled()
    expect(existsSync(note)).toBe(false)
    await b.client.call('answer', asked.thread.permissions[0]!.id, 'yes')
    await until(b.client, (s) => s.thread.status === 'ready')
    expect(existsSync(note)).toBe(true)
  })

  it('serves a folder only once, however many start at once', async () => {
    const root = folder()
    const both = await Promise.all([daemon(root), daemon(root)])
    expect(both.filter(Boolean)).toHaveLength(1)
  })

  it('takes over the socket a killed daemon left behind', async () => {
    const root = folder()
    writeFileSync(socketPath(root), '')
    await started(root)
  })

  it('is replaced when it is out of date and idle', async () => {
    const { root, client: a } = await started()
    a.close()
    const b = client(root, 'two')
    await b.client.call('attach')
    expect(b.spawn).toHaveBeenCalled()
  })

  it('is kept while a turn runs, and replaced when that ends', async () => {
    const { root, client: a } = await started()
    await a.call('prompt', 'slow one')
    await until(a, (s) => s.thread.items.length > 1)
    a.close()
    const b = client(root, 'two')
    await b.client.call('attach')
    expect(b.spawn).not.toHaveBeenCalled()
    await b.client.call('stop')
    await vi.waitFor(() => expect(b.spawn).toHaveBeenCalled())
  })

  it('saves what was running when told to restart, and comes back', async () => {
    const { client: a, spawn } = await started()
    await a.call('prompt', 'slow one')
    const running = await until(a, (s) => s.thread.items.length > 1)
    await a.restart()
    expect(spawn).toHaveBeenCalledTimes(2)
    await a.call('openThread', running.activeId)
    expect((await ready(a)).thread.items).toHaveLength(2)
  })

  it('is started again when it goes away, showing that, and returns to the thread', async () => {
    const root = folder()
    const seen: AppState[] = []
    const a = client(root, 'one', (now) => seen.push(now))
    await a.client.call('attach')
    await ready(a.client)
    await a.client.call('prompt', 'keep me')
    const before = await until(a.client, (s) => s.thread.status === 'ready' && s.thread.items.length > 1)
    seen.length = 0
    await servers.splice(0)[0]!.close()
    await vi.waitFor(() => expect(seen[0]?.thread.status).toBe('starting'))
    // Nothing can be held for an agent while there is no daemon.
    expect(seen[0]!.thread.queued).toBeUndefined()
    expect('queued' in seen[0]!.thread).toBe(true)
    const after = await until(a.client, (s) => s.thread.status === 'ready')
    expect(after.activeId).toBe(before.activeId)
    expect(after.thread.items).toEqual(before.thread.items)
  })

  it('is shared by two apps of different builds, which do not take it from each other', async () => {
    const { root, client: a, spawn } = await started()
    const b = client(root, 'two')
    await b.client.call('attach')
    await new Promise((done) => setTimeout(done, 500))
    const spawns = [spawn.mock.calls.length, b.spawn.mock.calls.length]
    await new Promise((done) => setTimeout(done, 500))
    expect([spawn.mock.calls.length, b.spawn.mock.calls.length]).toEqual(spawns)
    expect(servers.length).toBeLessThanOrEqual(3)
    await ready(a)
    await ready(b.client)
  })

  it('gives up on one that never answers', async () => {
    const root = folder()
    const mute = createServer()
    await new Promise<void>((done) => mute.listen(socketPath(root), done))
    const made = new Client({ socket: socketPath(root), id: 'x', spawn: () => {}, onState: () => {}, timeout: 300 })
    await expect(made.start()).rejects.toThrow('daemon.log')
    mute.close()
  })

  it('shows why when it cannot be started again', async () => {
    const root = folder()
    const seen: AppState[] = []
    let allowed = true
    const made = new Client({ socket: socketPath(root), id: 'one', spawn: () => { if (allowed) void daemon(root) }, onState: (s) => seen.push(s), timeout: 500 })
    clients.push(made)
    await made.call('attach')
    await ready(made)
    allowed = false
    await servers.splice(0)[0]!.close()
    await vi.waitFor(() => expect(seen.at(-1)?.thread).toMatchObject({ status: 'error', error: expect.stringContaining('daemon.log') }), { timeout: 3000 })
    allowed = true
    await made.call('attach')
    await ready(made)
  })

  it('reports a request that cannot be done', async () => {
    const { client: a } = await started()
    await expect(a.call('nonsense')).rejects.toThrow('Unknown request')
    await a.call('mode', 'x').catch(() => {})
    for (const method of ['setMode', 'setOption', 'newThread', 'openWorkspace', 'removeWorkspace', 'removeThread', 'restoreThread', 'busy', 'closeSideChat', 'sideStop']) await a.call(method)
  })

  it('opens a side chat in the right pane from the selected excerpt', async () => {
    const { client: a } = await started()
    await a.call('prompt', 'hello')
    const parent = await until(a, (s) => s.thread.status === 'ready' && s.thread.items.length === 2)
    const context = [
      { kind: 'user', text: 'hello' },
      { kind: 'agent', text: 'You said: hello' },
    ]
    await a.call('sideChat', context)
    const after = await until(a, (s) => Boolean(s.sideChat))
    expect(after.activeId).toBe(parent.activeId)
    expect(after.thread.items).toEqual(parent.thread.items)
    expect(after.sideChat).toMatchObject({ parentId: parent.activeId, context, thread: { items: [] } })
    expect(after.workspaces[0]!.threads.find((t) => t.id === after.sideChat!.id)).toMatchObject({
      parentId: parent.activeId, title: expect.stringMatching(/^Side chat: /),
    })
    await a.call('sidePrompt', 'why?')
    const answered = await until(a, (s) => s.sideChat?.thread.items.some((i) => i.kind === 'agent') ?? false)
    expect(answered.sideChat!.thread.items.at(-1)).toMatchObject({ text: expect.stringContaining('User: hello') })
    await a.call('sideStop')
    await a.call('sideAnswer', 'none', 'none')
    await a.call('sideSetMode', 'plan')
    await until(a, (s) => s.sideChat?.thread.mode === 'plan')
    expect(await a.call('sideSetOption', 'model', 'acme/deep')).toBeNull()
    const before = await state(a)
    await a.call('sideChat', 'not a list')
    expect((await state(a)).sideChat).toEqual(before.sideChat)
    await a.call('closeSideChat')
    await until(a, (s) => s.sideChat === null)
    expect((await state(a)).activeId).toBe(parent.activeId)
  })

  it('gives up with a reason when nothing starts', async () => {
    const root = folder()
    const made = new Client({ socket: socketPath(root), id: 'x', spawn: () => {}, onState: () => {}, timeout: 100 })
    await expect(made.start()).rejects.toThrow('daemon.log')
  })

  it('starts its agents with the MCP servers extensions registered', async () => {
    const root = folder()
    writeMcpServers(root, { filesystem: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', root] } })
    const { client: a } = await started(root)
    await a.call('prompt', 'mcp servers')
    const after = await until(a, (s) => s.thread.items.some((i) => i.kind === 'agent'))
    expect(after.thread.items.filter((i) => i.kind === 'agent').at(-1)).toMatchObject({
      text: JSON.stringify([{
        name: 'filesystem', command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem', root], env: [],
      }]),
    })
  })
})

describe('reaching it', () => {
  it('keeps the socket path short enough for a long data folder', () => {
    expect(socketPath('/a')).toBe('/a/daemon.sock')
    const long = socketPath(`/a/${'very-long-folder-name/'.repeat(8)}`)
    expect(Buffer.byteLength(long)).toBeLessThan(100)
    expect(long).toContain('planflow-')
  })

  it('reads lines split anywhere, skipping ones that are not JSON', () => {
    const got: unknown[] = []
    const read = lines((value) => got.push(value))
    read('{"a":')
    read('1}\nnoise\n2\n')
    expect(got).toEqual([{ a: 1 }, 2])
  })

  it('tells builds and settings apart, but not one launch from another', () => {
    const root = folder()
    const file = join(root, 'code.js')
    writeFileSync(file, 'a')
    const id = daemonId({ PATH: '/bin', SHLVL: '1' }, [root])
    expect(daemonId({ PATH: '/bin', SHLVL: '7', TERM_SESSION_ID: 'x', CLAUDECODE: '1' }, [root])).toBe(id)
    expect(daemonId({ PATH: '/bin', ANTHROPIC_API_KEY: 'k' }, [file])).not.toBe(id)
    writeFileSync(file, 'b')
    expect(daemonId({ PATH: '/bin' }, [root])).not.toBe(id)
  })

  it('is spawned detached, with its output in the data folder', async () => {
    const root = folder()
    const script = join(root, 'say.mjs')
    writeFileSync(script, 'console.log(process.env.PLANFLOW_DAEMON_ID, process.env.ELECTRON_RUN_AS_NODE)')
    spawnDaemon(process.execPath, script, root, 'abc', process.env)
    await vi.waitFor(() => expect(readFileSync(join(root, 'daemon.log'), 'utf8')).toContain('abc 1'))
  })
})
