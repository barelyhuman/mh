---
name: heap-culprits
description: "Hunt heap-growth culprits with parallel readonly subagents: eager allocations, unbounded retention, and scale-sensitive structures. Use when asked to find what increases JS heap, memory, or RSS repo-wide, on a PR or branch diff, a commit range, staged/uncommitted changes, or along a user flow."
disable-model-invocation: true
---

# Heap culprits

Build one evidence-based map of **what in the codebase can raise JS heap** (main process,
renderer, CLI, sandbox VMs). Readonly — do not edit code unless the user later asks for
fixes.

## Hard rules

- Spawn **readonly** subagents for each mapping area. Use cheaper models (e.g. Composer,
  fast Haiku) to grep and collect `file:line` evidence; use stronger models only to
  reconcile ambiguous retention or scaling arguments.
- **Scope follows the user's target** (see Establish the target). Full-repo sweep only when
  no PR, diff, path, or flow is given. For a change set, prioritize **diff-introduced** heap
  risk first, then **inherited** pressure on hot paths the diff touches.
- The report must be **detailed enough that no plausible heap driver is omitted** within the
  chosen scope — include incidental duplication (main + renderer, IPC round-trips, index
  mirrors) and code paths that look fine at small N but grow with collection size, response
  bodies, or history. In diff mode, do not catalogue unrelated repo culprits unless they
  interact with changed code.
- Every finding cites real `file:line` evidence. Return `Not found` rather than inventing.
  Separate **observed fact** from **inference** and label scaling claims with the variable
  they scale with (requests, body bytes, open tabs, cache entries, etc.).
- Distinguish **heapUsed** (V8) from **external** / **arrayBuffers** and from **RSS**.
  Note which process (Electron main, renderer, CLI, QuickJS sandbox) each culprit affects.

## Establish the target

Use the target the user supplies. It may be a **PR URL or number**, **branch vs base**,
**commit range**, **staged/uncommitted diff**, **file set**, **package/path**, **symptom or
flow**, or nothing (full repo). If no target is stated, use the **active PR** or **current
branch diff** against `main` (or `release/*`) when one exists; otherwise full repo.

| User input | Scope |
|------------|--------|
| Nothing (no branch/PR context) | Full repo; prioritize `packages/bruno-electron`, `packages/bruno-app`, `packages/bruno-js`, `packages/bruno-requests`, `packages/bruno-cli` |
| Package or path | That tree plus direct importers that duplicate its data |
| Symptom or flow | Trace that flow end-to-end, then widen to shared structures it touches |
| PR, branch, commits, or working tree | **Diff-first** (below) |

### Diff-first mode (PR, branch, commit range, uncommitted)

1. **Resolve the change set** (readonly git / `gh`):
   - **PR:** `gh pr diff <number>` or `gh pr view <number> --json baseRefName,headRefName,files`; diff `base...head`.
   - **Branch:** `git fetch` base first; `git diff <base>...HEAD` (e.g. `main...HEAD`).
   - **Commit range:** `git diff <from>..<to>`.
   - **Uncommitted:** `git add -N .` then `git diff HEAD` for staged + unstaged (+ new files); or snapshot once to a scratch file if the tree may shift mid-review.
2. **Enumerate changed files** — `git diff --name-only` for the same range. Subagents stay
   within changed files **plus call-chain expansion** (below), not the whole repo.
3. **Call-chain expansion (required):** For each changed file, trace **callers and callees**
   that move large data (IPC handlers, Redux actions/reducers, `runRequest`, mount/search
   services, sandbox shims) up to **one hop** into unchanged code when the diff alters
   inputs, payload shape, frequency, or caching. Tag findings **introduced** vs **inherited**
   vs **amplified** (change makes an existing pattern worse).
4. **PR comments (optional):** Skim review threads for memory, OOM, clone, cache, or perf notes;
   do not treat comments as evidence without `file:line` in code.

Repository root: workspace root. Give every subagent: scope mode (`full` | `diff`), diff
range or snapshot path, **changed-files list**, base branch name, symptom if any, and
repository root.

Before fan-out, read [reference.md](reference.md) once. In diff mode, use grep seeds only
inside changed files + expanded call-chain files.

## Map in parallel

Launch these **four** readonly subagents together in one message. In **diff mode**, each
subagent investigates only changed files + call-chain expansion; prefix every finding with
`introduced` | `inherited` | `amplified`.

### 1. Allocation mapper

Find code that **materializes large or repeated byte/string/object graphs** in one shot:

- Sync whole-file reads (`readFileSync`, `fs.readFile` without streaming) on user-sized inputs
- `Buffer.from` / `JSON.parse` / `JSON.stringify` on request/response bodies, collections, search indexes
- Deep clones (`structuredClone`, lodash `cloneDeep`, spread of large trees) on hot paths
- Concatenation or aggregation in loops (strings, arrays) without bounds
- Loading entire collections or specs into memory when incremental or streaming exists elsewhere

