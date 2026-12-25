import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { cleanEnv } from './agent'

/** What changes how agents behave. The rest of an environment differs on every launch. */
const RELEVANT = /^(PATH|HOME|AWS_.*|ANTHROPIC_.*|OPENAI_.*|CLOUDFLARE_.*|CLAUDE_.*|PLANFLOW_.*|PI_.*|FAKE_.*|.*_(API_KEY|TOKEN|BASE_URL))$/

/** Differs when a daemon started now would not behave like the one running. Only a hash leaves this. */
export function daemonId(env: NodeJS.ProcessEnv, code: string[]): string {
  const hash = createHash('sha256')
  const files = code.flatMap((path) => (statSync(path).isDirectory()
    ? (readdirSync(path, { recursive: true }) as string[]).map((name) => join(path, name)).filter((file) => statSync(file).isFile())
    : [path]))
  for (const file of files.sort()) hash.update(readFileSync(file))
  const relevant = Object.entries(cleanEnv(env)).filter(([key]) => RELEVANT.test(key) && key !== 'PLANFLOW_DAEMON_ID')
  hash.update(JSON.stringify(relevant.sort(([a], [b]) => a.localeCompare(b))))
  return hash.digest('hex')
}

/** Detached, in its own process group, so that quitting the app leaves it be. */
export function spawnDaemon(execPath: string, script: string, root: string, id: string, env: NodeJS.ProcessEnv): void {
  mkdirSync(root, { recursive: true })
  const file = join(root, 'daemon.log')
  let size = 0
  try { size = statSync(file).size } catch {}
  const log = openSync(file, size > 1_000_000 ? 'w' : 'a', 0o600)
  const child = spawn(execPath, [script], {
    detached: true, stdio: ['ignore', log, log], cwd: root,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', PLANFLOW_DAEMON_ID: id },
  })
  child.on('error', () => {})
  child.unref()
  closeSync(log)
}
