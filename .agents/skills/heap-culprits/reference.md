# Heap culprits — reference

Read when executing the heap-culprits skill. Not a checklist to paste into the report; use
it to seed searches and to interpret findings.

## Diff / PR scope (quick commands)

Resolve the change set before fan-out; keep one diff snapshot per run.

| Target | Command |
|--------|---------|
| Branch vs `main` | `git fetch origin main && git diff origin/main...HEAD` |
| PR by number | `gh pr diff <n>` and `gh pr view <n> --json files,baseRefName,headRefName` |
| Commit range | `git diff <from>..<to>` |
| Working tree | `git add -N . && git diff HEAD` |
| Changed paths only | `git diff --name-only <range>` |

**Call-chain expansion** (one hop): from each changed path, follow imports/calls into
`ipc/network`, `ReduxStore/slices/collections`, `services/mount`, `services/search`,
`sandbox/quickjs`, `runner-exchange`, `utils/common.js` (`parseDataFromResponse`), when the
diff touches request/response bodies, clones, caches, or IPC payloads.

**Origin tags:** `introduced` = new allocation/retention in diff; `amplified` = higher
frequency or larger payloads via diff; `inherited` = pre-existing hot path the diff calls.

## Metrics vocabulary

| Signal | Where | Meaning |
|--------|--------|---------|
| `heapUsed` | `process.memoryUsage()`, CDP `JSHeapUsedSize` | V8 JavaScript heap |
| `external` / `arrayBuffers` | `process.memoryUsage()` | Native buffers tied to JS |
| `rss` | `process.memoryUsage()` | Resident set (wider than heap) |
| Renderer heap | CDP `Performance.getMetrics` | Chromium renderer V8 |
| `workingSetSize` | `app.getAppMetrics()` | OS-level per-process memory |

Bruno enables `enable-precise-memory-info` in `packages/bruno-electron/src/index.js`.

## In-repo measurement tooling

| Tool | Path | Use |
|------|------|-----|
| Renderer sampler | `e2e/tests/benchmarks/utils/memory.ts` → `RendererMemorySampler` | Peak renderer `JSHeapUsedSize` by phase |
| Main sampler | same file → `MainMemorySampler` | Peak main `heapUsed`, `rss`, `external`, `arrayBuffers` |
| Post-GC retained | `RendererMemorySampler.measureRetainedBytes` | Heap after `HeapProfiler.collectGarbage` |
| Main snapshot | `packages/bruno-electron/src/benchmark/memory.js` | `getMainMemorySnapshot()` for benches |
| System monitor | `packages/bruno-electron/src/app/system-monitor.js` | Live CPU/memory to renderer (not a profiler) |

## Documented OOM / memory-aware paths

Search comments and branches mentioning heap or memory:

- `packages/bruno-electron/src/ipc/network/prepare-request.js` — large file bodies streamed to avoid loading entire file into heap
- `packages/bruno-cli/src/runner/prepare-request.js` — same pattern for CLI
- `packages/bruno-requests/src/utils/agent-cache.ts` — `MAX_AGENT_CACHE_SIZE` (100); evicted agents destroyed
- `packages/bruno-js/src/sandbox/quickjs/shims/bruno-request.js` — avoids extra body copy on VM heap
- `packages/bruno-requests/src/grpc/grpc-client.js` — channel close on errors (subchannel leaks)

## Grep seeds (starting points, not exhaustive)

Run scoped ripgrep from repo root; refine per package.

**Eager I/O and bodies**

```text
readFileSync|readFile\(
createReadStream
Buffer\.from
JSON\.parse|JSON\.stringify
structuredClone|cloneDeep
```

**Retention and caches**

```text
new Map\(|new Set\(
\.on\(|addListener|ipcRenderer\.on
setInterval|setTimeout
agentCache|MAX_.*CACHE
WeakMap|WeakRef
```

**Scale-sensitive domains (Bruno)**

```text
packages/bruno-app/src/providers/ReduxStore/
packages/bruno-electron/src/services/search/
packages/bruno-electron/src/cache/
packages/bruno-electron/src/utils/collection.js
packages/bruno-js/src/sandbox/
packages/bruno-app/src/components/ResponsePane/
```

**Electron / IPC duplication**

```text
webContents\.send|ipcMain\.handle|ipcRenderer\.invoke
serialize|deserialize
```

## High-impact mechanism templates

Use these to classify evidence; each must still cite `file:line`.

1. **Unbounded cache** — Map grows with unique keys (TLS configs, URLs, collection paths) with no max or LRU.
2. **Mirror index** — Same rows stored in SQLite/search map + Redux + main cache.
3. **Response retention** — Full body kept per tab/run/history entry after UI navigates away.
4. **Collection materialization** — Entire tree parsed into objects on open or sync.
5. **Sandbox copy** — Body/string passed into VM in addition to main-process buffer.
6. **Agent/socket pool** — Persistent connections per host/cert combination.
7. **Search/watcher churn** — Rebuilds large in-memory maps on frequent events.

## Rank heuristics

| Rank | Typical shape |
|------|----------------|
| high | Unbounded growth on normal usage; or single operation loads multi‑MB default path |
| medium | Bounded by configurable N but large N default; or hot path duplicate allocation |
| low | Cold path, small constant, or already streaming with reasonable threshold |

## False positives to clear explicitly

- Test fixtures and mock buffers under `tests/`, `**/*.spec.js` — unless they mirror production anti-patterns at scale.
- Intentional in-memory drafts (unsaved script content) when bounded to one editor.
- One-shot build scripts (`generate-script-api`, manifest generation) — not runtime heap unless user scope includes build.