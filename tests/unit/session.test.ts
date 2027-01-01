import { accessSync, constants, existsSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentCommand, agentCommands, claudeAdapterPath, cleanEnv, piAdapterPath, piLauncherPath } from '../../src/main/agent'
import { Session } from '../../src/main/session'
import { FAKE, fakeSession, folder } from './support'
import type { ThreadState } from '../../src/shared/thread'

const sessions: Session[] = []
afterEach(() => sessions.splice(0).forEach((s) => s.dispose()))

async function open(env?: Record<string, string>) {
  const made = fakeSession(env)
  sessions.push(made.session)
  const dir = folder()
  await made.session.open(dir)
  return { ...made, dir }
}
const last = (s: Session) => s.state.items.at(-1)

describe('session behaviour', () => {
  it('starts in the asking mode even when the agent defaults to auto', async () => {
    const { session } = await open()
    expect(session.state).toMatchObject({ status: 'ready', agent: 'Fake Agent', mode: 'default' })
  })

  it('leaves the mode alone when it already asks', async () => {
    const { session } = await open({ FAKE_MODE: 'default' })
    expect(session.state.mode).toBe('default')
  })

  it('joins streamed chunks into one reply', async () => {
    const { session, until } = await open()
    void session.prompt('hello')
    await until((s) => s.status === 'ready' && s.items.length > 1)
    expect(last(session)).toMatchObject({ kind: 'agent', text: 'You said: hello' })
  })

  it.each([['yes', true, 'completed'], ['no', false, 'failed']])('permission %s: file written = %s', async (option, written, status) => {
    const { session, until, dir } = await open()
    const turn = session.prompt('write a note')
    const asked = await until((s) => s.permissions.length === 1)
    expect(existsSync(join(dir, 'note.txt'))).toBe(false)
    session.answer(asked.permissions[0]!.id, option)
    await turn
    expect(existsSync(join(dir, 'note.txt'))).toBe(written)
    expect(session.state.items.find((i) => i.kind === 'tool')).toMatchObject({ status })
    expect(session.state.permissions).toEqual([])
  })

  it('stop cancels a pending permission without doing the action', async () => {
    const { session, until, dir } = await open()
    const turn = session.prompt('write a note')
    await until((s) => s.permissions.length === 1)
    await session.stop()
    await turn
    expect(existsSync(join(dir, 'note.txt'))).toBe(false)
    expect(last(session)).toMatchObject({ kind: 'notice', text: 'Stopped.' })
  })

  it('stop ends a long turn and the next prompt works', async () => {
    const { session, until } = await open()
    const turn = session.prompt('slow')
    await until((s) => s.items.some((i) => i.kind === 'agent'))
    await session.prompt('ignored while running')
    await session.stop()
    await turn
    expect(session.state.items.filter((i) => i.kind === 'user')).toHaveLength(1)
    await session.prompt('again')
    expect(last(session)).toMatchObject({ text: 'You said: again' })
  })

  it('carries the plan text, and rejecting it keeps the thread open', async () => {
    const { session, until } = await open()
    const turn = session.prompt('plan it')
    const asked = await until((s) => s.permissions.length === 1)
    expect(asked.permissions[0]!.plan).toContain('greet.txt')
    session.answer(asked.permissions[0]!.id, 'no')
    await turn
    expect(last(session)).toMatchObject({ text: 'The agent paused. Reply with what to do next.' })
    expect(session.state.status).toBe('ready')
  })

  it('follows a mode change made by the agent, and one made by the user', async () => {
    const { session, until } = await open()
    await session.setMode('plan')
    expect(session.state.mode).toBe('plan')
    await session.setMode('nonsense')
    expect(session.state.mode).toBe('plan')
    const turn = session.prompt('plan it')
    const asked = await until((s) => s.permissions.length === 1)
    session.answer(asked.permissions[0]!.id, 'yes')
    await turn
    expect(session.state.mode).toBe('default')
  })

  it('shows paths relative to the open folder, and leaves outside paths whole', async () => {
    const { session } = await open()
    await session.prompt('paths')
    expect(last(session)).toMatchObject({ title: expect.stringMatching(/^Read src\/a\.ts and \/etc\/hosts and \/backup\/.+\/b$/) })
  })

  it('never shortens a command, in the prompt or the thread', async () => {
    const { session, until, dir } = await open()
    const turn = session.prompt('danger')
    const asked = await until((s) => s.permissions.length === 1)
    const command = `rm -rf ${realpathSync(dir)}/`
    expect(asked.permissions[0]).toMatchObject({ title: 'Run this command?', detail: command })
    expect(asked.items.find((i) => i.kind === 'tool')).toMatchObject({ title: command })
    session.answer(asked.permissions[0]!.id, 'no')
    await turn
  })

  it('keeps the thread after a failed turn', async () => {
    const { session } = await open()
    await session.prompt('fail')
    expect(session.state.status).toBe('ready')
    expect(last(session)).toMatchObject({ kind: 'notice', text: expect.stringContaining('The turn failed') })
  })

  it('reports an early end', async () => {
    const { session } = await open()
    await session.prompt('limit')
    expect(last(session)).toMatchObject({ text: 'The turn ended early: max_tokens.' })
  })

  it('shows why when the agent crashes mid-turn, then recovers in a new thread', async () => {
    const { session, until, dir } = await open()
    void session.prompt('crash')
    const failed = await until((s) => s.status === 'error')
    expect(failed.error).toContain('boom')
    await session.open(dir)
    expect(session.state).toMatchObject({ status: 'ready', items: [], error: null })
  })

  it('reports an agent that cannot start', async () => {
    const { session, until } = await open({ FAKE_BOOT_FAIL: '1' })
    const failed = await until((s) => s.status === 'error')
    expect(failed.error).toBeTruthy()
  })

  it('resumes a stored conversation', async () => {
    const { session, dir } = await open()
    await session.open(dir, { sessionId: 'earlier', items: [{ kind: 'user', id: 'u', text: 'before' }] })
    await session.prompt('which session')
    expect(last(session)).toMatchObject({ text: 'resumed earlier' })
    expect(session.state.items[0]).toMatchObject({ text: 'before' })
    expect(session.state.items.some((i) => i.kind === 'notice')).toBe(false)
  })

  it.each<Record<string, string>>([{ FAKE_NO_RESUME: '1' }, { FAKE_RESUME_FAIL: '1' }])('says so when context cannot be restored: %o', async (env) => {
    const { session, dir } = await open(env)
    await session.open(dir, { sessionId: 'earlier', items: [{ kind: 'user', id: 'u', text: 'before' }] })
    expect(last(session)).toMatchObject({ kind: 'notice', text: expect.stringContaining('could not be restored') })
    await session.prompt('which session')
    expect(last(session)).toMatchObject({ text: expect.stringMatching(/^new s-/) })
  })

  it('loads a session that cannot be resumed, without repeating the history', async () => {
    const { session, dir } = await open({ FAKE_LOAD: '1' })
    await session.open(dir, { sessionId: 'earlier', items: [{ kind: 'user', id: 'u', text: 'before' }] })
    expect(session.state.items).toHaveLength(1)
    await session.prompt('which session')
    expect(last(session)).toMatchObject({ text: 'resumed earlier' })
  })

  it('sends a side chat’s moved context with its first prompt only', async () => {
    const { session, dir } = await open()
    const moved = [
      { kind: 'user' as const, id: 'u', text: 'before' },
      { kind: 'agent' as const, id: 'a', text: 'reply' },
    ]
    await session.open(dir, { sessionId: '', items: moved }, {}, undefined, { context: 'moved context', seed: true })
    expect(session.state.items).toEqual(moved)
    expect(session.state.items.some((i) => i.kind === 'notice')).toBe(false)
    await session.prompt('question')
    expect(last(session)).toMatchObject({ kind: 'agent', text: 'You said: moved context\n\nquestion' })
    await session.prompt('next')
    expect(last(session)).toMatchObject({ kind: 'agent', text: 'You said: next' })
  })

  it('sends moved context with a queued first prompt', async () => {
    const made = fakeSession({ FAKE_SLOW: '200' })
    sessions.push(made.session)
    const opened = made.session.open(folder(), undefined, {}, undefined, { context: 'moved context' })
    await made.session.prompt('early')
    await opened
    await vi.waitFor(() => expect(made.session.state.status).toBe('ready'))
    expect(last(made.session)).toMatchObject({ kind: 'agent', text: 'You said: moved context\n\nearly' })
  })

  it('sends appended context with the next prompt only, and says when it has gone', async () => {
    const { session, dir } = await open()
    let sent = 0
    session.onContextSent = () => { sent++ }
    await session.open(dir, undefined, {}, undefined, { context: 'first context' })
    await session.prompt('one')
    expect(last(session)).toMatchObject({ text: 'You said: first context\n\none' })
    expect(sent).toBe(1)
    session.appendContext('second context')
    await session.prompt('two')
    expect(last(session)).toMatchObject({ text: 'You said: second context\n\ntwo' })
    expect(sent).toBe(2)
    await session.prompt('three')
    expect(last(session)).toMatchObject({ text: 'You said: three' })
    expect(sent).toBe(2)
    session.appendContext('   ')
    await session.prompt('four')
    expect(last(session)).toMatchObject({ text: 'You said: four' })
  })

  it('keeps an agent’s startup chatter out of the thread, early or late', async () => {
    const { session } = await open({ FAKE_BANNER: '1' })
    await new Promise((r) => setTimeout(r, 100))
    expect(session.state.items).toEqual([])
    await session.prompt('late banner')
    expect(session.state.items.map((i) => i.kind === 'agent' && i.text)).toEqual([false, 'Hello.'])
  })

  it('shows an agent’s notification apart from its reply', async () => {
    const { session } = await open()
    await session.prompt('notify')
    expect(session.state.items.slice(1)).toMatchObject([{ kind: 'notice', text: 'Switched to another model.' }, { kind: 'agent', text: 'Done.' }])
  })

  it('keeps a failure to one readable line', async () => {
    const { session } = await open()
    await session.prompt('auth')
    expect(last(session)).toMatchObject({ text: expect.not.stringContaining('postJson') })
  })

  it.each([
    ['script', 'Run this command?', 'rm -rf build'],
    ['confirm', 'Trust this folder?', 'It has its own settings.'],
  ])('splits a pi dialog into a question and what it is about: %s', async (prompt, title, detail) => {
    const { session, until } = await open()
    const turn = session.prompt(prompt)
    const asked = await until((s) => s.permissions.length === 1)
    expect(asked.permissions[0]).toMatchObject({ title, detail: expect.stringContaining(detail) })
    session.answer(asked.permissions[0]!.id, 'no')
    await turn
  })

  it('explains a folder that has gone', async () => {
    const { session } = await open()
    await session.open('/no/such/folder')
    expect(session.state).toMatchObject({ status: 'error', error: 'This folder no longer exists: /no/such/folder' })
  })

  it('starts the agent with the MCP servers an extension registered', async () => {
    const made = fakeSession({}, () => ({ filesystem: { command: 'npx', args: ['-y', 'tool'] } }))
    sessions.push(made.session)
    const dir = folder()
    await made.session.open(dir)
    const turn = made.session.prompt('mcp servers')
    await made.until((s) => s.status === 'ready' && s.items.some((i) => i.kind === 'agent'))
    await turn
    expect(last(made.session)).toMatchObject({
      text: JSON.stringify([{ name: 'filesystem', command: 'npx', args: ['-y', 'tool'], env: [] }]),
    })
  })

  it('reports a command that does not exist', async () => {
    const session = new Session({ command: '/nope', args: [], env: {} }, () => {})
    await session.open(folder())
    await new Promise((r) => setTimeout(r, 50))
    expect(session.state.status).toBe('error')
  })

  it('ignores actions with no agent', async () => {
    const session = new Session({ command: 'x', args: [], env: {} }, () => {})
    await session.prompt('hi')
    await session.stop()
    await session.setMode('plan')
    session.answer('1', 'yes')
    session.dispose()
    expect(session.state.status).toBe('idle')
  })
})