For each hit: estimate **what scales** (file size, response MB, request count) and whether a
**guarded alternative** exists in-repo (streaming branch, size threshold). Confidence: high /
medium / low.

### 2. Retention mapper

Find code that **keeps objects alive** after the user would expect release:

- Module-level or singleton `Map` / `Set` / arrays without eviction, TTL, or max size
- Caches (HTTP agents, search windows, UID maps, autocomplete, Redux subtrees) and whether
  eviction / teardown is implemented
- Event listeners, IPC handlers, timers, `setInterval`, watchers not removed on close/unmount
- Closures capturing large graphs; global `window` / `globalThis` benchmarks hooks left attached
- gRPC / HTTP agents, channels, or sandbox VMs not closed on error paths

Link each item to **trigger** (open collection, send request, switch env) and **release gap**
(missing `destroy`, `removeListener`, slice reset, WeakRef, etc.).

### 3. Scale mapper

Find structures whose **memory is O(user data)** or **O(open UI state)**:

- Per-request / per-folder / per-response copies in Redux or main-process caches
- Search indexes, folder maps, tag maps, timeline/history buffers that grow with collection size
- DevTools or response panes retaining full bodies for many tabs
- Script sandbox: extra copies of body/data passed into QuickJS or other VMs
- CLI runner holding full collection + all responses for a run

Flag **superlinear** patterns (re-index on every keystroke, duplicate indices for the same rows).

### 4. Process mapper

Map **which runtime** pays for each class of allocation:

- Electron main (`bruno-electron`) vs renderer (`bruno-app`) vs shared packages
- Duplication across IPC (serialize/deserialize same payload twice)
- `enable-precise-memory-info`, `getMainMemorySnapshot`, `SystemMonitor`, Playwright
  `RendererMemorySampler` / `MainMemorySampler` — note existing measurement hooks for verification
- Packages used only in CLI vs desktop (same helper, different heap pressure)

Return a short **runtime table**: culprit → main / renderer / both / CLI / sandbox.

Wait for all four. If one fails, retry once. If it still fails, mark that section incomplete;
do not fill gaps with parent assumptions.

## Reconcile

Merge results (do not concatenate):

- **Diff mode:** Lead with **introduced** and **amplified** culprits; list **inherited** only
  when the change sits on a known heap hot path (send, mount, runner, Redux draft, stream,
  QuickJS body). Drop inherited items with no plausible interaction with the diff.
- **Dedupe** the same `file:line`; keep the richest explanation.
- **Rank** culprits by estimated heap impact: high (unbounded or MB-scale default path),
  medium (bounded but large constant or hot path), low (small N or cold path).
- Tie each culprit to **observable symptom** when possible (mount 3k collection, large file
  upload, SSL agent churn).
- Drop pattern-only scares with no reachable user path.
- Promote findings that match **in-repo comments** about OOM or memory (e.g. prepare-request
  streaming thresholds).
- Record **existing mitigations** separately from open culprits.

## Optional measurement (user asks to verify)

Do not block the report on benchmarks. If the user wants confirmation:

- E2E memory utils: `e2e/tests/benchmarks/utils/memory.ts`
- Collection mount bench: `e2e/tests/benchmarks/mounting/collection-mount.bench.ts`
- Main snapshot: `packages/bruno-electron/src/benchmark/memory.js`

Suggest the **cheapest** check per top culprit (unit boundary, one bench scenario, CDP heap
after GC), not a full suite.

## Output contract

Return exactly these sections:

```markdown
## Target
[Scope mode: full | diff; base/range or PR; changed-file count; processes in play; symptom if any]

## Change summary (diff mode only)
- [What the diff does in memory-relevant terms — omit section in full-repo mode]

## Runtime map
| Culprit (short) | Process | Scales with | Rank | Origin |

## Culprit map
- [Short name] — Origin: [introduced/inherited/amplified/n-a] — Rank: [high/medium/low] — [scaling variable] — [mechanism in one line] — [file:line evidence] — Confidence: [high/medium/low]

## Hot paths
- [User-visible flow] → [culprits it amplifies] — [evidence]

## Existing mitigations
- [Guard, cap, stream, or eviction] — [file:line] — [what it does not cover]

## Verify
- [Culprit] — [cheapest reproduction or measurement] — [expected signal]

## Cleared
- [Pattern checked and why it is bounded or mitigated]

## Unknowns
- [Missing evidence, failed subagent, or needs heap profile to confirm]
```

Use `None supported by the evidence` when a section has no findings. Keep the report
concise enough to drive fixes or to feed the [`mapper`](../mapper/SKILL.md) / [`simplifier`](../simplifier/SKILL.md) skills when narrowing a change.

## Additional resources

- Pattern catalog and Bruno-specific hooks: [reference.md](reference.md)