---
title: Deduplicate Global Event Listeners
impact: LOW
impactDescription: single listener for N components
tags: client, performance
---

## Deduplicate Global Event Listeners

**Impact: LOW (single listener for N components)**

Plan Flow has no SWR dependency. Share window/document listeners through a module-level
registry or keep them in one owner component, and always clean up.

**Incorrect: N instances = N listeners**

```tsx
function useKeyboardShortcut(key: string, callback: () => void) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === key) callback()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [key, callback])
}
```

Mounting several shortcuts registers several `keydown` listeners and re-registers on
callback identity changes.

**Correct: one listener, ref-counted callbacks**

```tsx
const listeners = new Map<string, Set<() => void>>()
let attached = false

function onKey(e: KeyboardEvent): void {
  if (!e.metaKey) return
  for (const cb of listeners.get(e.key) ?? []) cb()
}

function useKeyboardShortcut(key: string, callback: () => void) {
  const latest = useRef(callback)
  latest.current = callback

  useEffect(() => {
    const cb = () => latest.current()
    let set = listeners.get(key)
    if (!set) listeners.set(key, (set = new Set()))
    set.add(cb)
    if (!attached) {
      attached = true
      window.addEventListener('keydown', onKey)
    }
    return () => {
      set!.delete(cb)
      if (set!.size === 0) listeners.delete(key)
      if (listeners.size === 0 && attached) {
        attached = false
        window.removeEventListener('keydown', onKey)
      }
    }
  }, [key])
}
```

In Plan Flow most global shortcuts already flow through `App.tsx`'s commands and
`window.addEventListener('keydown', onKey)`; prefer adding a `Command` there instead of a
new listener. For document listeners such as the selection popover, scope them to the
component that needs them and remove every listener in cleanup.

Use `{ passive: true }` for scroll/touch listeners that never call `preventDefault()`
(see [client-passive-event-listeners.md](client-passive-event-listeners.md)).
