# Plan Flow

Electron, TypeScript, React. Agents connect over ACP.

Which document owns what:

- PLAN.md owns the goal, the build order and the extension API. Read it before adding a feature.
- DESIGN.md owns the UI rules. Read it before touching UI.
- AGENTS.md (this file) owns the repository layout, the run commands and the gates.

## Layout

- `src/shared`: thread state and its reducer (pure)
- `src/main`: window, IPC, the ACP session
- `src/renderer`: React UI; every action is a `Command` in `App.tsx`
- `resources/pi`: the gate loaded into pi and its launch script
- `tests/unit`, `tests/e2e`, `tests/fixtures`: Vitest unit tests, Playwright screenshot tests, the `fake-agent.mjs` fixture
- `evals`: behaviour evals against the real agents

## Run

```sh
mise trust && mise install && pnpm install
pnpm dev        # open the app
```

## Gates

Every change ships with evidence:

1. `pnpm verify` passes — typecheck, Vitest with a coverage gate (90% lines, 85% branches), build, and the Playwright screenshot tests.
2. New UI has a screenshot test, and you have looked at the image. Screenshot baselines in `tests/e2e/screenshots/` are macOS only. After an intended UI change, run `pnpm test:ui --update-snapshots` (it rebuilds first) and look at every changed image.
3. New behaviour has a scenario against `tests/fixtures/fake-agent.mjs`, and one in `evals/` if it depends on the real agent. `pnpm evals` runs against your pi and Claude accounts; the pi evals leave your extensions out and pin a model — set `PLANFLOW_PI_ARGS` to change the pi arguments.

## Conventions

- App data lives outside the checkout in `~/.planflow/` (workspace, `planflow.db`, extensions); `PLANFLOW_HOME` relocates it. Never commit it.
- Commits land directly on the single branch; there is no remote or CI yet.
