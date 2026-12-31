---
name: brain
description: >-
  Read and update Plan Flow's durable project knowledge across sessions. Use after debugging
  sessions, architecture decisions, rule changes, mistakes or corrections, or when the user
  says "remember this", "add to brain", "document this" or asks where a rule belongs. Routes
  knowledge to the existing repo documents instead of creating a duplicate vault.
---

# Brain

Persistent memory across sessions. Plan Flow has **no separate brain/ vault**: the repo's
documents are the brain, and each kind of knowledge has an owner. Read this before writing
any durable note; don't create a parallel notes directory.

## Ownership map

`AGENTS.md` owns the ownership table; keep this route aligned with it:

| Knowledge | Owner |
| --- | --- |
| Goal, build order, MVP scope, extension API | `PLAN.md` |
| UI rules, tokens, layout, interaction patterns, design checklist | `DESIGN.md` |
| Repo layout, run commands, gates, eval table, conventions | `AGENTS.md` |
| Feature design notes, mockups, plans | `plans/<feature>.md` with screenshots alongside (e.g. `plans/picker.md`) |
| Agent/developer workflow behavior | `.agents/skills/<name>/SKILL.md` (+ `.claude/skills/<name>` symlink) |
| App/test evidence for behavior | tests, fixtures, `evals/` (not prose notes) |
| Temporary/session-only thoughts | don't write |

If a new top-level document is truly needed, add its ownership line to `AGENTS.md` first,
link it from the relevant doc, and keep one owner per rule.

## Before writing

1. Read `AGENTS.md` ownership map and the target document.
2. Read nearby sections and existing feature notes (`plans/`) so you edit the existing
   owner instead of adding a duplicate note.
3. Apply the durability test: *Would this help a different task?*
   - Yes → update the owning doc above.
   - No, plan-specific → update the plan/feature note in `plans/`.
   - No, skill issue → update the skill file; if it changes a base rule, update
     `PLAN.md`/`DESIGN.md`/`AGENTS.md` first.
   - No, follow-up work → add it to the relevant plan/issue, not a scratch file.
4. If unsure, prefer no write over speculative content.

## Writing style

- Bullets over prose; no preamble; concise.
- Plain Markdown with `# Title`; relative Markdown links, not Obsidian wikilinks.
- Feature notes: lowercase hyphenated filename (`plans/side-chat.md`), status/goal/design/
  behavior/verification sections, screenshots beside the note as in `plans/picker.md`.
- Keep notes under ~50 lines; split by topic if longer.
- Never paste generated logs, credentials, `~/.planflow` data or eval results.

## Maintenance

- Delete outdated or superseded notes/sections when behavior changes; don't leave
  contradictions between docs and code.
- Merge overlapping notes before adding another one.
- When a rule changes, update the owner document once and point other docs/skills at it.
- After editing, re-read the target file for consistency with `DESIGN.md`/`PLAN.md` and
  check links/paths still resolve.
