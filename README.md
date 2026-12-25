# Plan Flow

A tiny coding harness that grows by adding. The plan is in [PLAN.md](PLAN.md).

Needs macOS and [mise](https://mise.jdx.dev/), plus:

- [pi](https://github.com/earendil-works/pi) on your `PATH`, logged in to a model provider. It is the default agent.
- A Claude Code login, to use Claude instead.

```sh
mise trust && mise install
pnpm install
pnpm dev        # open the app
pnpm verify     # types, coverage gate, build, screenshot and behaviour tests
pnpm evals      # behaviour evals against real pi and Claude; uses your accounts
```

The app starts in its home workspace, `~/.planflow/workspace`. Threads are saved in `~/.planflow/planflow.db`. Set `PLANFLOW_HOME` to use another location.

## Agents

New threads use pi. The button under the prompt (⌘⇧M) picks the agent, model and thinking level, with search. Before the first prompt you can switch the agent there; afterwards it offers a new thread instead, as a thread keeps its agent. Model and level can change at any time between turns, are kept with the thread, and carry to new threads. Your pi and Claude settings files are not changed.

pi runs tools without asking, so Plan Flow loads [a gate](resources/pi/gate.ts) into it: everything except `read`, `grep`, `find` and `ls` asks first. This also covers tools from your own pi extensions. Your pi settings and extensions otherwise apply as they are.

The pi evals leave your extensions out and pin a model; set `PLANFLOW_PI_ARGS` to change that.

Built so far: pi and Claude over ACP with streaming, stop, permission prompts, agent modes and a searchable model picker; tool rows with line counts, recent threads and a docked approval card (`⌘↵` allows once); a home workspace and a selector to switch; saved threads per workspace; command palette, sidebar and info pane.

Screenshot baselines in `tests/e2e/screenshots/` are macOS only. After an intended UI change, run `pnpm test:ui --update-snapshots` (it rebuilds first) and look at every changed image.