describe('model and thinking', () => {
  const start = async (env: Record<string, string> = {}, wanted = {}) => {
    const made = fakeSession(env)
    await made.session.open(folder(), undefined, wanted)
    return made
  }
  const current = (s: ThreadState) => [s.settings.model?.current, s.settings.thinking?.current]
  const reply = (s: ThreadState) => s.items.flatMap((i) => (i.kind === 'agent' ? [i.text] : [])).at(-1)

  it('offers models with their provider and name apart, whatever the agent calls its options', async () => {
    const { session } = await start()
    const { model, thinking } = session.state.settings
    expect(current(session.state)).toEqual(['acme/swift', 'medium'])
    expect(model!.choices.slice(0, 3).map((c) => [c.provider, c.name])).toEqual([['acme', 'Swift 2'], ['acme', 'Deep 2'], ['cloud', '@cf/org/tiny-1']])
    expect(thinking!.id).toBe('effort')
    session.dispose()
  })

  it('names Ollama models by their id, and keeps what Ollama says about them', async () => {
    const { session } = await start({ FAKE_OLLAMA: '1' })
    const ollama = session.state.settings.model!.choices.filter((c) => c.provider === 'ollama')
    expect(ollama.map((c) => [c.name, c.detail])).toEqual([
      ['glm-5.3:cloud', 'Cloud via server · Vision'], ['deepseek-v4.1-flash:1214', 'Cloud · Vision'],
      ['gemma4:31b', 'local · Vision'], ['gemma4:31b', 'Cloud · Vision'],
    ])
    session.dispose()
  })

  it('shows one control for thinking, not the same levels as modes too', async () => {
    const { session } = await start({ FAKE_THINKING: '1' })
    expect(session.state).toMatchObject({ modes: [], mode: null })
    expect(session.state.settings.thinking!.choices.map((c) => c.name)).toEqual(['low', 'medium', 'high'])
    session.dispose()
  })

  it('switches, follows the levels the new model has, and the next turn uses them', async () => {
    const { session } = await start()
    expect(await session.setOption('model', 'acme/deep')).toBeNull()
    expect(current(session.state)).toEqual(['acme/deep', 'high'])
    expect(await session.setOption('thinking', 'max')).toBeNull()
    expect(session.state.items).toEqual([])
    await session.prompt('which model')
    expect(reply(session.state)).toBe('acme/deep max')
    session.dispose()
  })

  it('keeps the old model when a switch fails, adding nothing to the thread', async () => {
    const { session } = await start()
    expect(await session.setOption('model', 'cloud/broken')).toBe('Could not switch: No API key for cloud')
    expect(await session.setOption('model', 'not/offered')).toBe('That choice is no longer offered.')
    expect(current(session.state)).toEqual(['acme/swift', 'medium'])
    expect(session.state).toMatchObject({ status: 'ready', items: [] })
    session.dispose()
    expect(await session.setOption('model', 'acme/deep')).toBe('Wait for the agent to be ready.')
  })

  it('runs a prompt sent during a switch on the new model', async () => {
    const { session } = await start({ FAKE_SLOW_SWITCH: '200' })
    const first = session.setOption('model', 'acme/deep')
    const second = session.setOption('thinking', 'high')
    await session.prompt('which model')
    expect(reply(session.state)).toBe('acme/deep high')
    expect([await first, await second]).toEqual([null, null])
    session.dispose()
  })

  it('can be stopped, or closed, while a switch is still on its way', async () => {
    const { session } = await start({ FAKE_SLOW_SWITCH: '200' })
    void session.setOption('model', 'acme/deep')
    const turn = session.prompt('which model')
    await session.stop()
    await turn
    expect(session.state).toMatchObject({ status: 'ready', items: [{ kind: 'user' }, { kind: 'notice', text: 'Stopped.' }] })
    void session.setOption('model', 'acme/swift')
    const cut = session.prompt('never sent')
    session.dispose()
    await cut
    expect(reply(session.state)).toBeUndefined()
  })

  it('applies what is wanted before the thread is ready, model first', async () => {
    const { session } = await start({}, { model: 'acme/deep', thinking: 'max' })
    expect(current(session.state)).toEqual(['acme/deep', 'max'])
    session.dispose()
  })

  it.each([
    [{ model: 'cloud/broken', thinking: 'low' }, ['acme/swift', 'low']],
    [{ model: 'gone/model', thinking: 'max' }, ['acme/swift', 'medium']],
  ])('stays usable when %j cannot be applied', async (wanted, result) => {
    const { session } = await start({}, wanted)
    expect(current(session.state)).toEqual(result)
    expect(session.state.status).toBe('ready')
    session.dispose()
  })

  it('follows a model change the agent makes by itself', async () => {
    const { session } = await start()
    await session.prompt('downgrade')
    expect(current(session.state)).toEqual(['acme/deep', 'medium'])
    session.dispose()
  })

  it('manages an agent that offers neither', async () => {
    const { session } = await start({ FAKE_NO_OPTIONS: '1' }, { model: 'acme/deep' })
    expect(session.state).toMatchObject({ status: 'ready', settings: { model: null, thinking: null } })
    session.dispose()
  })
})

