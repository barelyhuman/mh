# Plan Flow: core, UI and extensions

## 1. Goal of the core
A tiny harness of my own. Cursor's way of working, with any provider, and no companion tools. It starts minimal and grows by adding.

Core loop: open app → prompt → (optionally) plan → run → review. A plain prompt always runs directly.

Agents live in a local daemon, so they are warm when the app opens and turns finish while it is closed. Agents connect through ACP: `pi-acp` for pi (the default), `claude-agent-acp` for Claude, `codex-acp` for Codex, `opencode acp` for others. Stack: Electron, TypeScript, React, Monaco; Node and pnpm pinned by mise.

## 2. UI layout
The middle is where work happens. Chat, plans, the editor and diffs are all tabs there. The sides only help you find and understand things.

The app starts ready in its own **home** workspace (`~/.planflow/workspace`). The selector in the composer (`⌘O`) switches to a recent folder or a typed path. Threads are saved per workspace in `~/.planflow/planflow.db`, and the sidebar lists them all.

A fresh thread shows only chat and the composer:

```
┌──────────┬──────────────────────────────────────┬───────────┐
│ SIDEBAR  │ Fix the login bug · main             │ INFO      │
│ threads  │ ──────────────────────────────────── │ (no tabs) │
│ by       │ chat                                 │ worktree  │
│ project  │                                      │ agent     │
│          │ ┌ COMPOSER ────────────────────────┐ │ changed   │
│          │ │ prompt…      agent · model · plan│ │ files     │
│          │ └──────────────────────────────────┘ │           │
└──────────┴──────────────────────────────────────┴───────────┘
  ⌘B                      ⌘K = palette                 ⌘J
```

When a second tab opens, pills appear in the header row that is already there, so nothing moves down:

```
│ Fix the login bug · main     [Chat] [Plan] [Review] [app.ts]│
```

The Review tab gets the whole middle:

```
│ Fix the login bug · main     [Chat] [Plan] [Review]         │
│ ───────────────┬──────────────────────┬──────────────────── │
│ ▾ src          │ before               │ after               │
│   app.ts  M    │                      │                     │
│   ui.ts   A    │                      │        split·inline │
└────────────────┴──────────────────────┴─────────────────────┘
  j/k file · n/p change · ←/→ collapse/expand · esc chat
```

Rules
- The header row has a fixed height and always exists. Tab pills only show or hide inside it.
- The info pane shows facts and links, never documents. Clicking a changed file opens it in a middle tab.
- Sidebar and info pane are closed until asked for, and remember their size.
- Tabs belong to their thread, and are switched and closed from the keyboard.
- Row actions appear on hover or keyboard focus, never permanently.
- Everything is a command: reachable from ⌘K and bindable to a key.
- Quiet greys, system font, 1px lines, no shadows. Colour only where it means something; see DESIGN.md.

## 3. What is core and what is an extension
**Core** is what must work for an extension to be written or repaired:

| Core | Bundled extensions |
|---|---|
| Window, sidebar, tab area, info pane | Plan tab |
| Chat, composer, thread list | Editor tab |
| Command palette and keybindings | Review tab |
| ACP connection, stop, permission prompts | Worktrees |
| Extension loader, safe mode | Terminal tab |
| The agent daemon | |

Bundled extensions use the same API as mine and can be turned off. To change how one works, edit its source.

## 4. What an extension can add
Extensions **add**. They never replace or override a built-in screen.

| Point | Example |
|---|---|
| `commands` | "Copy last reply", with a key |
| `rowActions` | Archive on a thread; Revert on a diff file |
| `tabs` | A middle tab: terminal, git log |
| `info` | A section in the info pane: branch status |
| `composer` | A control beside agent and model; an `@` mention source |
| `renderers` | How a new tool or file type is drawn |
| `events` | Run tests when a turn ends |
| `beforeSend` | Add project context to a prompt |
| `agents` | A new ACP command to run |
| `mcpServers` | Give agents a new tool |
| `themes` | A new set of colour and spacing values |
| `settings` | Its own settings, in a generated form |

If two extensions claim the same key or renderer, built-ins win and the app says which was ignored.

## 5. Writing an extension
A folder in `~/.planflow/extensions/`:

```
revert-file/
  package.json    name, apiVersion, entry points
  main.ts         Node side: git, files, processes (optional)
  ui.tsx          React side (optional)
```

```ts
// ui.tsx
export default function activate(app: PlanFlow) {
  app.rowActions.add('diff.file', {
    id: 'revert',
    title: 'Revert file',
    key: 'r',
    run: (file) => app.main.call('revert', file.path),
  })
}
```

```ts
// main.ts
export default function activate(app: PlanFlowMain) {
  app.handle('revert', (path) => app.git(['checkout', 'HEAD', '--', path]))
}
```

- **So far:** `commands`, `rowActions` on `thread` rows, `tabs` (a plain DOM `mount`), and `main.ts` with `handle`, `emit`, `require` and `resolve`; `app.git` and `diff.file` rows come with the Review tab. The types are in `src/shared/extension.ts`, imported as `import type … from 'planflow'`. `ui.tsx` can bundle packages it can resolve; React views wait for the Plan tab. Bundled extensions live in `resources/extensions` and win over a folder of the same name.
- **Processes:** each `main.ts` runs in a process of its own, so a crash takes neither the app nor the agents with it.
- **Live reload:** saving a file rebuilds and reloads that extension only. Everything it registered is removed first.
- **Failure:** a crash in an extension's view or command shows its name and a Disable button. Start with ⇧ held to load none.
- **Self-knowledge:** the API types, this document and two examples ship where the agent can read them. "New extension" opens a thread in the extensions folder.
- **Versioning:** `apiVersion` in the manifest; a mismatch disables the extension with a message.
- **Trust:** extensions run with my full permissions, and are not walled off from each other or from the app: any `ui.tsx` can send a prompt, answer a permission request or call another extension, the terminal's shell included. So whatever can write to the extensions folder can do all of that. Only my folder loads automatically; a project's extensions ask first.

## 6. Build order
1. Window, layout, palette, one prompt to Claude streamed in *(done)*
   - Home workspace, workspace selector, saved threads *(done)*
   - Model picker: agent, model and thinking level, with search *(done)*
2. Loader and live reload, with `commands` and `rowActions` *(done)*
3. The agent writes a row action from inside the app
4. Plan tab, adding `composer` and `beforeSend` (`tabs` came with the terminal)
5. Editor and Review tabs, adding `info`
6. Worktrees

A second provider came early: pi is the default agent, Claude stays selectable *(done)*.

Each API point is added when something needs it, not before.

The MVP is done when I can plan, run, edit and review a real change to this app from inside it.

## Plan tab
The plan opens as a middle tab. Comment on any line or selection, send the comments back, get a revision, then press Run.

## Editor tab
Monaco: open a file by quick-open or from a link, edit, save, warn if the agent changed it on disk. No language server or debugger.

## Not in the MVP
Stacking, language-server features, debugging, mobile and remote access, a marketplace.

## Risks
- pi has no permissions of its own. The gate in `resources/pi` is all that asks, so it fails closed.
- `pi-acp` is a young adapter and is pinned.
- Claude through ACP is untested with my login, including the plan approval step.
- A live extension API can sprawl. Adding points only on demand is the guard.
