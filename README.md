# Plan Flow

A tiny coding harness that grows by adding: Cursor's prompt, plan, run, review loop on any agent that speaks ACP, in one small macOS app.

![A Plan Flow thread in dark mode: the reply renders markdown, the sidebar lists threads by workspace, and the info pane is open beside it](tests/e2e/screenshots/dark-reply-with-panes-darwin.png)

![The model picker in light mode: agent tabs, model search and thinking levels in one popover](tests/e2e/screenshots/light-picker-darwin.png)

Both pictures come out of the screenshot suite; see [tests/e2e/app.spec.ts](tests/e2e/app.spec.ts).

## Install

Needs macOS and [mise](https://mise.jdx.dev/). Plus one of:

- [pi](https://github.com/earendil-works/pi) on your `PATH`, logged in to a model provider. It is the default agent.
- A Claude Code login, to use Claude instead.

```sh
mise trust && mise install && pnpm install && pnpm dev   # install and open the app
```

## Usage

- **Prompt an agent.** New threads use pi; the button under the prompt (⌘⇧M) picks the agent, model and thinking level, with search. Before the first prompt you can switch the agent there; afterwards it offers a new thread instead, as a thread keeps its agent. Model and level can change at any time between turns, are kept with the thread, and carry to new threads.
- **Approve tool calls.** Permission requests arrive as a card docked above the composer; `⌘↵` allows once.
- **Take a tangent.** Select text in the conversation, then press **Move to side chat** in the popover beside it (or use ⌘K → “Move selection to side chat”). The side chat opens in the right pane beside the thread; selecting more text adds it to the same side chat, whose agent receives the moved excerpts as context. The parent thread stays whole. Closing the pane saves it; the side chat stays nested under its parent in the sidebar.
- **Resume work.** Threads are saved per workspace in `~/.planflow/planflow.db`; the app starts in its home workspace, `~/.planflow/workspace`, and the composer selector (`⌘O`) switches folders. Set `PLANFLOW_HOME` to use another location.
- **Navigate from the keyboard.** Command palette `⌘K`, sidebar `⌘B`, info pane `⌘J`.
- **Read what the agent did.** Tool calls are one row each — verb, target, line counts — and replies render markdown.

## Safe defaults

- pi runs tools without asking, so Plan Flow loads [a gate](resources/pi/gate.ts) into it: everything except `read`, `grep`, `find` and `ls` asks first. This also covers tools from your own pi extensions.
- Your pi and Claude settings files are not changed.
- Deleting a thread can be undone until the next delete.

## Support

macOS only. Agents: pi and Claude over [ACP](https://agentclientprotocol.com/) today; `codex-acp` and `opencode acp` are the planned next connections (see [PLAN.md](PLAN.md)).

## Owners

- [PLAN.md](PLAN.md) owns the goal, the build order and the extension API.
- [DESIGN.md](DESIGN.md) owns the UI rules.
- [AGENTS.md](AGENTS.md) owns the repository layout, commands and gates.

## Status

Early personal build. Prompt, stream, stop, approve, model pick and thread switching work; the extension loader, plan, editor and review tabs are still open on the build order in [PLAN.md](PLAN.md).
