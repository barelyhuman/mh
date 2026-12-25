import { describe, expect, it } from 'vitest'
import gate, { describe as title } from '../../resources/pi/gate'

type Handler = (event: { toolName: string; input: Record<string, unknown> }, ctx: unknown) => Promise<{ block: boolean } | undefined>

function load() {
  let handler!: Handler
  gate({ on: (_name: string, h: Handler) => { handler = h } } as never)
  return handler
}
const call = (tool: string, choice: string | undefined, hasUI = true) =>
  load()({ toolName: tool, input: { command: 'rm x' } }, { hasUI, ui: { select: async () => choice } })

describe('pi permission gate', () => {
  it.each(['read', 'grep', 'find', 'ls'])('lets %s look without asking', async (tool) => {
    expect(await call(tool, undefined, false)).toBeUndefined()
  })

  it.each(['bash', 'write', 'edit', 'some_extension_tool'])('asks before %s, and runs it only on a yes', async (tool) => {
    expect(await call(tool, 'Allow once')).toBeUndefined()
    expect(await call(tool, 'Reject')).toMatchObject({ block: true })
    expect(await call(tool, undefined)).toMatchObject({ block: true })
    expect(await call(tool, 'Allow once', false)).toMatchObject({ block: true })
  })

  it('names exactly what is being approved', () => {
    expect(title('bash', { command: 'a &&\nb' })).toBe('Run this command?\na &&\nb')
    expect(title('write', { path: '/p/a', content: 'x' })).toBe('Write this file?\n/p/a')
    expect(title('edit', { path: 'a' })).toBe('Edit this file?\na')
    expect(title('deploy', { to: 'prod' })).toBe('Use deploy?\n{"to":"prod"}')
  })
})