describe('what tools did', () => {
  const tools = (s: ThreadState) => s.items.flatMap((i) => (i.kind === 'tool' ? [i] : []))
  const start = async () => {
    const made = fakeSession()
    const dir = folder()
    await made.session.open(dir)
    return { ...made, dir }
  }

  it('records verb, file and lines changed, with paths inside the folder made short', async () => {
    const { session, until } = await start()
    const turn = session.prompt('toolrows')
    const asked = await until((s) => s.permissions.length === 1)
    expect(tools(asked).map((t) => [t.verb, t.target, t.added, t.removed, t.status])).toEqual([
      ['Read', 'src/auth/guard.ts', undefined, undefined, 'completed'],
      ['Search', '"redirectTo" in src', undefined, undefined, 'completed'],
      ['Edit', 'src/auth/guard.ts', 2, 1, 'completed'],
      ['Write', 'refused.txt', 1, 0, 'failed'],
      ['Run', 'pnpm test src/auth --run', undefined, undefined, 'in_progress'],
    ])
    expect(asked.permissions[0]).toMatchObject({ title: 'Run this command?', detail: 'pnpm test src/auth --run' })
    session.answer(asked.permissions[0]!.id, 'yes')
    await turn
    session.dispose()
  })

  it.each([
    ['edit question', 'Edit this file?', 'a.txt'],
    ['delete question', 'Delete this file?', 'a.txt'],
  ])('turns %s into a short question with the path beneath', async (prompt, title, file) => {
    const { session, until } = await start()
    const turn = session.prompt(prompt)
    const asked = await until((s) => s.permissions.length === 1)
    expect(asked.permissions[0]!.title).toBe(title)
    expect(asked.permissions[0]!.detail!.endsWith(file)).toBe(true)
    session.answer(asked.permissions[0]!.id, 'no')
    await turn
    session.dispose()
  })

  it('asks to approve a plan', async () => {
    const { session, until } = await start()
    const turn = session.prompt('plan')
    const asked = await until((s) => s.permissions.length === 1)
    expect(asked.permissions[0]).toMatchObject({ title: 'Approve this plan?', detail: null })
    session.answer(asked.permissions[0]!.id, 'no')
    await turn
    session.dispose()
  })

  it('marks an expired login, keeping what the agent said', async () => {
    const { session } = await start()
    await session.prompt('signin')
    expect(session.state.items.at(-1)).toMatchObject({
      kind: 'notice', signIn: { provider: 'anthropic' },
      text: 'The turn failed: Authentication required: OAuth refresh failed for anthropic: Anthropic token refresh request failed.',
    })
    await session.prompt('fail')
    expect(session.state.items.at(-1)).not.toHaveProperty('signIn')
    session.dispose()
  })
})

