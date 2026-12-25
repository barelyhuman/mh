---
name: comment-on-gh
description: Post isolated, tiny GitHub PR comments with the `gh` CLI — one comment per finding so each can be deleted alone. Human varied wording, curious tone, one concrete failure case each. No grouped comments, no buzzwords. Use when the user runs /comment-on-gh, or asks to comment on a PR finding-by-finding, post atomic PR review comments, or leave deletable line suggestions.
---

# Comment on GH

Post one tiny GitHub PR comment per finding with `gh`. Never bundle findings into one body.

## Resolve the PR

1. Use the user-specified PR, or the active PR for the current branch via `gh`.
2. Verify PR number and repository before posting. A missing PR, auth failure, or ambiguous target blocks; do not guess.
3. If nothing to post, say so locally and stop.

## Comment rules

- One finding → one comment. Never list multiple findings in a single body.
- Short: a few sentences max. No preamble, summary, severity label, footer, or buzzwords.
- Plain words. Curious and collaborative — invite the author’s take; do not blame or corner them. Avoid “Why … instead of …?”, “the right/simpler fix”, and closing stamps like “Curious because…” / “curious if that was considered…”.
- Include exactly one concrete failure case from the finding. Prefer the verified snippet **verbatim**, including an `→` between input and wrong output when both sides are short. Do not invent cases; do not add a second prose restatement of what the snippet already shows.
- Keep each comment about as short as a tight PR note (roughly 2–5 short sentences / lines). If you need a longer causal story, cut it — the snippet carries the proof.
- **Human, not templated.** Across a batch, each comment must open differently and place the example / question in a different order. Do not run the same shell three times. After drafting the batch, re-read the first line of each comment; if two share the same shape, rewrite one.
- Anti-patterns: identical openers; every comment starting or ending with the same stock phrase; multi-finding reviews; padding about “what seems like the right fix”.

Reference for tone and variety (do not post these; match substance and feel, not word-for-word): `evals/architecture-batch.golden.md` beside this skill when present.

### Line-tied code

Inline review comment on the changed line. Lead with a `suggestion` block when replacing code, then a short human note that includes the failure case. Vary the note across comments; do not append a fixed “Curious because …” footer every time.

Create each inline comment with its own `gh api` POST to `/repos/{owner}/{repo}/pulls/{pr}/comments`, passing `commit_id` (head of the PR), `path`, `line`, `side` (`RIGHT`), and `body`. One call per finding.

### Architecture or design

Top-level PR comment via `gh pr comment`. One finding, one failure snippet, one open question — order and wording must differ across the batch. Speak like a teammate who noticed something, not a rubric filling boxes.

## Post

1. Post each finding as its own comment (inline or top-level as above).
2. Do not wrap findings in one review summary or one multi-bullet comment.
3. Return the PR URL and how many comments were posted. Report post-submit problems locally; do not post a follow-up to fix wording.
