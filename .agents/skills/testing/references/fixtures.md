# Fixtures and scenarios

Base rules live in `SKILL.md` and `AGENTS.md`. This reference covers Plan Flow's two
scripted-test building blocks: `tests/fixtures/fake-agent.mjs` and the unit/e2e helpers.

## `fake-agent.mjs`

A scripted ACP agent that speaks the real protocol over stdio. Keywords in the prompt
trigger behaviors so tests exercise real `Session`/`Threads`/`Server`/Electron paths without
an LLM.

Existing prompt keywords include:

| Keyword | Behavior |
| --- | --- |
| `which session` | Reports `new`/`resumed` plus session id |
| `which agent` | Reports `FAKE_TAG` |
| `which model` | Reports model + thinking level |
| `write` | Requests permission, writes `note.txt` if allowed, reports result |
| `plan` | Requests plan approval; yes continues, no pauses |
| `toolrows` / `toolrows and stop` | Emits read/search/edit/write/execute tool calls and permissions |
| `script` / `longplan` | Long command/plan permission cards |
| `markdown` / `every element` | Markdown rendering outputs |
| `paths` / `danger` / `edit question` / `delete question` | Tool/permission detail cases |
| `signin` / `auth` / `fail` / `limit` / `crash` | Failure modes |
| `slow` | Running turn that waits for cancel |
| `notify` / `late banner` | Agent notice/startup banner handling |
| anything else | Replies `You said: <text>` |

Environment flags include `FAKE_SLOW`, `FAKE_SLOW_SWITCH`, `FAKE_BOOT_FAIL`,
`FAKE_THINKING`, `FAKE_BANNER`, `FAKE_LOAD`, `FAKE_NO_RESUME`, `FAKE_RESUME_FAIL`,
`FAKE_NO_OPTIONS`, `FAKE_OLLAMA`, `FAKE_MODE`, `FAKE_WITHOUT`, `FAKE_TAG`, `FAKE_PID_FILE`.
`PLANFLOW_AGENT` selects the command, e.g. `JSON.stringify(['node', FAKE])`.

### Adding a scenario

1. Pick a prompt keyword; add a branch in `session.prompt` that emits updates/permissions
   and returns a stopReason.
2. Use existing update helpers (`say`, `ask`, `update`) rather than new protocol shapes.
3. Add a unit test using `fakeSession()`/`app()` in `tests/unit`, and an e2e scenario if UI
   behavior is involved.
4. If the scenario depends on a real model understanding, add an eval case in `evals/`.

## Unit helpers (`tests/unit/support.ts`)

- `FAKE` — resolved path to `fake-agent.mjs`.
- `folder()` — creates a fresh temp directory.
- `fakeSession(env?)` — creates a `Session` with the fake agent, exposing `session`,
  `until(predicate)`, and `listeners`.

`tests/unit/threads.test.ts` has an `app(root?, commands?, options?)` helper that creates
a real `Store` + `Threads` and records instances for cleanup; `send()` calls the active
session. Follow this pattern for daemon/thread/store changes rather than mocking internals.

`tests/unit/daemon.test.ts` starts a real `serve()` daemon and `Client` with an in-process
spawner; it verifies socket permissions, state pushes, reconnects, restart and side-chat
routing.

## E2E helpers (`tests/e2e/launch.ts`)

- `launch({ root?, scheme?, env? })` starts Electron with an isolated `PLANFLOW_HOME` and
  `PLANFLOW_USER_DATA`, fake agent, temp `demo-project`, and collects console/page errors.
- `running.app`, `page`, `root`, `folder` (home workspace), `project`, `errors`.
- `stopDaemon(root)` sends the daemon `shutdown`; `stopDaemons()` cleans every test root.
- Screenshot helper in `app.spec.ts`: `shot(page, name)` masks `.hint` and expects macOS
  baselines under `tests/e2e/screenshots/`.

## Eval fixtures

Real-agent evals live in `evals/pi` and `evals/claude` with `evals/pi/env.ts`. They call
real accounts; run only the sets from the `AGENTS.md` table and don't leave generated
`evals/results/` in git.
