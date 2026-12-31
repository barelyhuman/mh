---
title: Dependency-Based Parallelization
impact: CRITICAL
impactDescription: 2-10x improvement
tags: async, performance
---

## Dependency-Based Parallelization

**Impact: CRITICAL (2-10× improvement)**

Start independent work immediately, then chain only the work that actually depends on an
earlier result. Plan Flow has no `better-all` dependency; plain promise chaining is enough.

**Incorrect: everything waits for the first operation**

```ts
async function loadWorkspace(path: string) {
  const workspace = await openWorkspace(path) // slow, independent
  const recent = await loadRecentModels()     // slow, independent
  const thread = await openThread(workspace.id)
  return { workspace, recent, thread }
}
```

**Correct: start independent work early, await where needed**

```ts
async function loadWorkspace(path: string) {
  const workspacePromise = openWorkspace(path)
  const recentPromise = loadRecentModels()
  const threadPromise = workspacePromise.then((workspace) => openThread(workspace.id))
  const [workspace, recent, thread] = await Promise.all([
    workspacePromise,
    recentPromise,
    threadPromise,
  ])
  return { workspace, recent, thread }
}
```

In Plan Flow, remember the daemon/API boundary: state pushes arrive over IPC, so avoid
inventing parallel fetches inside components when state is already pushed. Apply this rule
to daemon/client setup (`Client.establish`, `Threads` warmups, `Session` boot) instead.
