# Knowledge map

Examples of where durable knowledge belongs in Plan Flow. `AGENTS.md` remains the owner
map; if the two disagree, `AGENTS.md` wins.

| If you learned... | Write it to... |
| --- | --- |
| A new feature is next in the build order | `PLAN.md` §Build order |
| An extension API point or type changed | `PLAN.md` §What an extension can add / §Writing an extension |
| A UI rule/token/height/icon meaning changed | `DESIGN.md` in the relevant section; add icon row before use |
| A new test command, gate or eval row | `AGENTS.md` §Gates / §Evals |
| A layout module or daemon ownership detail | `AGENTS.md` §Layout |
| How a feature should look/behave before coding | `plans/<feature>.md` + screenshots (pattern: `plans/picker.md`) |
| A repeatable agent workflow/checklist | `.agents/skills/<name>/SKILL.md`, reference files when split |
| A bug's regression proof | `tests/unit`/`tests/e2e` fake-agent scenario; eval if real-model dependent |
| A one-off debugging command or session note | Conversation only; don't persist unless it becomes a durable rule |

## Examples

- **Good:** Side chat selection behavior changed: update `DESIGN.md` §Side chats, add a
  fake-agent/e2e test, and only update skill references that point to that rule.
- **Good:** Daemon protocol bump: update `AGENTS.md` eval row if gate changes, add a
  `daemon.test.ts` scenario, record protocol constraint in `PLAN.md`/code comments where
  the daemon is defined.
- **Bad:** Creating `brain/my-notes.md` with product rules that already belong in
  `DESIGN.md`/`PLAN.md`, or copying a rule into three skill files so they drift.

## Maintenance checklist

- [ ] Correct owner document chosen and read first
- [ ] Edited existing note/section instead of duplicating
- [ ] Rule update applied once at the source; other docs link to it
- [ ] Relative links and file paths valid
- [ ] No secrets, temp data, logs or speculative ideas added
- [ ] Stale sections removed or merged
