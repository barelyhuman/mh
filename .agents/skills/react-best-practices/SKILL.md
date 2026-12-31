---
name: react-best-practices
description: >-
  React performance and correctness guidelines for Plan Flow's Electron + Vite renderer. Use when
  writing, reviewing or refactoring React components, hooks, effects, state flows, event listeners
  or bundle imports in src/renderer. Includes useEffect alternatives and re-render rules. Triggers:
  "writing React", "reviewing a React change", "why is this re-rendering", "effect cleanup",
  "renderer performance".
---

# React Best Practices

Performance and correctness guidance for Plan Flow's client-only React 19 renderer
(`src/renderer`), built with Vite inside Electron. Adapted from Vercel Engineering's
client-side guidelines; framework-specific Next.js/SSR and SWR rules are omitted.

**Repo rules win.** `DESIGN.md` (UI/design), `PLAN.md` (product and extension API) and
`AGENTS.md` (layout, commands, gates) are the base for this repository. In particular,
Plan Flow has **no animation**, no Next.js, no SWR and no remote data fetching library;
state arrives over the Electron/daemon IPC boundary.

## When to Apply

- Writing new renderer components or hooks (`App`, `Composer`, `Thread`, `SidePanel`,
  `ModelPicker`, `Palette`, `Permission`, `Sidebar`).
- Reviewing renderer changes for performance, effect correctness or stale listeners.
- Refactoring state/drafts/streaming updates or reducing renderer bundle impact.
- Adding or changing `useEffect`/`useLayoutEffect` behavior.

## Rule Categories by Priority

| Priority | Category | Impact | Prefix |
| --- | --- | --- | --- |
| 1 | Eliminating Waterfalls | CRITICAL | `async-` |
| 2 | Bundle Size Optimization | CRITICAL | `bundle-` |
| 3 | Client-Side State/Event Patterns | MEDIUM-HIGH | `client-` |
| 4 | Re-render Optimization | MEDIUM | `rerender-` |
| 5 | useEffect Patterns | MEDIUM | `useeffect-` |
| 6 | Rendering Performance | MEDIUM | `rendering-` |
| 7 | JavaScript Performance | LOW-MEDIUM | `js-` |
| 8 | Advanced Patterns | LOW | `advanced-` |

## Quick Reference

### 1. Eliminating Waterfalls (CRITICAL)
- `async-defer-await` — Move await into branches where actually used
- `async-parallel` — Use Promise.all() for independent operations
- `async-dependencies` — Use promise chaining for partial dependencies

### 2. Bundle Size Optimization (CRITICAL)
- `bundle-barrel-imports` — Import directly, avoid barrel files
- `bundle-conditional` — Load modules only when feature is activated
- `bundle-defer-third-party` — Load non-critical third-party work after mount
- `bundle-preload` — Preload on hover/focus for perceived speed where applicable

### 3. Client-Side State and Event Patterns (MEDIUM-HIGH)
- `client-event-listeners` — Deduplicate global event listeners and clean them up
- `client-passive-event-listeners` — Use passive listeners for scroll/touch where safe
- `client-localstorage-schema` — Keep localStorage keys versioned/minimal

### 4. Re-render Optimization (MEDIUM)
- `rerender-derived-state-no-effect` — Derive state during render, not effects
- `rerender-defer-reads` — Don't subscribe to state only used in callbacks
- `rerender-simple-expression-in-memo` — Avoid memo for simple primitives
- `rerender-memo-with-default-value` — Hoist default non-primitive props
- `rerender-memo` — Extract expensive work into memoized components
- `rerender-dependencies` — Use primitive dependencies in effects
- `rerender-move-effect-to-event` — Put interaction logic in event handlers
- `rerender-derived-state` — Subscribe to derived booleans, not raw values
- `rerender-functional-setstate` — Use functional setState for stable callbacks
- `rerender-lazy-state-init` — Pass a function to useState for expensive values
- `rerender-transitions` — Use startTransition for non-urgent updates where helpful
- `rerender-use-ref-transient-values` — Use refs for transient frequent values

### 5. useEffect Patterns (MEDIUM)
- `useeffect-anti-patterns` — Common mistakes: derived state in effects, effect chains, notifying parents
- `useeffect-alternatives` — Decision tree and alternatives: derived state, key prop, event handlers, useSyncExternalStore

### 6. Rendering Performance (MEDIUM)
- `rendering-content-visibility` — Use content-visibility for long lists where safe
- `rendering-hoist-jsx` — Extract static JSX outside components
- `rendering-svg-precision` — Keep Lucide icon usage small and predictable
- `rendering-conditional-render` — Use ternary, not `&&`, for conditionals that can render 0
- `rendering-usetransition-loading` — Prefer transitions for loading state where appropriate

### 7. JavaScript Performance (LOW-MEDIUM)
- `js-batch-dom-css` — Batch DOM reads/writes to avoid layout thrashing
- `js-cache-function-results` — Cache expensive pure results when reused
- `js-cache-property-access` — Cache object properties in loops
- `js-cache-storage` — Cache localStorage reads where hot
- `js-combine-iterations` — Combine filter/map into one pass when it helps
- `js-early-exit` — Return early
- `js-hoist-regexp` — Hoist RegExp creation outside loops
- `js-index-maps` — Build Map for repeated lookups
- `js-length-check-first` — Check array length before expensive comparison
- `js-min-max-loop` — Use a loop for min/max instead of sorting
- `js-set-map-lookups` — Use Set/Map for O(1) lookups
- `js-tosorted-immutable` — Use `toSorted()` for immutable sorting

### 8. Advanced Patterns (LOW)
- `advanced-init-once` — Initialize app-wide work once per load
- `advanced-event-handler-refs` — Store event handlers in refs for stable subscriptions
- `advanced-use-latest` — Use `useEffectEvent`/latest refs for stable callback identity where supported

## How to Use

Read the relevant reference file for detailed explanations and examples:

```text
references/async-parallel.md
references/rerender-derived-state-no-effect.md
references/useeffect-anti-patterns.md
```

Each reference contains the rule, incorrect and correct examples, and context. Adapt
examples to Plan Flow's architecture: the renderer talks to the daemon through `Api`
(`src/shared/api.ts`), uses plain CSS tokens from `src/renderer/styles.css`, and renders
static states per `DESIGN.md` (no animation).

## Verification

- Renderer behavior: `pnpm test` (Vitest + coverage gate) and `tests/unit/ui.test.tsx`.
- UI behavior and screenshots: `pnpm test:ui`.
- Full evidence gate: `pnpm verify`; see `AGENTS.md` for eval rows when behavior crosses
  the daemon or agent boundary.
