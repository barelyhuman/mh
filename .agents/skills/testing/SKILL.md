---
name: testing
description: >-
  Test-driven workflow and verification guide for Plan Flow. Use when testing changes, writing
  tests, fixing bugs, creating fake-agent scenarios, updating screenshots or running the test
  suite/evals. Triggers: "test", "write a test", "fix this bug", "add a scenario", "run tests",
  "TDD", "verify".
---

# Testing

Test-driven by default. Prove the problem before solving it, then prove the fix and the
repo's gates. `AGENTS.md` owns the commands and gates; `PLAN.md` owns the product behavior;
`DESIGN.md` owns UI expectations. If this skill conflicts with them, they win.

## Core workflow: bug first

1. **Reproduce** — run the failing command/test and observe actual behavior. Read the
   full error; don't guess.
2. **Minimal failing test** — prefer the smallest layer that proves the bug:
   pure/reducer/store unit test, daemon `Threads`/`Session` test, `fake-agent` scenario,
   or a Playwright e2e test for UI behavior.
3. **Fix the root cause** — only now change code. No symptom fixes or skipped checks.
4. **Verify at the right layers** — run the targeted test, then `pnpm test`, then the
   relevant Playwright/eval set below.
5. **Capture durable behavior** — keep the regression test; update fake-agent scenario
   or eval if the behavior crosses the agent boundary.

If you commit while red, keep the failing test clearly separate (`test: reproduce ...`);
never merge or open a PR with failing tests or stale screenshot baselines.

## Test layers in this repo

| Layer | Location | What it covers |
| --- | --- | --- |
| Unit/pure | `tests/unit/{threads,session,store,tools,daemon,selection,markdown,window}.test.ts(x)` | Reducer, store migrations/deletes, daemon protocol, ACP session behavior, tool parsing, selection mapping |
| React (jsdom) | `tests/unit/ui.test.tsx`, `markdown.test.tsx` | App/commands/palettes/composer/panels/permissions/keyboard/live region |
| Fake agent | `tests/fixtures/fake-agent.mjs` with `tests/unit/support.ts` and real daemon tests | Scripted ACP scenarios through real `Session`/`Threads`/`Server` |
| Browser/e2e | `tests/e2e/app.spec.ts` + `launch.ts` | Electron window, menus, IPC, screenshots, drag/selection, real fake-agent turns |
| Evals | `evals/pi/`, `evals/claude/`, `evals/daemon.eval.ts` | Real pi/Claude behavior and account/daemon integration |

Use [references/fixtures.md](references/fixtures.md) for the fake agent, `fakeSession`,
`app()` helpers and how to add a scenario.

## Commands

```sh
mise trust && mise install && pnpm install

pnpm typecheck                  # tsc --noEmit
pnpm test                       # Vitest + v8 coverage gate (90% lines/statements/functions, 85% branches)
pnpm test:ui                    # build + Playwright screenshot/behavior tests
pnpm test:ui --update-snapshots # after intended UI changes; inspect every changed image
pnpm verify                     # typecheck + test + test:ui (full gate)
pnpm evals <paths>              # real pi/Claude evals; choose sets from AGENTS.md table
```

Run focused tests while iterating, then the full gate:

```sh
pnpm exec vitest run tests/unit/threads.test.ts --coverage=false
pnpm test:ui --grep "moves a selected"
pnpm evals pi/session claude/session
```

## Choosing the right evidence

Follow the `AGENTS.md` evals table:

- Looks/wording only (icon, CSS, label): no eval; `pnpm verify` covers it.
- Agent driving (`session.ts`, `agent.ts`, `tools.ts`, `resources/pi`): `pnpm evals pi/session claude/session`.
- Saved threads/model (`threads.ts`, `store.ts`, `options.ts`): `pnpm evals threads`.
- Daemon/client (`server.ts`, `client.ts`, `launch.ts`, `protocol.ts`, build config): `pnpm evals daemon app`.
- One adapter/version: `pnpm evals pi/` or `pnpm evals claude/`.
- Unsure/release: `pnpm evals`.

New behavior needs a fake-agent scenario against `tests/fixtures/fake-agent.mjs`, plus one
in `evals/` if it depends on the real agent. New UI needs a screenshot test and an
inspected image. Screenshot baselines in `tests/e2e/screenshots/` are macOS-only; on Linux
run targeted unit/build checks and report what could not be verified instead of
regenerating fake baselines.

## Test quality rules

- Assert observable behavior, not implementation details or exact prose the model can vary.
- Keep tests deterministic: no real sleeps where `vi.waitFor`/`expect.poll` works, no
  external network in unit/e2e, fixed inputs for fake-agent keywords.
- Keep coverage above the gate; don't add tests only to chase coverage.
- Cover failure paths: stopped turns, agent boot failure, resume failure, permission
  reject, stale daemon, malformed selection/args, delete/undo.
- Screenshot tests mask only nondeterministic parts (e.g. `.hint`); update snapshots only
  after visually checking each changed image.
- Clean up daemons/child processes in tests; use `stopDaemons()` in e2e and `dispose()` in
  unit helpers.
