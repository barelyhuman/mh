import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Bumped when a request or message changes meaning: a daemon speaking another one is replaced at once. */
export const PROTOCOL = 1

/** What the daemon says first on every connection. */
export interface Hello { protocol: number; id: string; pid: number }

const digest = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16)

/** Where the daemon for this data folder listens. Unix socket paths are limited to about 104 bytes. */
export function socketPath(root: string): string {
  const path = join(root, 'daemon.sock')
  if (Buffer.byteLength(path) <= 100) return path
  return join(process.platform === 'darwin' ? '/tmp' : tmpdir(), `planflow-${process.getuid?.() ?? 0}-${digest(path)}.sock`)
}

/** Calls onLine for each whole line of a stream of newline-separated JSON. */
export function lines(onLine: (value: unknown) => void): (chunk: string) => void {
  let rest = ''
  return (chunk) => {
    const parts = (rest + chunk).split('\n')
    rest = parts.pop()!
    for (const part of parts) {
      try {
        onLine(JSON.parse(part))
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
      }
    }
  }
}
