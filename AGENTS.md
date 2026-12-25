# Plan Flow

Electron, TypeScript, React. Agents connect over ACP. Read PLAN.md before adding a feature and DESIGN.md before touching UI.

- `src/shared`: thread state and its reducer (pure)
- `src/main`: window, IPC, the ACP session
- `src/renderer`: React UI; every action is a `Command` in `App.tsx`

Every change ships with evidence:
1. `pnpm verify` passes (coverage gate: 90% lines, 85% branches).
2. New UI has a screenshot test, and you have looked at the image.
3. New behaviour has a scenario against `tests/fixtures/fake-agent.mjs`, and one in `evals/` if it depends on the real agent.
