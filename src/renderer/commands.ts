import type { ComponentType } from 'react'

export interface Command {
  id: string
  title: string
  /** Shown beside the title, and searched with it. */
  hint?: string
  /** A heading printed before the first entry of each group. */
  group?: string
  current?: boolean
  icon?: ComponentType<{ 'aria-hidden'?: boolean }>
  /** "mod+k", "mod+shift+p", "ctrl+`" or "escape". mod is ⌘ on macOS, Ctrl elsewhere. */
  key?: string
  enabled?: () => boolean
  run: () => void
}

type Keys = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>

const isMac = (): boolean => /Mac/.test(globalThis.navigator?.platform ?? '')

export function matches(binding: string, event: Keys, mac = isMac()): boolean {
  const parts = binding.split('+')
  const key = parts.pop()!
  return event.key.toLowerCase() === key
    && event.metaKey === (mac && parts.includes('mod'))
    && event.ctrlKey === (parts.includes('ctrl') || (!mac && parts.includes('mod')))
    && event.shiftKey === parts.includes('shift')
    && !event.altKey
}

export function find(commands: Command[], event: Keys): Command | undefined {
  return commands.find((c) => c.key && (c.enabled?.() ?? true) && matches(c.key, event))
}

export function search(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return commands.filter((c) => (c.enabled?.() ?? true) && words.every((w) => `${c.title} ${c.hint ?? ''}`.toLowerCase().includes(w)))
}

export function label(key: string): string {
  return key.split('+').map((p) => ({ ctrl: '⌃', mod: '⌘', shift: '⇧', escape: 'esc', enter: '↵' })[p] ?? p.toUpperCase()).join('')
}
