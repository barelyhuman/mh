import { describe, expect, it } from 'vitest'
import { count, detail, merge, type Call, type ToolUpdate } from '../../src/main/tools'
import { age } from '../../src/renderer/age'

const short = (path: string) => path.replace('/work/', '')
/** As the app sees it: several partial updates for one call. */
const row = (...updates: ToolUpdate[]) => detail(updates.reduce<Call>(merge, {}), short)
const diff = (oldText: string | null, newText: string) => ({ type: 'diff', path: 'a', oldText, newText })

// The shapes below are what pi-acp and claude-agent-acp actually send.
describe('tool rows', () => {
  it('names a read and its file, not the placeholder title', () => {
    expect(row({ title: 'read', kind: 'read' }, { locations: [{ path: '/work/a.txt' }], rawInput: { path: 'a.txt' } })).toEqual({ verb: 'Read', target: 'a.txt' })
    expect(row({ title: 'Read File', name: 'Read', kind: 'read', rawInput: {} })).toEqual({ verb: 'Read', target: '' })
    expect(row({ kind: 'read' }, { title: 'Read the docs' })).toEqual({ verb: 'Read', target: 'Read the docs' })
  })

  it('shows a command as written, never shortened', () => {
    expect(row({ title: 'bash', kind: 'execute' }, { kind: 'execute', title: 'rm -rf /work/x' })).toEqual({ verb: 'Run', target: 'rm -rf /work/x' })
    expect(row({ title: 'Terminal', kind: 'execute' }, { rawInput: { command: 'ls /work/' } })).toEqual({ verb: 'Run', target: 'ls /work/' })
  })

  it('counts an edit the same whether the agent sends a fragment or the whole file', () => {
    const claude = row({ title: 'Edit', name: 'Edit', kind: 'edit' }, { content: [diff('two\n', 'two point five\nextra\n')], rawInput: { file_path: '/work/a.txt' } })
    const pi = row({ title: 'edit', kind: 'edit' }, { rawInput: { path: 'a.txt' } }, { content: [diff('one\ntwo\nthree\n', 'one\ntwo point five\nextra\nthree\n')] })
    expect(claude).toEqual({ verb: 'Edit', target: 'a.txt', added: 2, removed: 1 })
    expect(pi).toEqual(claude)
  })

  it('tells writing a file from editing one', () => {
    expect(row({ title: 'write', kind: 'edit' }, { rawInput: { path: 'b.txt' }, content: [diff(null, 'hi')] })).toEqual({ verb: 'Write', target: 'b.txt', added: 1, removed: 0 })
    expect(row({ title: 'Preparing file…', name: 'Write', kind: 'edit' })).toEqual({ verb: 'Write', target: '' })
  })

  it('says what was searched and fetched', () => {
    expect(row({ kind: 'search', rawInput: { pattern: 'redirectTo', path: '/work/src' } })).toEqual({ verb: 'Search', target: '"redirectTo" in src' })
    expect(row({ kind: 'search', rawInput: { pattern: 'x' } })).toEqual({ verb: 'Search', target: '"x"' })
    expect(row({ kind: 'search', title: 'Find /work/a' })).toEqual({ verb: 'Search', target: 'Find a' })
    expect(row({ kind: 'fetch', rawInput: { url: 'https://example.com' } })).toEqual({ verb: 'Fetch', target: 'https://example.com' })
  })

  it('leaves an unknown tool to its title', () => {
    expect(row({ title: 'advisor', kind: 'other' })).toEqual({})
    expect(row({ title: 'x' })).toEqual({})
  })
})

describe('line counts', () => {
  it('does not count unchanged lines between two changes', () => {
    expect(count([{ oldText: 'a\nb\nc\nd\ne', newText: 'A\nb\nc\nd\nE' }])).toEqual({ added: 2, removed: 2 })
  })

  it('adds up several hunks', () => {
    expect(count([{ oldText: 'a', newText: 'b' }, { oldText: null, newText: 'c\nd\n' }, { oldText: 'e', newText: '' }])).toEqual({ added: 3, removed: 2 })
  })

  it('stays quick on a very large rewrite, counting it all as changed', () => {
    const big = (p: string) => Array.from({ length: 3000 }, (_, i) => `${p}${i}`).join('\n')
    expect(count([{ oldText: big('a'), newText: big('b') }])).toEqual({ added: 3000, removed: 3000 })
  })
})

it('writes ages as short as a row needs', () => {
  const minute = 60_000
  expect([0, 5, 90, 26 * 60, 15 * 24 * 60].map((m) => age(0, m * minute))).toEqual(['now', '5m', '1h', '1d', '2w'])
})
