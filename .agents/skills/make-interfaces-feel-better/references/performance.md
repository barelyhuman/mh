# Performance

Base rules live in `DESIGN.md` §Motion, §Conversation and §Replies. The short version for
this repo: nothing transitions by default, so most performance work is about not adding
motion or expensive observers.

## Transition specificity

- No transitions by default. If `DESIGN.md` adds an approved exception, name exact
  properties: `transition-property: scale, background-color`.
- Never use `transition: all` or Tailwind's bare `transition` shorthand.
- In CSS, specify `transition-property`, `transition-duration` and
  `transition-timing-function` explicitly.

## `will-change`

Use only for compositor-friendly properties and only when first-frame stutter is observed:

| Property | GPU-compositable | Worth `will-change` |
| --- | --- | --- |
| `transform` | Yes | Yes, sparingly |
| `opacity` | Yes | Yes, sparingly |
| `filter` | Yes | Yes, sparingly |
| `clip-path` | Yes | Yes, sparingly |
| `top`, `left`, `width`, `height` | No | No |
| `background`, `border`, `color` | No | No |

Never use `will-change: all`, and don't add it preemptively to every interactive element.

## Plan Flow specifics

- Daemon publishes state at most once per frame (16ms). Don't add listeners or effects
  that run expensive DOM work on every streamed chunk; keep list keys stable.
- The selection popover listens to `selectionchange`, mouse, key, scroll and resize only
  while the main thread is mounted and no overlay is open; clean listeners up.
- Panes resize with flex/overflow and `ResizeObserver` only where needed; don't add
  animation frames or layout thrashing loops.
- Playwright screenshots use `animations: 'disabled'`; keep UI deterministic and static
  so screenshot baselines stay stable.
