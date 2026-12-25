// Loaded into pi by Plan Flow. pi runs tools without asking; this asks first.

/** The part of pi's extension API used here, typed locally so pi is not a dependency. */
interface Pi {
  on(event: 'tool_call', handler: (
    event: { toolName: string; input: Record<string, unknown> },
    ctx: { hasUI: boolean; ui: { select(title: string, options: string[]): Promise<string | undefined> } },
  ) => Promise<{ block: true; reason: string } | undefined>): void
}

/** Built-ins that only look. Everything else asks, including other extensions' tools. */
const READ_ONLY = new Set(['read', 'grep', 'find', 'ls'])
const ALLOW = 'Allow once'

/** A question on the first line, then verbatim all of what is being approved. */
export function describe(tool: string, input: Record<string, unknown>): string {
  if (tool === 'bash' && typeof input['command'] === 'string') return `Run this command?\n${input['command']}`
  if ((tool === 'write' || tool === 'edit') && typeof input['path'] === 'string') {
    return `${tool === 'write' ? 'Write' : 'Edit'} this file?\n${input['path']}`
  }
  return `Use ${tool}?\n${JSON.stringify(input)}`
}

export default function (pi: Pi) {
  pi.on('tool_call', async (event, ctx) => {
    if (READ_ONLY.has(event.toolName)) return undefined
    const choice = ctx.hasUI
      ? await ctx.ui.select(describe(event.toolName, event.input), ['Reject', ALLOW])
      : undefined
    // Anything but a clear yes blocks: rejected, cancelled, or nobody to ask.
    return choice === ALLOW ? undefined : { block: true, reason: 'The user did not allow this. Do not try another way.' }
  })
}
