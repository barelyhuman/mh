import type { MenuItem, MenuItemConstructorOptions } from 'electron'
import { AGENTS, DEFAULT_AGENT, type AgentName, type AppState } from '../shared/thread'

/**
 * The menu bar. Every item sends a command id to the window, which runs the same
 * command the keyboard does. "Allow once" is deliberately not here.
 */
export function menuTemplate(send: (command: string, byKey: boolean) => void, development: boolean): MenuItemConstructorOptions[] {
  const item = (id: string, label: string, accelerator?: string): MenuItemConstructorOptions => ({
    id, label, accelerator,
    // The window hears the key too; it is told, so that it runs the command once.
    click: (_item: MenuItem, _window, event) => send(id, Boolean(event?.triggeredByAccelerator)),
  })
  const agents = (Object.keys(AGENTS) as AgentName[]).filter((agent) => agent !== DEFAULT_AGENT)
  return [
    { role: 'appMenu' },
    {
      label: 'File', submenu: [
        item('thread.new', 'New Thread', 'CmdOrCtrl+N'),
        ...agents.map((agent) => item(`thread.new.${agent}`, `New Thread with ${AGENTS[agent]}`)),
        { type: 'separator' },
        item('workspaces', 'Switch Workspace…', 'CmdOrCtrl+O'),
        { type: 'separator' },
        item('terminal.open', 'Open Terminal', 'CmdOrCtrl+T'),
        item('terminal.close', 'Close Terminal', 'CmdOrCtrl+W'),
        { type: 'separator' },
        item('thread.delete', 'Delete Thread…'),
        item('thread.restore', 'Restore Deleted Thread'),
        { type: 'separator' },
        // ⌘W closes the terminal; closing the window moves to ⇧⌘W.
        { role: 'close', accelerator: 'CmdOrCtrl+Shift+W' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View', submenu: [
        item('palette', 'Show Commands', 'CmdOrCtrl+K'),
        item('sidebar', 'Toggle Sidebar', 'CmdOrCtrl+B'),
        item('info', 'Toggle Info Pane', 'CmdOrCtrl+J'),
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' },
        ...(development ? [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }] as MenuItemConstructorOptions[] : []),
      ],
    },
    {
      label: 'Agent', submenu: [
        item('models', 'Choose Model…', 'CmdOrCtrl+Shift+M'),
        item('composer', 'Focus Prompt', 'CmdOrCtrl+L'),
        { type: 'separator' },
        item('stop', 'Stop', 'CmdOrCtrl+.'),
        { type: 'separator' },
        item('agents.restart', 'Restart Background Agents'),
      ],
    },
    { role: 'windowMenu' },
  ]
}

/** Which of the items above can be used right now. */
export function enabled(state: AppState): Record<string, boolean> {
  return {
    'thread.delete': state.workspaces.some((w) => w.threads.some((t) => t.id === state.activeId)),
    'thread.restore': Boolean(state.deleted),
    stop: state.thread.status === 'running' || Boolean(state.thread.queued),
  }
}
