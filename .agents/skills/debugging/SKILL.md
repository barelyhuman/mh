---
name: debugging
description: >-
  Systematic root-cause debugging methodology for Plan Flow. Use for errors, failing tests,
  broken daemon/agent sessions, renderer bugs, IPC mismatches, SQLite/store issues or any
  unexpected behavior. Triggers: "debug", "fix this", "what's wrong", "investigate", "broken".
---

# Debugging

Trace to the root cause; never paper over symptoms. Read `AGENTS.md` for commands/gates and
`PLAN.md` for intended behavior. Use [references/diagnostics.md](references/diagnostics.md)
for Plan Flow-specific checks.

## Process

1. **Reproduce.** Get the exact error and run the failing command/test. Read the full
   output, stack trace, line numbers and logs before forming hypotheses.
2. **Suspect state before code.** For restart/daemon/agent bugs check:
   - `~/.planflow/daemon.log` (`PLANFLOW_HOME` overrides the root),
   - daemon lock/socket (`daemon.lock`, `daemon.sock`, stale process, build id/protocol),
   - SQLite data (`planflow.db`, schema version/migrations, malformed DB backup),
   - session/agent state (`~/.planflow/workspace`, stored `session_id`, resume/load behavior),
   - test fixtures/env (`PLANFLOW_AGENT`, `FAKE_*`, `PLANFLOW_PI_ARGS`).
3. **Isolate.** Narrow to one layer: pure reducer/store, `Session` with fake agent,
   `Threads`/`Server` daemon, renderer with jsdom, Electron e2e, or real-agent eval.
   Add instrumentation or a focused unit test; change one thing at a time.
4. **Find root cause.** Ask "why?" until the actual cause is clear:
   - test fails → fixture/mock wrong → contract changed → fix the source contract;
   - daemon restart/state drift → inspect `Threads.state()`/`changed()`/persistence path;
   - renderer mismatch → check `Api`/preload/server method args and stale daemon protocol;
   - ACP failure → inspect `Session.connect`/`send`/`update` and agent adapter stderr.
5. **Fix the cause and verify.** Run the focused test, then `pnpm test`; run
   `pnpm test:ui` and relevant `pnpm evals` set when behavior crosses those layers.
6. **Check for the pattern.** Search for the same bug elsewhere (e.g. both main thread
   and side chat paths); fix all instances or make it structurally impossible.
7. **Encode the lesson.** If it changes a durable rule, update the owning doc via the
   `brain` skill (`AGENTS.md`/`PLAN.md`/`DESIGN.md`); if it is a missing test, add it.

## When stuck

- Instrument, don't guess: log state at the boundary (server request args, state push,
  session updates), inspect `daemon.log`.
- Diff what changed: `git diff`, `git log -p`, recent migrations/protocol changes.
- Check assumptions: run the smallest reproducing test with `--coverage=false` or a
  single `pnpm test:ui --grep` scenario.
- Suspect stale processes/temp homes: use isolated temp `PLANFLOW_HOME` in tests and
  stop daemons (`stopDaemons()`/`shutdown`); never clean real `~/.planflow` data.
- Don't retry blindly or change multiple things at once.

## Anti-patterns

- Bypassing/skipping tests, weakening assertions, or overwriting screenshot snapshots to
  hide a real regression.
- Adding null guards without asking why the value is missing.
- Fixing only the main-thread path when the same code serves side chats (or vice versa).
- Leaving generated temp data, daemon processes or `evals/results/` behind.
