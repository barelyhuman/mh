---
name: ts-best-practices
description: >-
  TypeScript type-safety policy for Plan Flow. Use when writing or reviewing any TypeScript in
  src/main, src/shared, src/renderer, tests or evals: discriminated unions, narrowing, type guards,
  exhaustiveness checks, avoiding `as` casts, preferring `unknown` over `any`, and making impossible
  states unrepresentable. Triggers: "type safety", "make types stricter", "why is this cast needed",
  "review TypeScript".
---

# Type Safety

This repository's TypeScript policy. It is the base for every `.ts`/`.tsx` file, including
`src/shared/thread.ts`'s pure reducer, the daemon protocol/store and renderer state.

`tsconfig.json` runs with `strict: true` and `noUncheckedIndexedAccess: true`, and CI runs
`pnpm typecheck` plus `pnpm test` with coverage. Keep new code strictly typed rather than
widening types to silence errors.

| Rule | Summary |
| --- | --- |
| No `as` casts | Every `as` is a potential runtime crash. Validate at boundaries, then cast only if earned. Prefer shared type guards and existing validators over adding a new schema dependency. |
| `unknown` over `any` | `any` disables type checking for everything it touches. External data is always `unknown`. |
| Discriminated unions | Model variants with a shared literal discriminant. No optional-field bags; `Item` and `Event` in `src/shared/thread.ts` are the reference pattern. |
| Narrowing hierarchy | Prefer: discriminated union switch > `in` operator > typeof/instanceof > type guard > `as` |
| Type guards | Must actually verify the claim. Name them `isX` or `hasX`. Prefer discriminant narrowing when possible. |
| Exhaustiveness checks | Always add `default: never` arm to switches over discriminated unions. Use an `absurd()` helper to reduce boilerplate. |
| `satisfies` over `as` | When verifying a value matches a type without widening, use `satisfies` to preserve literal types. |
| Impossible states | If a bug requires asking "can this combination happen?" the type is too loose. Tighten it. |

Read [references/patterns.md](references/patterns.md) for code examples of each rule.
Treat the patterns as guidance; `tsconfig.json`, `PLAN.md` and `AGENTS.md` define this repo's
constraints. Do not add Zod/Valibot or another dependency solely for type safety unless
`AGENTS.md`/`PLAN.md` says to.

## Repo-specific boundaries

- **IPC/daemon protocol** (`src/main/protocol.ts`, `src/main/server.ts`,
  `src/shared/api.ts`): incoming request args and socket messages are untrusted `unknown`;
  validate before narrowing and never trust `as` across the boundary.
- **Stored SQLite rows** (`src/main/store.ts`): `node:sqlite` returns loose values; parse
  JSON and narrow `unknown` into shared types. Keep old-row fallback paths explicit.
- **Reducer/events** (`src/shared/thread.ts`): exhaustively switch every `Event['type']`;
  keep test coverage for each state transition.
- **Agent updates** (`src/main/session.ts`, `src/main/tools.ts`): ACP payloads arrive as
  SDK types but fields can be absent; narrow optional fields instead of assuming.

## Verification

- `pnpm typecheck` must pass.
- `pnpm test` includes the coverage gate; add tests for new type guards and reducer branches.
- If a change crosses agent/daemon behavior, run the relevant `pnpm evals ...` set from
  `AGENTS.md`.
