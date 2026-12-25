# Round 2 — refined skill vs golden

Same models and input as round 1. Skill after removing fill-in templates, adding verbatim + variety self-check.

## Scores

| Criterion | Sol | Sonnet | Grok |
|---|---|---|---|
| Separate | pass | pass | pass |
| Failure case (verbatim) | pass | pass | pass |
| Curious not accusatory | pass | weak (C1 “simpler fix”) | pass |
| Asks / invites | pass | pass | pass |
| Plain / short | pass (C1 a bit thin) | weak (still wordy; C2 long) | pass |
| Faithful | pass | pass | pass |
| Variety | pass | pass (improved) | pass |
| Golden proximity | medium | medium | high |

## Deltas vs round 1

- **Variety fixed** for Sonnet (was fail → pass): different openers (snippet / observation / registry topic).
- **Snippet drift reduced**: all three keep verified code; Grok/Sol use clear before→after.
- **Remaining:** Sonnet still reaches for “simpler fix” / “curious if that was considered”; Sol C1 is almost question-only and under-explains the two-pass interaction vs golden.

## Follow-up skill tweak (applied)

- Explicitly ban “right/simpler fix” and “curious if…” closers.
- Prefer `→` form; cap length; cut second prose restatement of the snippet.
