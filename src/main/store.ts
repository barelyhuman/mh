import { mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import type { AgentName, Chosen, Item, OptionKind, Settings } from '../shared/thread'

export interface StoredThread { id: string; workspace: string; agent: AgentName; title: string; sessionId: string; items: Item[]; chosen?: Chosen }
export interface StoredWorkspace { path: string; threads: { id: string; title: string; agent: AgentName; used: number; updated?: number }[] }

export interface RemovedThread { row: Record<string, SQLOutputValue>; items: Record<string, SQLOutputValue>[] }

const VERSION = 4
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS workspaces (path TEXT PRIMARY KEY, used INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    workspace TEXT NOT NULL REFERENCES workspaces(path) ON DELETE CASCADE,
    title TEXT NOT NULL,
    session_id TEXT NOT NULL,
    used INTEGER NOT NULL,
    agent TEXT NOT NULL DEFAULT 'claude',
    chosen TEXT,
    updated INTEGER
  );
  CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS items (
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (thread_id, position)
  );
  PRAGMA user_version = ${VERSION};
`

function connect(file: string): DatabaseSync {
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA foreign_keys = ON')
    db.exec(SCHEMA)
    // Version 1 had no agent column: every thread it saved was Claude's.
    const columns = db.prepare('PRAGMA table_info(threads)').all().map((c) => c['name'])
    if (!columns.includes('agent')) db.exec("ALTER TABLE threads ADD COLUMN agent TEXT NOT NULL DEFAULT 'claude'")
    // Before version 3 a thread had no model of its own.
    if (!columns.includes('chosen')) db.exec('ALTER TABLE threads ADD COLUMN chosen TEXT')
    // Before version 4 there was no record of when; those threads show no age.
    if (!columns.includes('updated')) db.exec('ALTER TABLE threads ADD COLUMN updated INTEGER')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

const agentName = (value: unknown): AgentName => (value === 'pi' ? 'pi' : 'claude')

export class Store {
  private db: DatabaseSync

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true })
    const file = join(directory, 'planflow.db')
    try {
      this.db = connect(file)
    } catch (error) {
      // Only a damaged file is set aside. Anything else (locked, no access) must surface.
      if (!/not a database|malformed/i.test(String(error))) throw error
      renameSync(file, `${file}.broken-${Date.now()}`)
      rmSync(`${file}-journal`, { force: true })
      this.db = connect(file)
    }
  }

  /** A counter, not a clock, so ordering never ties. */
  private next(table: 'workspaces' | 'threads'): number {
    return Number(this.db.prepare(`SELECT COALESCE(MAX(used), 0) + 1 AS n FROM ${table}`).get()!['n'])
  }

  private transaction(work: () => void): void {
    this.db.exec('BEGIN')
    try {
      work()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  useWorkspace(path: string): void {
    this.db.prepare('INSERT INTO workspaces (path, used) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET used = excluded.used')
      .run(path, this.next('workspaces'))
  }

  /** Most recently used first, both levels. */
  list(): StoredWorkspace[] {
    const threads = this.db.prepare('SELECT id, title, agent, used, updated FROM threads WHERE workspace = ? ORDER BY used DESC')
    return this.db.prepare('SELECT path FROM workspaces ORDER BY used DESC').all().map((row) => ({
      path: String(row['path']),
      threads: threads.all(String(row['path'])).map((t) => ({
        id: String(t['id']), title: String(t['title']), agent: agentName(t['agent']), used: Number(t['used']),
        ...(t['updated'] === null ? {} : { updated: Number(t['updated']) }),
      })),
    }))
  }

  /** `bump` moves the thread to the top; opening one should not. */
  save(thread: StoredThread, bump: boolean): void {
    this.transaction(() => {
      const existing = this.db.prepare('SELECT used FROM threads WHERE id = ?').get(thread.id)
      const used = bump || !existing ? this.next('threads') : Number(existing['used'])
      // An agent that is still opening reports no choice; keep the one already stored.
      this.db.prepare(`INSERT INTO threads (id, workspace, title, session_id, used, agent, chosen, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET title = excluded.title, session_id = excluded.session_id, used = excluded.used,
        chosen = COALESCE(excluded.chosen, chosen), updated = COALESCE(excluded.updated, updated)`)
        .run(thread.id, thread.workspace, thread.title, thread.sessionId, used, thread.agent, thread.chosen ? JSON.stringify(thread.chosen) : null, bump ? Date.now() : null)
      this.db.prepare('DELETE FROM items WHERE thread_id = ?').run(thread.id)
      const insert = this.db.prepare('INSERT INTO items (thread_id, position, data) VALUES (?, ?, ?)')
      thread.items.forEach((item, position) => insert.run(thread.id, position, JSON.stringify(item)))
    })
  }

  load(id: string): StoredThread | null {
    const row = this.db.prepare('SELECT workspace, title, session_id, agent, chosen FROM threads WHERE id = ?').get(id)
    if (!row) return null
    const items = this.db.prepare('SELECT data FROM items WHERE thread_id = ? ORDER BY position').all(id)
      .map((i) => JSON.parse(String(i['data'])) as Item)
    return { id, workspace: String(row['workspace']), agent: agentName(row['agent']), title: String(row['title']), sessionId: String(row['session_id']), items,
      ...(row['chosen'] ? { chosen: JSON.parse(String(row['chosen'])) as Chosen } : {}) }
  }

  private preference(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM preferences WHERE key = ?').get(key)
    return row ? String(row['value']) : undefined
  }

  /** Models last picked for an agent, newest first. */
  recent(agent: AgentName): string[] {
    return JSON.parse(this.preference(`recent:${agent}`) ?? '[]') as string[]
  }

  /** What a new thread of this agent starts with. */
  lastChoice(agent: AgentName): Chosen {
    return { model: this.recent(agent)[0], thinking: this.preference(`thinking:${agent}`) }
  }

  /** Keeps what the user picked. */
  remember(agent: AgentName, kind: OptionKind, value: string): void {
    const [key, stored] = kind === 'thinking'
      ? [`thinking:${agent}`, value]
      : [`recent:${agent}`, JSON.stringify([value, ...this.recent(agent).filter((v) => v !== value)].slice(0, 3))]
    this.prefer(key, stored)
  }

  private prefer(key: string, value: string): void {
    this.db.prepare('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  /** The models and levels an agent last offered, to show while the next one starts. */
  offered(agent: AgentName): Settings | undefined {
    const stored = this.preference(`options:${agent}`)
    return stored ? JSON.parse(stored) as Settings : undefined
  }

  rememberOffered(agent: AgentName, settings: Settings): void {
    this.prefer(`options:${agent}`, JSON.stringify(settings))
  }

  /** Returns what was removed, so that it can be put back exactly. */
  removeThread(id: string): RemovedThread | null {
    const row = this.db.prepare('SELECT * FROM threads WHERE id = ?').get(id)
    if (!row) return null
    const items = this.db.prepare('SELECT * FROM items WHERE thread_id = ?').all(id)
    this.db.prepare('DELETE FROM threads WHERE id = ?').run(id)
    return { row, items }
  }

  restoreThread({ row, items }: RemovedThread): void {
    const insert = (table: string, values: Record<string, SQLOutputValue>): void => {
      const names = Object.keys(values)
      this.db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...Object.values(values))
    }
    this.transaction(() => {
      insert('threads', row)
      for (const item of items) insert('items', item)
    })
  }

  removeWorkspace(path: string): void {
    this.db.prepare('DELETE FROM workspaces WHERE path = ?').run(path)
  }

  close(): void {
    this.db.close()
  }
}
