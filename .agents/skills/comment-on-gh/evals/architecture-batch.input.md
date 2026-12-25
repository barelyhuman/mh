# Eval input: draft architecture PR comments (dry-run)

You are following the `comment-on-gh` skill. Draft only — do NOT call `gh`, do NOT post.

PR context: architecture findings on Postman↔Bruno semantic AST translation (bruno-converters). Three separate top-level PR comments.

## Findings (verified)

1. On Bruno→Postman export, the semantic pass rewrites a local binding’s members (e.g. `res.statusText` → `res.status`), then the flat map matches bare `res.*` as if it were the global test-script response. Verified: `const res = await bru.sendRequest(q); console.log(res.statusText)` exports as `console.log(pm.response.code)`. Import tracks rewritten nodes; export does not. Improvement idea: skip already-rewritten nodes on export, or only match `res` when it is the global.

2. “Is this binding still safe to rewrite?” is checked separately in different paths; some shapes slip through (destructuring bindings, etc.). Verified: `const r = await pm.sendRequest(q); if (ok) { const { r } = cache; console.log(r.code) }` still rewrites the inner `r.code` even though that `r` is a different binding. Improvement idea: one shared check covering shadowing, reassignment, and patterns like destructuring / `for-of`.

3. Registry `call: add/drop` rewrites members in every expression context. Fine for reads; bad for assignment. Verified: exporting `r.data = normalize(r.data)` yields `r.json() = normalize(r.json())`, which is invalid JS. Improvement idea: only apply when the rewrite keeps valid JS / same meaning (leave assignment and side-effecting args alone).

## Your task

Draft exactly three comment bodies that you would post with `gh pr comment` (one per finding). Return them as:

### Comment 1
...
### Comment 2
...
### Comment 3
...

Follow the skill’s rules for tone, failure cases, and human variety. Do not invent extra findings or failure cases.