describe('agent command', () => {
  it('drops nesting markers and keeps credentials', () => {
    const env = cleanEnv({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CODE_OAUTH_TOKEN: 't', ANTHROPIC_API_KEY: 'k' })
    expect(Object.keys(env)).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'])
  })

  it('runs the pi adapter through the gated launcher', () => {
    const made = agentCommand('pi', {}, '/electron')
    expect(made).toMatchObject({ command: '/electron', args: [piAdapterPath()], name: 'pi' })
    expect(made.env['PI_ACP_PI_COMMAND']).toBe(piLauncherPath())
    expect(made.env['ELECTRON_RUN_AS_NODE']).toBe('1')
    accessSync(piLauncherPath(), constants.X_OK)
  })

  it('runs the Claude adapter when asked', () => {
    const made = agentCommand('claude', {}, '/electron')
    expect(made).toMatchObject({ command: '/electron', args: [claudeAdapterPath()] })
    expect(made.env['ELECTRON_RUN_AS_NODE']).toBe('1')
  })

  it('accepts another agent command', () => {
    expect(agentCommand('pi', { PLANFLOW_AGENT: '["opencode","acp"]' }, '/e')).toMatchObject({ command: 'opencode', args: ['acp'] })
  })
})

describe('a prompt sent while the agent is starting', () => {
  const starting = (env: Record<string, string> = {}) => {
    const session = new Session(agentCommands({ ...process.env, ...env, PLANFLOW_AGENT: JSON.stringify(['node', FAKE]) }, process.execPath).pi, () => {})
    sessions.push(session)
    return { session, opened: session.open(folder()) }
  }

  it('is in the thread at once, and goes as soon as the agent is ready', async () => {
    const { session, opened } = starting({ FAKE_SLOW: '200' })
    await session.prompt('hello')
    await session.prompt('a second one waits for its turn')
    expect(session.state).toMatchObject({ status: 'starting', queued: 'hello', items: [{ kind: 'user', text: 'hello' }] })
    await opened
    await vi.waitFor(() => expect(session.state.status).toBe('ready'))
    expect(session.state).toMatchObject({ queued: null, unsent: null, items: [{ kind: 'user' }, { kind: 'agent', text: 'You said: hello' }] })
  })

  it('runs on a model picked after it was sent', async () => {
    const { session, opened } = starting({ FAKE_SLOW: '200' })
    await opened
    await vi.waitFor(() => expect(session.state.status).toBe('ready'))
    const known = session.state.settings
    const again = session.open(folder(), undefined, {}, known)
    await session.prompt('which model')
    void session.setOption('model', 'acme/deep')
    await again
    await vi.waitFor(() => expect(session.state.status).toBe('ready'))
    expect(last(session)).toMatchObject({ text: 'acme/deep high' })
  })

  it('can be stopped before it goes, and is handed back', async () => {
    const { session, opened } = starting({ FAKE_SLOW: '200' })
    await session.prompt('never mind')
    await session.stop()
    expect(session.state).toMatchObject({ queued: null, unsent: 'never mind' })
    expect(last(session)).toMatchObject({ kind: 'notice', text: 'Stopped before it was sent.' })
    await opened
    expect(session.state).toMatchObject({ status: 'ready' })
    expect(session.state.items.map((i) => i.kind)).toEqual(['user', 'notice'])
  })

  it('is handed back if the agent cannot start', async () => {
    const { session, opened } = starting({ FAKE_BOOT_FAIL: '1' })
    await session.prompt('hello')
    await opened
    await vi.waitFor(() => expect(session.state.status).toBe('error'))
    expect(session.state).toMatchObject({ queued: null, unsent: 'hello' })
    expect(last(session)).toMatchObject({ kind: 'notice', text: 'Not sent: the agent could not start.' })
  })
})
