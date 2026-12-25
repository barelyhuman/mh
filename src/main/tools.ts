import type { ToolDetail } from '../shared/thread'

/** The parts of an ACP tool call that say what it does. Agents send them a few at a time. */
export interface ToolUpdate {
  title?: string | null
  kind?: string | null
  name?: unknown
  locations?: { path: string }[] | null
  rawInput?: unknown
  content?: unknown[] | null
}

export interface Call {
  kind?: string
  /** The first name the agent gave, which for some is the tool itself. */
  first?: string
  title?: string
  path?: string
  command?: string
  pattern?: string
  url?: string
  changes?: { oldText: string | null; newText: string }[]
}

/** Names agents use before they know what the call is about. */
const PLACEHOLDER = /^(bash|terminal|read|read file|edit|write|grep|search|preparing .*…)$/i

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

export function merge(call: Call, update: ToolUpdate): Call {
  const input = (update.rawInput ?? {}) as Record<string, unknown>
  const changes = (update.content ?? []).flatMap((c) => {
    const part = c as { type?: string; oldText?: unknown; newText?: unknown }
    return part.type === 'diff' && typeof part.newText === 'string' ? [{ oldText: text(part.oldText) ?? null, newText: part.newText }] : []
  })
  return {
    kind: update.kind ?? call.kind,
    first: call.first ?? text(update.name) ?? text(update.title),
    title: update.title ?? call.title,
    path: text(input['path']) ?? text(input['file_path']) ?? update.locations?.[0]?.path ?? call.path,
    command: text(input['command']) ?? call.command,
    pattern: text(input['pattern']) ?? call.pattern,
    url: text(input['url']) ?? call.url,
    // A later diff replaces the earlier one: it is the more complete.
    changes: changes.length ? changes : call.changes,
  }
}

const VERBS: Record<string, string> = { read: 'Read', edit: 'Edit', delete: 'Delete', move: 'Move', search: 'Search', execute: 'Run', fetch: 'Fetch' }

/** `short` makes a path relative to the open folder. A command is never touched. */
export function detail(call: Call, short: (path: string) => string): ToolDetail {
  let verb = VERBS[call.kind ?? '']
  if (!verb) return {}
  // Writing a file and editing one share a kind.
  if (verb === 'Edit' && /^write\b/i.test(call.first ?? '')) verb = 'Write'
  const named = call.title && !PLACEHOLDER.test(call.title) ? call.title : undefined
  const path = call.path === undefined ? undefined : short(call.path)
  const target = verb === 'Run' ? call.command ?? named
    : verb === 'Search' ? (call.pattern ? `"${call.pattern}"${path ? ` in ${path}` : ''}` : named && short(named))
    : verb === 'Fetch' ? call.url ?? named
    : path ?? (named && short(named))
  return { verb, target: target ?? '', ...(call.changes && count(call.changes)) }
}

/** Lines added and removed. */
export function count(changes: { oldText: string | null; newText: string }[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const { oldText, newText } of changes) {
    let before = lines(oldText ?? '')
    let after = lines(newText)
    // Some agents send whole files: drop what did not change at either end first.
    let start = 0
    while (start < before.length && start < after.length && before[start] === after[start]) start++
    let end = 0
    while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
    before = before.slice(start, before.length - end)
    after = after.slice(start, after.length - end)
    const kept = common(before, after)
    added += after.length - kept
    removed += before.length - kept
  }
  return { added, removed }
}

function lines(value: string): string[] {
  return value ? value.replace(/\n$/, '').split('\n') : []
}

/** Length of the longest common subsequence, in one row of memory. */
function common(a: string[], b: string[]): number {
  // Far apart and very long: count it all as changed rather than stall the app.
  if (a.length * b.length > 4_000_000) return 0
  const row = new Array<number>(b.length + 1).fill(0)
  for (const line of a) {
    let diagonal = 0
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!
      row[j] = line === b[j - 1] ? diagonal + 1 : Math.max(above, row[j - 1]!)
      diagonal = above
    }
  }
  return row[b.length]!
}
