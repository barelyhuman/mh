---
title: Hoist Static JSX Elements
impact: LOW
impactDescription: avoids re-creating static elements
tags: rendering, performance
---

## Hoist Static JSX Elements

**Impact: LOW (avoids re-creating static elements)**

Extract static JSX elements outside components so they are created once.

**Incorrect: recreated on every render**

```tsx
function Pane() {
  return (
    <div>
      <div className="empty-state">Choose a thread</div>
      <Thread />
    </div>
  )
}
```

**Correct: hoisted**

```tsx
const emptyState = <div className="empty-state">Choose a thread</div>

function Pane() {
  return (
    <div>
      {emptyState}
      <Thread />
    </div>
  )
}
```

Keep Plan Flow's static states still (`DESIGN.md` has no animation). Only hoist elements
that are truly static; elements depending on props/state should stay in render. Use
`data-`/ARIA attributes to keep accessibility stable when hoisting.
