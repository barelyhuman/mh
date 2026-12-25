import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import type { Choice, Setting, Settings } from '../shared/thread'

/** The model and thinking level an agent offers, from its ACP config options. */
export function settings(options: SessionConfigOption[] | null | undefined): Settings {
  return { model: find(options, 'model'), thinking: find(options, 'thought_level') }
}

// By category: agents name the same option differently ("effort", "thought_level").
function find(options: SessionConfigOption[] | null | undefined, category: string): Setting | null {
  const option = options?.find((o) => o.category === category)
  if (option?.type !== 'select') return null
  const flat = option.options.flatMap((o) => ('options' in o ? o.options : [o]))
  const choices = flat.map((o) => choice(o.value, o.name, o.description ?? null, category))
  return choices.length ? { id: option.id, current: String(option.currentValue), choices } : null
}

function choice(value: string, name: string, detail: string | null, category: string): Choice {
  if (category !== 'model') return { value, name: name.replace(/^Thinking: /, ''), provider: null, detail }
  // pi's values are "provider/id", and it repeats the provider in the name.
  const slash = value.indexOf('/')
  if (slash < 1) return { value, name, provider: null, detail }
  const provider = value.slice(0, slash)
  // Ollama's extension describes a model where its name belongs ("Cloud · Vision"): the id is the name.
  if (provider === 'ollama') {
    // "cloud/" says where it runs, which the description already does.
    const id = value.slice(slash + 1).replace(/^cloud\//, '')
    const about = name.startsWith('ollama/') ? name.slice(provider.length + 1) : null
    return { value, name: id, provider, detail: about ?? detail }
  }
  const short = name.startsWith(`${provider}/`) ? name.slice(provider.length + 1)
    : name.endsWith(` (${provider})`) ? name.slice(0, -provider.length - 3) : name
  return { value, name: short, provider, detail }
}
