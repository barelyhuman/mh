import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { acpServers, mcpServerConfig, mcpServersFile, readMcpServers, writeMcpServers } from '../../src/main/mcp'

describe('registered MCP servers', () => {
  const root = (): string => mkdtempSync(join(tmpdir(), 'planflow-'))

  it('reads nothing where nothing was registered', () => {
    expect(readMcpServers(root())).toEqual({})
  })

  it('keeps what was written and reads it back', () => {
    const made = root()
    const servers = { filesystem: { command: 'npx', args: ['-y', 'tool'] } }
    writeMcpServers(made, servers)
    expect(readMcpServers(made)).toEqual(servers)
    expect(JSON.parse(readFileSync(mcpServersFile(made), 'utf8'))).toEqual(servers)
  })

  it('reads nothing when the file is broken', () => {
    const made = root()
    mkdirSync(made, { recursive: true })
    writeFileSync(mcpServersFile(made), 'not JSON')
    expect(readMcpServers(made)).toEqual({})
    writeFileSync(mcpServersFile(made), JSON.stringify(['not', 'a', 'map']))
    expect(readMcpServers(made)).toEqual({})
  })

  it('keeps a registration with its args and env, and nothing that was not set', () => {
    expect(mcpServerConfig({ command: 'npx', args: ['-y', 'x'], env: { KEY: 'v' }, extra: true })).toEqual({
      command: 'npx', args: ['-y', 'x'], env: { KEY: 'v' },
    })
    expect(mcpServerConfig({ command: 'sh', args: [], env: {} })).toEqual({ command: 'sh' })
  })

  it('refuses a registration that names no server', () => {
    expect(() => mcpServerConfig({})).toThrow('command')
    expect(() => mcpServerConfig('sh')).toThrow('command')
    expect(() => mcpServerConfig({ command: 'sh', args: '-y' })).toThrow('args')
    expect(() => mcpServerConfig({ command: 'sh', args: [1] })).toThrow('args')
    expect(() => mcpServerConfig({ command: 'sh', env: { KEY: 2 } })).toThrow('env')
  })

  it('turns what is registered into the stdio shape the protocol hands an agent', () => {
    expect(acpServers({
      filesystem: { command: 'npx', args: ['-y', 'tool'], env: { HOME: '/home' } },
      tools: { command: 'sh' },
    })).toEqual([
      { name: 'filesystem', command: 'npx', args: ['-y', 'tool'], env: [{ name: 'HOME', value: '/home' }] },
      { name: 'tools', command: 'sh', args: [], env: [] },
    ])
  })
})
