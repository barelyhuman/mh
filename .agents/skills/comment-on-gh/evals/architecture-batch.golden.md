# Golden answers (PR #9460 — do not post; reference only)

Source: https://github.com/usebruno/bruno/pull/9460
Comments: 7479094338, 7479094339, 7479094510

## Comment 1 — export flat map rematches rewritten `res`

On export, the semantic pass can turn a local `res.statusText` into `res.status`, and then the flat map treats that bare `res.*` like the global response. I hit this with:

`const res = await bru.sendRequest(q); console.log(res.statusText)` → `console.log(pm.response.code)`

Worth skipping nodes the semantic pass already rewrote (import already tracks something like that), or only matching `res` when it really is the global?

## Comment 2 — binding safety split across paths

Binding safety looks split across a few places right now, and some shapes slip through. This one still rewrites the inner `r` even though it is a different binding:

`const r = await pm.sendRequest(q); if (ok) { const { r } = cache; console.log(r.code) }`

Could one shared check own shadowing, reassignment, and patterns like destructuring / `for-of`?

## Comment 3 — `call: add/drop` without expression context

`call: add/drop` is great for reads, but it seems to fire on every member use. Exporting

`r.data = normalize(r.data)`

gave me `r.json() = normalize(r.json())`, which is not valid JS. Should that transform only run when the rewrite keeps the same meaning (assignment / side-effecting args left alone)?
