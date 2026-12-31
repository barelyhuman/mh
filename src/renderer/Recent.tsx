import type { AppState } from '../shared/thread'
import { age } from './age'

/** The last few threads anywhere, under the composer of a new one. */
export function Recent({ app, now, onOpen }: { app: AppState; now: number; onOpen: (id: string) => void }) {
  const threads = app.workspaces
    .flatMap((w) => w.threads.map((thread) => ({ thread, workspace: w.name })))
    .filter(({ thread }) => thread.id !== app.activeId && !thread.parentId)
    .sort((a, b) => b.thread.used - a.thread.used)
    .slice(0, 3)
  if (threads.length === 0) return null
  return (
    <section className="recent column" aria-label="Recent threads">
      <h3>Recent</h3>
      <ul>
        {threads.map(({ thread, workspace }) => {
          const state = thread.waiting ? 'needs approval' : thread.running ? 'running'
            : thread.updated !== undefined ? age(thread.updated, now) : null
          return (
            <li key={thread.id}>
              <button type="button" onClick={() => onOpen(thread.id)}>
                <span>{thread.title}</span>
                <small>{state ? `${workspace} · ${state}` : workspace}</small>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
