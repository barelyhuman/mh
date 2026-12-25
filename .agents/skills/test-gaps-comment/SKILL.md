---
name: test-gaps-comment
description: "Find supported behavioral test gaps with the mapper, rewrite them as concise directions, and post one Test gaps comment on a GitHub pull request. Use only when explicitly invoked to comment on a PR."
disable-model-invocation: true
---

# Test Gaps Comment

Post one concise GitHub PR comment containing only actionable, evidence-backed
test gaps.

## Get the coverage map

Use a mapper report already present in the conversation only when it covers the
same PR and contains all sections from the mapper output contract. Otherwise
read and follow the [`mapper` skill](../mapper/SKILL.md) against the PR.

Read **Behavior map**, **Breakage map**, **Coverage map**, and **Test gaps**
together. Keep a gap only when:

- it covers observable behavior that matters to a caller, user, or integrated
  system;
- the coverage map does not identify a test that already proves the behavior;
- it would catch a concrete regression or mapped breakage condition; and
- the requested assertion does not pin private implementation details.

Drop speculative, duplicate, already-covered, and style-only suggestions.

## Write the comment

Rewrite each retained gap as one short imperative direction to the author.
Name the scenario and expected observable outcome. Include a file or component
only when it makes the direction clearer.

The complete comment must have this shape, with one point per line and no
preamble, summary, severity label, or footer:

```markdown
### Test gaps
- Add coverage for [scenario] and verify [observable outcome].
- Verify [boundary or failure case] produces [observable outcome].
```

Use as few bullets as the evidence permits. Do not expose private repository
details beyond what belongs in the PR.

## Post once

1. Resolve the user-specified PR. If none was specified, resolve the active PR
   for the current branch with GitHub CLI.
2. Verify the resolved PR number and repository before posting. A missing PR,
   authentication failure, or ambiguous target is a blocker; do not guess.
3. If no supported gaps remain, do not post. Reply locally that no actionable
   test gaps were found.
4. Submit the complete body in one `gh pr comment` call. Do not split it across
   comments.
5. Return the PR URL and confirm that one comment was posted. Do not post a
   second comment to correct wording; report any post-submit problem locally.
