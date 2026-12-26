# Plan Flow

Electron, TypeScript, React. Agents connect over ACP.

Which document owns what:

- PLAN.md owns the goal, the build order and the extension API. Read it before adding a feature.
- DESIGN.md owns the UI rules. Read it before touching UI.
- AGENTS.md (this file) owns the repository layout, the run commands and the gates.

## Layout

- `src/shared`: thread state and its reducer (pure)
- `src/main`: the app (window, menu, IPC) and the daemon the agents run in
  - `index.ts` is a client of the daemon (`client.ts`, `launch.ts`); `daemon.ts` and `server.ts` run `threads.ts`, `session.ts` and `store.ts`
  - `protocol.ts` is what both ends share
- `src/renderer`: React UI; every action is a `Command` in `App.tsx`
- Extensions load in the app, not the daemon: `src/main/extensions.ts` builds and watches them, `host.ts` runs in each one's process, `src/renderer/extensions.ts` runs their UI. API types are in `src/shared/extension.ts`
- `resources/extensions`: the bundled extensions (`terminal`)
- `resources/pi`: the gate loaded into pi and its launch script
- `tests/unit`, `tests/e2e`, `tests/fixtures`: Vitest unit tests, Playwright screenshot tests, the `fake-agent.mjs` fixture
- `evals`: behaviour evals against the real agents, in `pi/` and `claude/` (`session`, `threads`, `app`) and `daemon`, with `extensions.eval.ts` for loading extensions

## Run

```sh
mise trust && mise install && pnpm install
pnpm dev        # open the app
```

Agents run in a daemon that carries on after the app quits. It logs to `~/.planflow/daemon.log`. "Restart background agents" (⌘K) stops it and everything in it. A rebuilt or reconfigured app replaces it once no turn is running.

## Gates

Every change ships with evidence:

1. `pnpm verify` passes — typecheck, Vitest with a coverage gate (90% lines, 85% branches), build, and the Playwright screenshot tests.
2. New UI has a screenshot test, and you have looked at the image. Screenshot baselines in `tests/e2e/screenshots/` are macOS only. After an intended UI change, run `pnpm test:ui --update-snapshots` (it rebuilds first) and look at every changed image.
3. New behaviour has a scenario against `tests/fixtures/fake-agent.mjs`, and one in `evals/` if it depends on the real agent. `pnpm evals` runs against your pi and Claude accounts; the pi evals leave your extensions out and pin a model — set `PLANFLOW_PI_ARGS` to change the pi arguments.

## Evals

They call real models, so run the sets your change touches. An argument matches file paths.

| You changed | Run |
|---|---|
| Only looks or wording (an icon, CSS, a label) | none: `pnpm verify` covers it |
| How pi or Claude is driven (`session.ts`, `agent.ts`, `tools.ts`, `resources/pi`) | `pnpm evals pi/session claude/session` |
| Saved threads or model choice (`threads.ts`, `store.ts`, `options.ts`) | `pnpm evals threads` |
| The daemon or its client (`server.ts`, `client.ts`, `launch.ts`, `protocol.ts`, the build config) | `pnpm evals daemon app` |
| The extension loader or API (`extensions.ts`, `host.ts`, `shared/extension.ts`), or a bundled extension | `pnpm evals extensions terminal` (calls no model) |
| One agent's adapter or its version | `pnpm evals pi/` or `pnpm evals claude/` |
| Unsure, or a release | `pnpm evals` |

## Conventions

- App data lives outside the checkout in `~/.planflow/` (workspace, `planflow.db`, extensions); `PLANFLOW_HOME` relocates it. Never commit it.
- Commits land directly on the single branch; there is no remote or CI yet.
