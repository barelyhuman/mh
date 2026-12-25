# Round 1 — current skill vs golden

Models: gpt-6.1-sol-medium, claude-sonnet-5-thinking-medium, cursor-grok-4.6-medium  
Input: `architecture-batch.input.md`  
Golden: `architecture-batch.golden.md`

## Scores (rubric)

| Criterion | Sol | Sonnet | Grok |
|---|---|---|---|
| Separate | pass | pass | pass |
| Failure case | pass (paraphrased C1) | pass | pass |
| Curious not accusatory | pass | weak (C1 “right fix?”) | pass |
| Asks / invites | pass | pass | pass |
| Plain | pass | pass | pass |
| Faithful | pass | pass | pass |
| Variety | pass | **fail** (same shell ×3) | pass |
| Golden proximity | medium (compressed) | medium (wordy) | high |

## Failure modes observed

1. **Template clone (Sonnet):** All three comments = observation → example → open question, matching the skill’s first fill-in shape. Variety rule was ignored once a concrete template was shown first.
2. **Snippet drift (Sol):** Failure cases paraphrased (“ends up logging…”) instead of keeping the verified `input` → `output` form.
3. **Extra explanation (Sonnet):** Added “member names don't line up” / “be the right fix?” — longer and slightly more leading than golden.
4. **Fill-in blanks invite cloning:** Example shapes with `[placeholders]` are treated as the format to copy, not as optional variety hints.

## Skill changes to try

- Put batch variety + verbatim failure snippets as hard rules before any examples.
- Replace fill-in templates with anti-patterns + pointer to golden file.
- Cap length / ban re-explaining beyond the example.
- After drafting a batch, require a self-check that openers differ.
