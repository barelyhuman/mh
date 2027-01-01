import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { McpServer } from '@agentclientprotocol/sdk'

/** What an extension registers to be started for an agent: a stdio MCP server. */
export interface McpServerConfig {
  command: string
  args?: string[]
  env?: Record<string, string>
}

/** Registered servers by id. */
export type McpServers = Record<string, McpServerConfig>

/** Kept in the data folder, where the agents' daemon reads what the app registers. */
export function mcpServersFile(root: string): string {
  return join(root, 'mcp-servers.json')
}

/** Empty when there is nothing registered yet, and when the file is unreadable. */
export function readMcpServers(root: string): McpServers {
  try {
    const servers = JSON.parse(readFileSync(mcpServersFile(root), 'utf8')) as Record<string, McpServerConfig>
    if (typeof servers !== 'object' || servers === null || Array.isArray(servers)) return {}
    return servers
  } catch {
    return {}
  }
}

export function writeMcpServers(root: string, servers: McpServers): void {
  const file = mcpServersFile(root)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(servers, null, 2)}\n`)
}

/** The config an extension registered, or an error when it is not a server the agent can be started with. */
export function mcpServerConfig(input: unknown): McpServerConfig {
  const config = (typeof input === 'object' && input !== null ? input : {}) as Partial<McpServerConfig>
  if (typeof config.command !== 'string' || !config.command.trim()) {
    throw new Error('an MCP server needs a command string')
  }
  if (config.args !== undefined && (!Array.isArray(config.args) || !config.args.every((arg) => typeof arg === 'string'))) {
    throw new Error('the args of an MCP server must be an array of strings')
  }
  if (config.env !== undefined && (typeof config.env !== 'object' || config.env === null
    || !Object.entries(config.env).every(([name, value]) => typeof name === 'string' && typeof value === 'string'))) {
    throw new Error('the env of an MCP server must be a record of strings')
  }
  return {
    command: config.command,
    ...(config.args?.length ? { args: [...config.args] } : {}),
    ...(config.env && Object.keys(config.env).length ? { env: { ...config.env } } : {}),
  }
}

/** The shape the ACP protocol hands an agent: stdio servers with a name and env pairs. */
export function acpServers(servers: McpServers): McpServer[] {
  return Object.entries(servers).map(([name, config]) => ({
    name,
    command: config.command,
    // The protocol wants both arrays, even when they are empty.
    args: [...(config.args ?? [])],
    env: Object.entries(config.env ?? {}).map(([envName, value]) => ({ name: envName, value })),
  }))
}
