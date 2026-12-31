import { DatabaseSync } from 'node:sqlite'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store, type StoredThread } from '../../src/main/store'
import { folder } from './support'

const thread = (id: string, workspace: string, text = 'hi'): StoredThread =>
  ({ id, workspace, title: text, agent: 'pi' as const, sessionId: `s-${id}`, items: [{ kind: 'user', id: 'u', text }, { kind: 'agent', id: 'a', text: 'yo' }] })

function setup() {
  const dir = folder()
  const store = new Store(dir)
  store.useWorkspace('/a')
  store.useWorkspace('/b')
  return { dir, store }
}
const count = (dir: string, table: string) => {
  const db = new DatabaseSync(join(dir, 'planflow.db'))
  const n = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!['n']
  db.close()
  return n
}

describe('store', () => {
  it('keeps threads and their items across a reopen', () => {
    const { dir, store } = setup()
    store.save(thread('1', '/a'), true)
    store.close()
    const again = new Store(dir)
    expect(again.load('1')).toEqual(thread('1', '/a'))
    expect(again.load('nope')).toBeNull()
  })

  it('puts a deleted thread back exactly as it was', () => {
    const { store } = setup()
    store.save({ ...thread('1', '/a'), chosen: { model: 'm' } }, true)
    const before = { list: store.list(), thread: store.load('1') }
    const removed = store.removeThread('1')!
    expect(store.load('1')).toBeNull()
    store.restoreThread(removed)
    expect({ list: store.list(), thread: store.load('1') }).toEqual(before)
    expect(store.removeThread('nope')).toBeNull()
  })

  it('orders by recent use, and a save without bump keeps the place', () => {
    const { store } = setup()
    store.save(thread('1', '/a'), true)
    store.save(thread('2', '/a'), true)
    store.save(thread('1', '/a', 'renamed'), false)
    expect(store.list().map((w) => w.path)).toEqual(['/b', '/a'])
    const [second, first] = store.list()[1]!.threads
    expect([second, first]).toMatchObject([{ id: '2', title: 'hi', agent: 'pi' }, { id: '1', title: 'renamed', agent: 'pi' }])
    expect(second!.used).toBeGreaterThan(first!.used)
    // Saving without a bump keeps the time of the last turn too.
    expect(first!.updated).toBeLessThanOrEqual(second!.updated!)
    store.save(thread('1', '/a'), true)
    store.useWorkspace('/a')
    expect(store.list()[0]!.threads[0]!.id).toBe('1')
  })

  it('deletes a thread with its items, and a workspace with everything in it', () => {
    const { dir, store } = setup()
    store.save(thread('1', '/a'), true)
    store.save(thread('2', '/a'), true)
    store.save(thread('3', '/b'), true)
    store.removeThread('1')
    expect(count(dir, 'items')).toBe(4)
    store.removeWorkspace('/a')
    expect(count(dir, 'threads')).toBe(1)
    expect(count(dir, 'items')).toBe(2)
  })

  it('leaves the old transcript in place when a save fails part way', () => {
    const { store } = setup()
    store.save(thread('1', '/a'), true)
    const bad = thread('1', '/a', 'changed')
    ;(bad.items[1] as { self?: unknown }).self = bad.items[1]
    expect(() => store.save(bad, true)).toThrow()
    expect(store.load('1')).toEqual(thread('1', '/a'))
  })

  it('keeps a side chat under its parent, and removes and restores the pair', () => {
    const { dir, store } = setup()
    const context = [{ kind: 'user' as const, text: 'parent' }]
    store.save(thread('p', '/a', 'parent'), true)
    store.save({ ...thread('c', '/a', 'side'), parentId: 'p', context }, true)
    expect(store.load('c')).toMatchObject({ parentId: 'p', context })
    expect(store.list().find((w) => w.path === '/a')!.threads.find((t) => t.id === 'c')).toMatchObject({ parentId: 'p' })
    expect(store.list().find((w) => w.path === '/a')!.threads.find((t) => t.id === 'c')).not.toHaveProperty('context')
    const removed = store.removeThread('p')!
    expect(store.load('p')).toBeNull()
    expect(store.load('c')).toBeNull()
    expect(count(dir, 'items')).toBe(0)
    store.restoreThread(removed)
    expect(store.load('p')).toMatchObject({ items: thread('p', '/a', 'parent').items })
    expect(store.load('c')).toMatchObject({ parentId: 'p', context, items: thread('c', '/a', 'side').items })
    store.close()
  })

  it('sets a damaged database aside and starts again', () => {
    const dir = folder()
    writeFileSync(join(dir, 'planflow.db'), 'this is not sqlite'.repeat(100))
    const store = new Store(dir)
    expect(store.list()).toEqual([])
    expect(readdirSync(dir).some((f) => f.startsWith('planflow.db.broken-'))).toBe(true)
  })

  it('does not throw away a database it merely cannot open', () => {
    const dir = folder()
    writeFileSync(join(dir, 'blocker'), '')
    expect(() => new Store(join(dir, 'blocker'))).toThrow()
  })
})

it('reads a version 1 database, whose threads were all Claude’s', () => {
  const dir = folder()
  const db = new DatabaseSync(join(dir, 'planflow.db'))
  db.exec(`CREATE TABLE workspaces (path TEXT PRIMARY KEY, used INTEGER NOT NULL);
    CREATE TABLE threads (id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(path) ON DELETE CASCADE, title TEXT NOT NULL, session_id TEXT NOT NULL, used INTEGER NOT NULL);
    INSERT INTO workspaces VALUES ('/w', 1); INSERT INTO threads VALUES ('old', '/w', 'before pi', 's', 1); PRAGMA user_version = 1;`)
  db.close()
  const store = new Store(dir)
  expect(store.load('old')).toMatchObject({ agent: 'claude', sessionId: 's' })
  expect(store.list()[0]!.threads[0]).not.toHaveProperty('updated')
  store.save({ id: 'new', workspace: '/w', agent: 'pi', title: 'after', sessionId: 'p', items: [] }, true)
  expect(store.list()[0]!.threads.map((t) => t.agent)).toEqual(['pi', 'claude'])
  store.close()
})
