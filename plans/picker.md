# Plan: one searchable agent and model picker

Status: **built**. Modelled on bb's `ModelReasoningPicker`.

## Goal
One control under the prompt answers "who answers, with which model, thinking how hard". It replaces the agent and thinking pop-ups.

## Design

Closed:

```
[⌂ home ⌄]  [pi · Claude Sonnet 5.6 · medium ⌄]  [Ask ⌄]              [↑ Send ↵]
  workspace   the picker                           Claude only
```

Open (above the trigger, 320px):

```
┌──────────────────────────────────┐
│ [ pi ]  Claude                   │  agent
│ 🔍 Search models                 │  focused on open
├──────────────────────────────────┤
│ RECENT                           │
│ Claude Sonnet 5.6   anthropic  ✓ │
│ GLM 5.3            cloudflare    │
│ ANTHROPIC                        │
│ Claude Opus 5.6                  │  scrolls
│ …                                │
├──────────────────────────────────┤
│ Thinking  low [medium] high max  │
└──────────────────────────────────┘
```

(The magnifier above stands for `LuSearch`.) Mockups drawn with the app's stylesheet: `picker-light.png`, `picker-dark.png`.

Taken from bb: one trigger, agent tabs, search, a checked list, reasoning at the foot. Left out: speed tiers, "More models", handoff with context, provider logos (DESIGN.md allows only Lucide).

### Behaviour
- **Search** matches model name, id and provider, every word, in any order. No results says "No models match".
- **After the first prompt** the other agent's tab reads "New thread with Claude" and does that. Model and thinking can still change.
- **Loading:** switching tab on a new thread starts that agent; the list says "Starting…" until it answers.
- **Errors:** a failed switch shows the agent's reason above the composer, not in the thread (a thread item would count as using the thread). The old model stays selected.
- **Claude's Ask / Auto / Plan** stays its own pop-up. It controls permission, so it should not hide inside a model list.
- **Workspace** stays its own picker (⌘O). Both use one component.

### Keyboard
| Key | Does |
|---|---|
| ⌘⇧M | open or close |
| ↑ ↓ | move |
| ↵ | choose and close |
| ← → | thinking level, while the search box is empty |
| Tab | agent tabs, search, thinking |
| esc | close, back to the prompt |

Also a ⌘K command, "Choose model…", as every action is a command.

## Build

1. **State** (`src/shared`): `ThreadState.settings` holds ACP config options (`model`, `thought_level`). When a `thought_level` option exists, pi's duplicate `modes` are dropped.
2. **Session** (`src/main`): read `configOptions` from new, load and resume, follow `config_option_update`, add `setOption` via `session/set_config_option`.
3. **Remember**: each thread keeps its own model and level. New threads take the agent's last picked ones. Recent = last three picked.
4. **UI**: add `ModelPicker` (its own component: its keys differ from the palette's); remove the two pop-ups.
5. **Docs**: DESIGN.md (picker rules, `LuSearch`), PLAN.md, README.

## Evidence
- **Unit:** search, grouping, keyboard, tabs before and after the first prompt, a failed switch keeps the old model.
- **Fake agent:** offers config options, a long model list and a failing model.
- **Screenshots** (light and dark): closed, open, searching, no results, loading, used thread, smallest window.
- **Evals:** real pi switches model and the next turn uses it; the choice survives a restart; `~/.pi/agent/settings.json` is unchanged afterwards. The same switch on Claude.
- **Review:** Apple HIG popover and search-field guidance, then an aesthetics pass on every image.

## Notes
- pi offers 121 models here; grouping and search carry that.
- With the user's own extensions on, a picked model was the one that answered. pi-acp only reports options after a change the app asked for, so if an extension switches model by itself the button is stale until the next switch.
- The workspace picker and Claude's permission mode stay separate.
