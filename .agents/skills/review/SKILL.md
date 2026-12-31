---
name: review
description: >-
  Review Plan Flow code changes and plans across intent, architecture, type/code quality, tests,
  DESIGN.md compliance and performance, numbering issues with tradeoff options. Use when the user
  says "review", "code review", "look over this", "check my changes", "audit", "critique", or
  "what do you think" about a diff, PR or plan. Read-only unless asked to implement.
---

# Review

Thorough, evidence-backed review grounded in this repo's documents. **Do not make changes
unless the user explicitly asks for fixes; the review is the deliverable.**

## Step 1 — Load the base

Read fresh (don't rely on memory):

- `PLAN.md` — goal, build order, extension API, MVP bounds.
- `DESIGN.md` — Cursor-style UI rules, tokens, layout, interactions, accessibility.
- `AGENTS.md` — repo layout, commands, gates, eval table, conventions.
- The relevant feature note in `plans/` if the change has one.

`PLAN.md`/`DESIGN.md`/`AGENTS.md` win over any skill guidance.

## Step 2 — Determine scope and size

Infer target from the user's message, `git diff`, PR or referenced plan. If nothing can
be inferred, ask.

- **BIG change** (50+ lines, 3+ files or architecture/data-flow change): review all
  sections, up to 4 top issues per section; use parallel exploration subagents for
  independent areas when available.
- **SMALL change**: read files directly, one top issue per section where relevant.

Check both main-thread and side-chat paths when touching `threads.ts`, `session.ts`,
`store.ts`, `server.ts`, `client.ts`, `App.tsx` or `Composer.tsx`.

## Step 3 — Gather domain skills

Load the installed skill(s) matching the change:

| Domain | Skill(s) |
| --- | --- |
| UI/visual polish | `make-interfaces-feel-better`, `apple-hig` |
| React renderer | `react-best-practices` |
| TypeScript/contracts | `ts-best-practices` |
| Tests/evidence | `testing`, `test-gaps-comment` (when asked to comment) |
| Failures/bugs | `debugging` |
| Durable rule/knowledge change | `brain` |

Other installed helpers (`mapper`, `refiner`, `simplifier`, `heap-culprits`) may be used
when the user explicitly invokes them.

## Step 4 — Review sections

### 1. Intent and scope
- Does the change match `PLAN.md` and the stated goal? Any out-of-scope behavior,
  speculative features or backwards-compat shims?
- Are docs/rules updated where behavior changed? (`PLAN.md` goal/API, `DESIGN.md` UI, `AGENTS.md` gates/layout)

### 2. Architecture and data flow
- Daemon/client boundary: `protocol.ts`/`shared/api.ts`/`preload`/`index.ts`/`server.ts` stay aligned.
- `Threads` lifecycle: active/side sessions, attach/reconnect, stale daemon, delete/undo, persistence/migrations.
- Pure reducer in `src/shared/thread.ts`; no UI logic leaking into daemon or vice versa.
- Failure recovery: agent crash, boot fail, resume/load fail, queued prompt stop, permission cancel.

### 3. Code quality and type safety
- `ts-best-practices`: strict/noUncheckedIndexedAccess; no unjustified `as`; narrowed `unknown` boundaries; exhaustive switches; impossible states.
- Reuse over duplication (shared `Composer`, shared types); smallest safe diff; clear names and comments only where non-obvious.
- No accidental dead code, debug logging, generated files, secrets or `~/.planflow` data committed.

### 4. Tests and evidence
- Does `AGENTS.md`'s gate apply? Unit coverage (90% lines/statements/functions, 85% branches), `pnpm verify`.
- New behavior has a fake-agent scenario; agent-dependent behavior has the right `pnpm evals ...` set.
- New UI has a screenshot test and the image was inspected; macOS-only baselines not fabricated on other OSes.
- Tests assert observable behavior and cover failure paths, not just happy path.

### 5. UI and design
- `DESIGN.md` and `make-interfaces-feel-better`: tokens only, concentric 6/12/round radii, no shadows/gradients, no animation, sentence case, type scale, tabular numbers, Lucide icons from table, hit areas, quiet hover/focus.
- Light/dark and `prefers-contrast: more`; focus ring grey; keyboard/cursor flows; live region; native `<dialog>`; popover placement/no-drag.
- Panes/header alignment and minimum conversation width; side chat context/composer behavior.

### 6. Performance and resources
- React: effects, derived state, memoization only where measured, listener cleanup, streaming updates (16ms publish) and stable keys.
- Daemon: session/agent disposal (especially closed side chats), SQLite transactions, no unbounded retention/heap growth; consider `heap-culprits` when relevant.
- Bundle/startup: direct imports, no unnecessary dependencies or motion libraries.

### 7. Safety and accessibility
- Permission gate fails closed (`resources/pi/gate.ts`); approvals answer the right permission (main vs side).
- Socket is owner-only; no arbitrary shell expansion or secret leakage; workspace paths validated.
- Full keyboard reachability and screen-reader labels; no duplicate menu entries for one command.

## Step 5 — Issue format

Number issues globally (1, 2, 3…). For each:

- Concrete problem with `file:line` references and evidence (command output, test gap, rule).
- 2–3 options labelled A/B/C, including "do nothing" where reasonable.
- For each option: effort, risk, impact on other code, maintenance burden.
- Recommended option and why, mapped to `PLAN.md`/`DESIGN.md`/`AGENTS.md` or a principle.

Do not edit code during review. Prefer testable claims: if something can be verified,
name the test/command that proves it. Group findings by section; keep low-severity notes
short. If the user then asks for fixes, switch to the implementation workflow and keep
the agreed scope.
