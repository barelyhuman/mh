import type { ReactNode } from 'react'
import { LuCircleAlert, LuEllipsis, LuLoaderCircle, LuPlus, LuTrash2 } from 'react-icons/lu'
import type { AppState, ThreadInfo, WorkspaceInfo } from '../shared/thread'
import { age } from './age'
import { label } from './commands'
import type { Extensions } from './extensions'

interface Props {
  app: AppState
  now: number
  onNew: () => void
  onNewIn: (workspace: WorkspaceInfo) => void
  onOpen: (id: string) => void
  onRemoveThread: (thread: ThreadInfo) => void
  onThreadMenu: (thread: ThreadInfo) => void
  /** Sits in the title bar, over the sidebar. */
  toggle: ReactNode
  onRemoveWorkspace: (workspace: WorkspaceInfo) => void
  /** What extensions add to a thread's row. */
  actions: Extensions['rows']
  onActions: (thread: ThreadInfo) => void
}

export function Sidebar({ app, now, onNew, onNewIn, onOpen, onRemoveThread, onRemoveWorkspace, onThreadMenu, toggle, actions, onActions }: Props) {
  return (
    <aside className="sidebar" aria-label="Sidebar">
      <div className="drag">{toggle}</div>
      <button
        type="button" className="new-thread" onClick={onNew}
        aria-current={!app.workspaces.some((w) => w.threads.some((t) => t.id === app.activeId)) || undefined}
      >
        <LuPlus aria-hidden /><span>New thread</span><kbd aria-hidden>{label('mod+n')}</kbd>
      </button>
      {app.workspaces.map((workspace) => (
        <section key={workspace.path} aria-label={workspace.name}>
          <div className="line heading">
            <h3 title={workspace.label}>{workspace.name}</h3>
            <span className="actions">
              {!workspace.home && (
                <button className="action" aria-label={`Remove workspace ${workspace.name}`} onClick={() => onRemoveWorkspace(workspace)}><LuTrash2 aria-hidden /></button>
              )}
              {/* Last, so it is in the same place on every heading. */}
              <button className="action" aria-label={`New thread in ${workspace.name}`} title={`New thread in ${workspace.name}`} onClick={() => onNewIn(workspace)}><LuPlus aria-hidden /></button>
            </span>
          </div>
          {workspace.threads.length === 0 && <p className="empty">No threads yet</p>}
          {workspace.threads.map((thread) => (
            <div
              key={thread.id} className="line row" data-current={thread.id === app.activeId || undefined}
              onContextMenu={(e) => { e.preventDefault(); onThreadMenu(thread) }}
              onKeyDown={(e) => {
                if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return
                const found = actions.find((a) => a.key === e.key.toLowerCase())
                if (!found) return
                e.preventDefault()
                found.run(thread)
              }}
            >
              <button className="thread-link" aria-current={thread.id === app.activeId || undefined} onClick={() => onOpen(thread.id)}>
                <span className="mark">
                  {thread.waiting ? <LuCircleAlert className="attn" role="img" aria-label="Waiting for approval" />
                    : thread.running ? <LuLoaderCircle role="img" aria-label="Running" />
                    : <i aria-hidden />}
                </span>
                <span className="title">{thread.title}</span>
                {thread.waiting ? <span className="trail attn" aria-hidden>Approve</span>
                  : thread.running ? <span className="trail" aria-hidden>Running</span>
                  : thread.updated !== undefined && <span className="trail">{age(thread.updated, now)}</span>}
              </button>
              <span className="actions">
                {actions.length > 0 && (
                  <button className="action" aria-label={`Actions for ${thread.title}`} title="Actions" onClick={() => onActions(thread)}><LuEllipsis aria-hidden /></button>
                )}
                <button className="action" aria-label={`Delete thread ${thread.title}`} onClick={() => onRemoveThread(thread)}><LuTrash2 aria-hidden /></button>
              </span>
            </div>
          ))}
        </section>
      ))}
    </aside>
  )
}
