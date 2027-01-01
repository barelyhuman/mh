// A scripted ACP agent. Keywords in the prompt choose the behaviour.
import fs from 'node:fs'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { agent, methods, ndJsonStream, PROTOCOL_VERSION, RequestError } from '@agentclientprotocol/sdk'

if (process.env.FAKE_PID_FILE) fs.writeFileSync(process.env.FAKE_PID_FILE, String(process.pid))
if (process.env.FAKE_BOOT_FAIL) { process.stderr.write('not logged in'); process.exit(3) }

let cwd = ''
let sessionId = ''
let resumed = false
// FAKE_THINKING: like pi, whose "modes" are thinking levels.
const thinking = process.env.FAKE_THINKING
const offered = thinking
  ? ['low', 'medium', 'high'].map((id) => ({ id, name: `Thinking: ${id}` }))
  : [{ id: 'default', name: 'Ask' }, { id: 'auto', name: 'Auto' }, { id: 'plan', name: 'Plan' }]
const modes = () => ({ currentModeId: mode, availableModes: offered })
// Model and thinking, offered the way ACP agents do. FAKE_NO_OPTIONS: an agent with neither.
const MODELS = [
  ['acme/swift', 'acme/Swift 2'], ['acme/deep', 'acme/Deep 2'],
  // Like Cloudflare's: slashes inside the id, and no display name.
  ['cloud/@cf/org/tiny-1', '@cf/org/tiny-1 (cloud)'], ['cloud/broken', 'cloud/Broken'],
  ...Array.from({ length: 30 }, (_, i) => [`zoo/animal-${i + 1}`, `zoo/Animal ${i + 1}`]),
  // Like Ollama's: a description where the name belongs, the same for many models.
  ...(process.env.FAKE_OLLAMA ? [
    ['glm-5.3:cloud', 'Cloud via server · Vision'], ['cloud/deepseek-v4.1-flash:1214', 'Cloud · Vision'],
    // One name, two places to run it.
    ['gemma4:31b', 'local · Vision'], ['cloud/gemma4:31b', 'Cloud · Vision'],
  ].map(([id, about]) => [`ollama/${id}`, `ollama/${about}`]) : []),
].filter(([id]) => id !== process.env.FAKE_WITHOUT)
let model = 'acme/swift'
let thought = 'medium'
// Five on one model, like the real ones, to see that they fit.
const levels = () => (model === 'acme/deep' ? ['low', 'medium', 'high', 'xhigh', 'max'] : ['low', 'medium', 'high'])
const select = (id, category, currentValue, options) => ({ type: 'select', id, category, name: id, currentValue, options })
const configOptions = () => process.env.FAKE_NO_OPTIONS ? [] : [
  select('model', 'model', model, MODELS.map(([value, name]) => ({ value, name }))),
  select('effort', 'thought_level', thought, levels().map((value) => ({ value, name: thinking ? `Thinking: ${value}` : value }))),
]
let mode = process.env.FAKE_MODE ?? (thinking ? 'medium' : 'auto')
const BANNER = 'fake v1\n---\n\n## Skills\n- /somewhere/SKILL.md\n'
const chunk = (text, meta) => ({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text }, ...(meta && { _meta: meta }) })
const notify = { piAcp: { notify: { level: 'info' } } }
let cancel = () => {}
let turn = 0
// What the client gave the session as its MCP servers, to be asked about.
let mcp = []

