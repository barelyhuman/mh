// The daemon process: agents live here, and outlive the app. Run by Electron as plain Node.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentCommands } from './agent'
import { serve } from './server'

const root = process.env['PLANFLOW_HOME'] || join(homedir(), '.planflow')
const server = await serve({
  root,
  commands: agentCommands(process.env, process.execPath),
  id: process.env['PLANFLOW_DAEMON_ID'] ?? '',
  threads: { spares: true },
  onExit: () => process.exit(0),
})
if (!server) process.exit(0)
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void server.close().then(() => process.exit(0)))
