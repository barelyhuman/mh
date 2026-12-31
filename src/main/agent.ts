import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AGENTS, type AgentName } from '../shared/thread'

export interface AgentCommand { command: string; args: string[]; env: NodeJS.ProcessEnv; name?: string }
export type AgentCommands = Record<AgentName, AgentCommand>

/** Markers a parent Claude Code session leaves behind. Credentials are deliberately kept. */
const NESTING = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_(ENTRYPOINT|SESSION_ID|SESSION_ATTENDED|CHILD_SESSION|CHILD_NOTES_DIR|MESSAGING_SOCKET|MESSAGING_TOKEN|EXECPATH|STARTER_READS_FOLDER_SETTINGS))$/

export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !NESTING.test(key)))
}

function packagePath(name: string): string {
  const require = createRequire(import.meta.url)
  return join(dirname(require.resolve(`${name}/package.json`)), 'dist', 'index.js')
}

export const claudeAdapterPath = (): string => packagePath('@agentclientprotocol/claude-agent-acp')
export const piAdapterPath = (): string => packagePath('pi-acp')
/** Runs the user's own pi with Plan Flow's permission gate. Same depth from src/main and out/main. */
export const piLauncherPath = (): string => fileURLToPath(new URL('../../resources/pi/pi.sh', import.meta.url))

/** PLANFLOW_AGENT (a JSON array) swaps in another ACP agent; tests use it. */
export function agentCommand(agent: AgentName, env: NodeJS.ProcessEnv, execPath: string): AgentCommand {
  const base = cleanEnv(env)
  // Electron's own binary runs the adapter as plain Node.
  base['ELECTRON_RUN_AS_NODE'] = '1'
  if (env['PLANFLOW_AGENT']) {
    const [command, ...args] = JSON.parse(env['PLANFLOW_AGENT']) as string[]
    return { command: command === 'node' ? execPath : command!, args, env: base }
  }
  if (agent === 'claude') return { command: execPath, args: [claudeAdapterPath()], env: base, name: AGENTS.claude }
  if (agent === 'opencode') return { command: 'opencode', args: ['acp'], env: base, name: AGENTS.opencode }
  return { command: execPath, args: [piAdapterPath()], env: { ...base, PI_ACP_PI_COMMAND: piLauncherPath() }, name: AGENTS.pi }
}

export const agentCommands = (env: NodeJS.ProcessEnv, execPath: string): AgentCommands =>
  ({ pi: agentCommand('pi', env, execPath), claude: agentCommand('claude', env, execPath), opencode: agentCommand('opencode', env, execPath) })
