# Plan Flow diagnostics

Quick checks for this repo's architecture. `AGENTS.md` owns commands and paths; this is a
triage map.

## Daemon and agents

| Symptom | Check |
| --- | --- |
| Agents won't start / stale behavior | `tail -n 100 ~/.planflow/daemon.log`; check `PLANFLOW_HOME` if overridden |
| App says background agents did not answer/start | daemon socket exists and owned by user (`daemon.sock`, mode `0600`), `daemon.log`, `daemon.lock` held by another process |
| Old daemon behavior after rebuild | daemon build id / `PROTOCOL` mismatch; app replaces stale daemon when idle; check `busy`/running turns |
| Agent exits/crashes | `Session` collects child stderr; `crashed()` emits error with stderr; inspect `fail` state and `daemon.log` |
| Session does not resume | agent capabilities (`sessionCapabilities.resume` vs `loadSession`), stored `session_id`, `FAKE_RESUME_FAIL`/`FAKE_NO_RESUME` tests |
| Permission/approval issue | `Server` routes `answer`/`sideAnswer`; check `waiting` map, `PermissionCard` focus/shortcut path and `App` command target |

## Persistence and workspaces

| Symptom | Check |
| --- | --- |
| Missing/duplicated threads | `~/.planflow/planflow.db` schema version 5; `parent_id`/`context` columns; `Store.list()` vs `load()` |
| Delete/undo wrong | `Store.removeThread` returns tree including side chats; `Threads.removed` snapshot; restore inserts parent before children |
| Model settings not sticking | `chosen` stored per thread; `remember` preferences (`recent:*`, `thinking:*`, `options:*`); check `Session.open`/`setOption` |
| Database damaged | Store renames malformed DB to `planflow.db.broken-*`; inspect before deleting; never commit `~/.planflow` |
| Workspace path weirdness | `realpathSync` normalization in `Threads.openWorkspace`; `PLANFLOW_HOME`; home workspace `workspace/` |

## Renderer / IPC

| Symptom | Check |
| --- | --- |
| Action does nothing | `src/shared/api.ts` -> `preload/index.ts` channel -> `main/index.ts` forwarded map -> `server.ts` calls method |
| State not updating | `Threads.onChange` -> `Server.publish` (16ms throttle) -> `Client.receive` -> `App` onState |
| Stale state after daemon loss | `Client.lost()` re-establish/attach/openThread including open side chat |
| Selection/popover bug | `selection.ts` DOM mapping; `App` selection listeners; test with `document.createRange()` in jsdom and real selection in Playwright |
| Focus stolen | `PermissionCard` effect vs `App` composer focus effects; side permission and main composer ordering |

## Testing layers

- Pure/daemon: `pnpm exec vitest run tests/unit/<file>.test.ts --coverage=false`
- UI: `pnpm exec vitest run tests/unit/ui.test.tsx --coverage=false`
- Electron behavior: `pnpm test:ui --grep "<name>"` (needs display/macOS for screenshots)
- Real agents: `pnpm evals <paths>` from the `AGENTS.md` table
- Type/build checks: `pnpm typecheck`, `pnpm build`

When a test hangs in `afterEach`, check for leaked daemon/child processes and cleanup
ownership (`stopDaemons()`, `threads.dispose()`, `store.close()`) before changing app code.
