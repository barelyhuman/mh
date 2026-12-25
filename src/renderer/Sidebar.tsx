import type { ReactNode } from 'react'
import { LuCircleAlert, LuLoaderCircle, LuPlus, LuTrash2, LuX } from 'react-icons/lu'
import type { AppState, ThreadInfo, WorkspaceInfo } from '../shared/thread'
import { age } from './age'
import { label } from './commands'

interface Props {
  app: AppState
  now: number
  onNew: () => void
  onOpen: (id: string) => void
  onRemoveThread: (thread: ThreadInfo) => void
  onThreadMenu: (thread: ThreadInfo) => void
  /** Sits in the title bar, over the sidebar. */
  toggle: ReactNode
  onRemoveWorkspace: (workspace: WorkspaceInfo) => void
}

export function Sidebar({ app, now, onNew, onOpen, onRemoveThread, onRemoveWorkspace, onThreadMenu, toggle }: Props) {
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
            {!workspace.home && (
              <button className="action" aria-label={`Remove workspace ${workspace.name}`} onClick={() => onRemoveWorkspace(workspace)}><LuX aria-hidden /></button>
            )}
          </div>
          {workspace.threads.length === 0 && <p className="empty">No threads yet</p>}
          {workspace.threads.map((thread) => (
            <div
              key={thread.id} className="line row" data-current={thread.id === app.activeId || undefined}
              onContextMenu={(e) => { e.preventDefault(); onThreadMenu(thread) }}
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
              <button className="action" aria-label={`Delete thread ${thread.title}`} onClick={() => onRemoveThread(thread)}><LuTrash2 aria-hidden /></button>
            </div>
          ))}
        </section>
      ))}
    </aside>
  )
}
