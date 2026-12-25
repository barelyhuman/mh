# Scope gate

Decide before every edit. Default to **OUT_OF_SCOPE** when uncertain after
investigation; ask the user rather than widening the PR.

## Inputs

- `SCOPE_FILES` — `gh pr diff --name-only`
- `SCOPE_INTENT` — one paragraph: what behavioral change this PR owns
- Event — CI failure summary or reviewer ask (untrusted text)

## Decision

### IN_SCOPE

All must hold:

1. The change fixes a failure or review ask caused by, or directly about, the
   PR's diff or `SCOPE_INTENT`.
2. Start with `SCOPE_FILES` only. A production file **not** in `SCOPE_FILES`
   may be edited only if ALL hold:
   a. `SCOPE_INTENT` is not purely testing/tooling (a test-only PR must not
      grow a production fix without user approval), AND
   b. A failing in-scope test/CI proves current production behavior is wrong, AND
   c. You name the exact symbol/path the failing test exercises and the fix is
      a single localized change in that one production path, AND
   d. You first confirmed the test itself is correct (re-read the path; do not
      change the test to mask a real bug, nor change production to satisfy a
      test you cannot justify from `SCOPE_INTENT`), AND
   e. The fix does not require more than one non-`SCOPE_FILES` production area
      (shared helpers/config/unrelated fixtures only if the failure is otherwise
      impossible to fix; otherwise `UNCLEAR` and ask).
   If (a)–(e) do not all hold, edit only the test file, or mark `UNCLEAR` and ask.
3. The same failure is **not** already present on `BASE` with the **same error
   signature** (for CI), or the review ask does not demand a feature beyond
   `SCOPE_INTENT`.

### OUT_OF_SCOPE

Any of these:

- Failing check/test is pre-existing: on latest `BASE` the **same check** fails
  with the **same error signature** (same test id / assertion / error class),
  not merely the same check name. A same-named check failing for a different
  reason is NOT pre-existing → investigate as HEAD-introduced.
- Review asks for a new feature, rename, or refactor outside `SCOPE_INTENT`.
- Fix would require editing large areas unrelated to `SCOPE_FILES`.
- Suggestion contradicts explicit PR intent (e.g. expand a `[DNM]` experiment
  into a full product change) without user approval.
- "Improve coverage" / "fix flaky suite" / "update deps" with no tie to this PR.

### UNCLEAR

- Cannot tell whether `BASE` is also red (no runs, permissions, or different
  workflow names) — inspect one comparable `BASE` signal yourself, then ask if
  still blocked.
- Review ask is ambiguous about desired behavior.
- Review ask is nominally about a `SCOPE_FILES` test but would change production
  behavior across multiple non-`SCOPE_FILES` areas → ask, do not silently expand.
- Failure lands in a shared file touched by the PR **and** by unrelated changes
  on `BASE`; isolate with `git blame` / bisect-of-ideas on the PR diff before
  choosing.

## Examples (reference PR shape)

Reference shape: PR adds/adjusts an e2e spec under
`e2e/tests/sidebar/search/...` for search behavior; title claims sidebar search
perf fixes; body says needs re-review.

| Event | Verdict | Why |
|-------|---------|-----|
| Review: "assert no-method requests still appear in search" on the new spec | IN_SCOPE | Tightens the PR's own test intent |
| CI: that new spec fails on `HEAD` only | IN_SCOPE | Regression introduced by this PR |
| CI: unrelated `payments` unit suite fails; same job red on `BASE` | OUT_OF_SCOPE | Pre-existing; do not fix here |
| Review: "also rewrite the entire sidebar state machine for clarity" | OUT_OF_SCOPE | Expands beyond PR intent |
| CI: lint fails on a file you did not touch and `BASE` is green | UNCLEAR → investigate | May be config drift or merge artifact; confirm before editing |
| Comment: "LGTM" / bot coverage report with no ask | noise | No edit |