const app = agent({ name: 'fake' })
  .onRequest(methods.agent.initialize, async () => {
    // FAKE_SLOW: long enough to see a thread that is still starting.
    if (process.env.FAKE_SLOW) await new Promise((resolve) => setTimeout(resolve, Number(process.env.FAKE_SLOW)))
    return {
    protocolVersion: PROTOCOL_VERSION,
    agentInfo: { name: 'fake', title: 'Fake Agent', version: '1' },
    // FAKE_LOAD: like pi, which can only load (and replay) a session, not resume it.
    agentCapabilities: process.env.FAKE_NO_RESUME ? {} : process.env.FAKE_LOAD ? { loadSession: true } : { sessionCapabilities: { resume: {} } },
    }
  })
  .onRequest(methods.agent.session.new, ({ params, client }) => {
    cwd = params.cwd
    mcp = params.mcpServers
    sessionId = `s-${process.pid}`
    if (!process.env.FAKE_BANNER) return { sessionId, modes: modes(), configOptions: configOptions() }
    const update = (u) => client.notify(methods.client.session.update, { sessionId, update: u })
    setTimeout(async () => {
      await update(chunk(BANNER))
      await update(chunk('Extension loaded', notify))
    }, 0)
    return { sessionId, modes: modes(), configOptions: configOptions(), _meta: { piAcp: { startupInfo: BANNER } } }
  })
  .onRequest(methods.agent.session.load, async ({ params, client }) => {
    if (process.env.FAKE_RESUME_FAIL) throw new Error('session not found')
    cwd = params.cwd
    mcp = params.mcpServers
    sessionId = params.sessionId
    resumed = true
    await client.notify(methods.client.session.update, { sessionId, update: chunk('replayed history') })
    return { modes: modes(), configOptions: configOptions() }
  })
  .onRequest(methods.agent.session.resume, ({ params }) => {
    if (process.env.FAKE_RESUME_FAIL) throw new Error('session not found')
    cwd = params.cwd
    mcp = params.mcpServers
    sessionId = params.sessionId
    resumed = true
    return { modes: modes(), configOptions: configOptions() }
  })
  .onRequest(methods.agent.session.setConfigOption, async ({ params }) => {
    // FAKE_SLOW_SWITCH: long enough to send a prompt before the switch lands.
    if (process.env.FAKE_SLOW_SWITCH) await new Promise((resolve) => setTimeout(resolve, Number(process.env.FAKE_SLOW_SWITCH)))
    if (params.value === 'cloud/broken') throw new Error('No API key for cloud; details=at login')
    if (params.configId === 'model') {
      model = params.value
      if (model === 'acme/deep' || !levels().includes(thought)) thought = 'high'
    } else thought = params.value
    return { configOptions: configOptions() }
  })
  .onRequest(methods.agent.session.setMode, ({ params }) => { mode = params.modeId; return {} })
  .onNotification(methods.agent.session.cancel, () => cancel())
  .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
    const text = params.prompt[0].text
    const update = (u) => client.notify(methods.client.session.update, { sessionId, update: u })
    const say = (t) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } })
    const ask = (toolCall, options) => client.request(methods.client.session.requestPermission, { sessionId, toolCall, options })
    const id = `t${++turn}`
    const options = [{ optionId: 'yes', name: 'Allow once', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }]

    // A banner held back until the first turn, as pi-acp can do.
    if (text.includes('late banner')) { await update(chunk(BANNER)); await say('Hello.'); return { stopReason: 'end_turn' } }
    // What the client started this session with as its MCP servers.
    if (text.includes('mcp servers')) { await update(chunk(JSON.stringify(mcp))); return { stopReason: 'end_turn' } }
    if (text.includes('notify')) { await update(chunk('Switched to another model.', notify)); await say('Done.'); return { stopReason: 'end_turn' } }
    // As pi-acp reports an expired login.
    if (text.includes('signin')) throw RequestError.authRequired({}, 'OAuth refresh failed for anthropic: Anthropic token refresh request failed. url=https://example.invalid; details=x')
    // The updates real agents send for their tools: a placeholder first, the facts after.
    if (text.includes('toolrows')) {
      const file = join(fs.realpathSync(cwd), 'src/auth/guard.ts')
      const call = (n, first, rest) => update({ sessionUpdate: 'tool_call', toolCallId: `${id}-${n}`, status: 'pending', ...first }).then(() => update({ sessionUpdate: 'tool_call_update', toolCallId: `${id}-${n}`, ...rest }))
      const changed = { type: 'diff', path: file, oldText: 'one\ntwo\nthree\n', newText: 'one\ntwo point five\nextra\nthree\n' }
      await say('I’ll read the auth guard first.')
      await call(1, { title: 'read', kind: 'read' }, { status: 'completed', rawInput: { path: file } })
      await call(2, { title: 'grep', kind: 'search' }, { status: 'completed', rawInput: { pattern: 'redirectTo', path: join(fs.realpathSync(cwd), 'src') } })
      await call(3, { title: 'Edit', name: 'Edit', kind: 'edit' }, { status: 'completed', rawInput: { file_path: file }, content: [changed] })
      await call(4, { title: 'write', kind: 'edit' }, { status: 'failed', rawInput: { path: 'refused.txt' }, content: [{ type: 'diff', path: 'refused.txt', oldText: null, newText: 'no' }] })
      await call(5, { title: 'bash', kind: 'execute' }, { title: 'pnpm test src/auth --run', status: 'pending' })
      if (text.includes('and stop')) {
        await new Promise((resolve) => { cancel = resolve })
        return { stopReason: 'cancelled' }
      }
      await update({ sessionUpdate: 'tool_call_update', toolCallId: `${id}-5`, status: 'in_progress' })
      await ask({ toolCallId: `${id}-5`, title: 'pnpm test src/auth --run', kind: 'execute', rawInput: { command: 'pnpm test src/auth --run' } }, options)
      await update({ sessionUpdate: 'tool_call_update', toolCallId: `${id}-5`, status: 'completed' })
      return { stopReason: 'end_turn' }
    }
    // Claude's kind of question: the path or command is the title.
    if (text.includes('edit question')) {
      const answer = await ask({ toolCallId: id, title: `Edit ${join(cwd, 'a.txt')}`, kind: 'edit', locations: [{ path: join(cwd, 'a.txt') }] }, [...options, { optionId: 'always', name: 'Always allow', kind: 'allow_always' }])
      await say(`answered ${answer.outcome.optionId}`)
      return { stopReason: 'end_turn' }
    }
    if (text.includes('delete question')) {
      await ask({ toolCallId: id, title: 'Delete a.txt', kind: 'delete', rawInput: { path: 'a.txt' } }, options)
      return { stopReason: 'end_turn' }
    }
    if (text.includes('longplan')) {
      const plan = `## Plan\n\n${Array.from({ length: 60 }, (_, i) => `${i + 1}. Step ${i + 1}`).join('\n')}`
      await ask({ toolCallId: id, title: 'Approve Plan', kind: 'switch_mode', rawInput: { plan } }, options)
      return { stopReason: 'end_turn' }
    }
    if (text.includes('which model')) { await say(`${model} ${thought}`); return { stopReason: 'end_turn' } }
    if (text.includes('downgrade')) {
      model = 'acme/deep'
      await update({ sessionUpdate: 'config_option_update', configOptions: configOptions() })
      await say('Moved.')
      return { stopReason: 'end_turn' }
    }
    if (text.includes('which agent')) { await say(process.env.FAKE_TAG ?? 'untagged'); return { stopReason: 'end_turn' } }
    if (text.includes('auth')) throw new Error('OAuth refresh failed; details=Error: at postJson\n    at more')
    if (text.includes('script')) {
      const command = ['set -e', ...Array.from({ length: 12 }, (_, i) => `echo step ${i + 1} of the release script`), 'rm -rf build'].join('\n')
      // As pi's gate asks: rejecting comes first.
      await ask({ toolCallId: id, title: `Run this command?\n${command}`, rawInput: { method: 'select' } }, [options[1], options[0]])
      return { stopReason: 'end_turn' }
    }
    if (text.includes('confirm')) {
      await ask({ toolCallId: id, title: 'Trust this folder?', rawInput: { method: 'confirm', message: 'It has its own settings.' } }, options)
      return { stopReason: 'end_turn' }
    }
    if (text.includes('crash')) { process.stderr.write('boom'); process.exit(1) }
    if (text.includes('fail')) throw new Error('rate limited')
    if (text.includes('slow')) {
      await say('Working on it.')
      await new Promise((resolve) => { cancel = resolve })
      return { stopReason: 'cancelled' }
    }
    if (text.includes('write')) {
      await update({ sessionUpdate: 'tool_call', toolCallId: id, title: 'Write note.txt', status: 'pending' })
      const answer = await ask({ toolCallId: id, title: 'Write note.txt' }, options)
      if (answer.outcome.outcome === 'cancelled') return { stopReason: 'cancelled' }
      const allowed = answer.outcome.optionId === 'yes'
      if (allowed) fs.writeFileSync(join(cwd, 'note.txt'), 'hello\n')
      await update({ sessionUpdate: 'tool_call_update', toolCallId: id, status: allowed ? 'completed' : 'failed' })
      await say(allowed ? 'Wrote note.txt.' : 'I did not write the file.')
      return { stopReason: 'end_turn' }
    }
    if (text.includes('plan')) {
      const answer = await ask({ toolCallId: id, title: 'Approve Plan', rawInput: { plan: '## Plan\n\n1. Add `greet.txt`\n2. Run the tests' } }, options)
      if (answer.outcome.outcome === 'selected' && answer.outcome.optionId === 'yes') {
        await update({ sessionUpdate: 'current_mode_update', currentModeId: 'default' })
        await say('Carrying out the plan.')
        return { stopReason: 'end_turn' }
      }
      return { stopReason: 'cancelled' }
    }
    if (text.includes('every element')) {
      await say([
        '# Heading one', 'A paragraph with **bold**, *italic*, ~~struck~~, `code` and a [link](https://example.com).',
        '## Heading two', 'Another paragraph, then a list.', '1. First\n2. Second\n   - nested\n     - deeper', '- a bullet\n- another', '- [x] done\n- [ ] not done',
        '### Heading three', '> A quoted line.\n>\n> And a second.', '```ts\nconst answer = 42\n```', '---',
        '| Plan | Events |\n|:--|--:|\n| Free | 1,000,000 |', '![A chart](https://example.com/chart.png)', 'שלום עולם, זוהי פסקה.', '- פריט ראשון\n- פריט שני', 'A claim.[^1]', '[^1]: Where it comes from.',
      ].join('\n\n'))
      return { stopReason: 'end_turn' }
    }
    if (text.includes('markdown')) {
      await say('## Summary\n\nA [link](https://example.com), some `code`:\n\n```ts\nconst answer = 42\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')
      return { stopReason: 'end_turn' }
    }
    if (text.includes('danger')) {
      const command = `rm -rf ${fs.realpathSync(cwd)}/`
      await update({ sessionUpdate: 'tool_call', toolCallId: id, title: command, kind: 'execute', status: 'pending' })
      await update({ sessionUpdate: 'tool_call_update', toolCallId: id, title: command })
      await ask({ toolCallId: id, title: command }, options)
      return { stopReason: 'end_turn' }
    }
    if (text.includes('paths')) {
      await update({ sessionUpdate: 'tool_call', toolCallId: id, title: `Read ${join(fs.realpathSync(cwd), 'src/a.ts')} and /etc/hosts and /backup${fs.realpathSync(cwd)}/b`, status: 'completed' })
      return { stopReason: 'end_turn' }
    }
    if (text.includes('which session')) {
      await say(`${resumed ? 'resumed' : 'new'} ${sessionId}`)
      return { stopReason: 'end_turn' }
    }
    if (text.includes('limit')) return { stopReason: 'max_tokens' }
    for (const part of ['You said: ', text]) await say(part)
    return { stopReason: 'end_turn' }
  })

app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
