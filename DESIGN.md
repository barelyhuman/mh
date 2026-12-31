# Design

Cursor's style: quiet greys, system font, round corners, 1px lines, no shadows. Quiet by default: row actions appear on hover or keyboard focus.

## Tokens
All colours are variables in `styles.css`, each with a light and a dark value. Don't write a colour anywhere else.

- Surfaces: `bg`, `side` (sidebar), `card`, `hover`, `select`.
- Text: `text`, `grey` (secondary), `off` (disabled only).
- Lines: `line` is faint; `strong` marks popovers and whatever waits for you.
- `dim` darkens the window behind a dialog.
- Colour only where it means something, always with a word or a sign beside it: `plus`/`minus` (line counts, failure), `attn` (waiting for you), `link` (real links only).
- No shadows, gradients, or decorative images. Depth is `card` on `bg` with `line`/`strong` borders, and `dim` behind dialogs.

## Shape and type
- Corners: 6 for rows and buttons, 12 for cards, messages and popovers, round for the one-line composer and Send.
- Sizes: 20/600 for the question on a new thread, 13 for everything you read or press, 12 for secondary text and code. Headings in a reply go up to 17. Nothing under 11.
- Heights: 26 sidebar row, 28 control and menu row, 40 one-line composer.
- Sidebar 216 (184 in a narrow window), conversation column 680. Both panes are closed until asked for.
- Labels are sentence case, never all capitals.
- Radii nest concentrically: inner radius plus its padding equals the outer radius, within the corner scale above.
- `text-wrap: balance` on short headings and `pretty` on body copy; `tabular-nums` on changing numbers such as ages and line counts, never on code or preformatted text.
- Interactive targets are at least 20×20 with 28×28 as the default. A smaller visual control extends its hit area with a pseudo-element, like `.resizer::after`, without overlapping another target.
- Icons align optically when geometric centering looks off; adjust spacing rather than mixing icon sets.

## Conversation
- What you said is a full-width card; the reply is indented under it.
- A tool call is one borderless row: verb, target, then `+2 −1`. Finished shows no status; "Waiting", "Running", "Failed" and "Not run" are words.
- Counts appear only once the change has happened.
- A failed sign-in is a card that says who, what to do, and keeps the agent's own words. Its buttons show only on the latest failure.

## Side chats
- A side chat holds part of a thread moved into it. The original thread stays as it was, active beside it.
- Native text selection in the main conversation shows a small popover near the selection: **Move to side chat**. It hides on scroll, collapse, or an open overlay. ⌘K also offers “Move selection to side chat”.
- The side chat opens in the existing right pane, using the same toggle and resizer, with a close button in its header. Closing the pane keeps the saved side chat; re-pane from its nested sidebar row.
- Its moved excerpts sit under “Moved from …” with role labels, then its own turns after a “Side chat” line. A later selection adds another excerpt to the active side chat; each excerpt goes to the agent once with the next prompt only.
- One side chat per thread for now. Its title starts “Side chat: ”, the sidebar nests it, indented, under its parent, and it stays out of Recent.
- The side chat shares the composer components: prompt, Send/Stop, model/thinking picker, and permission card. It has no workspace chooser or mode selector.

## Replies
Markdown, drawn by `Markdown.tsx` in the thread and in a plan. Style every element it can produce; the app's resets leave lists and paragraphs bare.

- Blocks are 8 apart. A heading has 16 above it.
- Headings follow the macOS text styles: `#` 17/700, `##` 15/600, every level below 13/700.
- Bulleted lists show bullets (disc, circle, square by depth). A task list shows its boxes instead.
- A quote is grey with a `strong` line at its start; a divider is a `line`.
- Footnotes sit under a `line`, 12 and grey.
- A picture is a link with its description: the page loads nothing from elsewhere.
- Each block takes the direction of its own text, so Arabic and Hebrew read from the right. Code stays left to right. Use `start` and `end`, not `left` and `right`.

## Icons
One family: **Lucide**, imported from [`react-icons/lu`](https://react-icons.github.io/react-icons/icons/lu/). Never mix in another set, and never use text characters or emoji as icons.

| Meaning | Icon |
|---|---|
| Home workspace | `LuHouse` |
| Other workspace | `LuFolder` |
| Browse or open a path | `LuFolderOpen` |
| Opens a selector | `LuChevronDown` |
| Selected entry | `LuCheck` |
| Search field | `LuSearch` |
| Clear search | `LuX` |
| Send | `LuArrowUp` |
| Stop | `LuSquare` |
| Delete a thread, remove a workspace from the list | `LuTrash2` |
| Waiting for approval | `LuCircleAlert` |
| Running | `LuLoaderCircle` |
| Failed | `LuCircleX` |
| New thread | `LuPlus` |
| Show or hide the info pane | `LuPanelRight` |
| Show or hide the sidebar | `LuPanelLeft` |
| Go to | `LuArrowRight` |
| Move part of a thread to a side chat | `LuMessagesSquare` |
| Open or browse a file | `LuFile` |

## Composer
One text field, two shapes:

- **New thread:** a card in the middle, under the question, with recent threads below it.
- **Follow-up:** a one-line pill at the bottom, model and Claude's mode inside at the right. Once the text wraps it becomes a card, and stays one until the draft is empty.
- Sending never waits for the agent. While it starts, the message appears in the thread with "Starting the agent. Your message goes next.", Send becomes Stop, and it goes the moment the agent is ready. One message waits at a time; a second stays in the composer.
- A message that could not go (stopped, or the agent failed to start) is marked so in the thread and put back in the composer, unless something newer is there.
- The workspace chooser is on the card only; `⌘O` works everywhere.
- Choosers are **pop-up buttons** that look alike: quiet text with `LuChevronDown`, filled while open.
- The model button reads agent · model · thinking level. In a narrow window only the model name stays.
- Send and Stop are one round button, labelled for screen readers, with the key in its tooltip.

## Model picker
- One popover for who answers: agent tabs, search, models, thinking level. Permission modes stay outside it.
- The list has a set height, so the search field never moves while typing.
- While an agent starts, the list it offered last time is shown and can be used, under "Starting …". Thinking levels show only for the model they belong to. With nothing remembered, it says only that the agent is starting.
- Recent (the last three picked) comes first, then one group per provider. No model is listed twice; searching shows one flat list.
- Ollama models go by their id, with Ollama's description beside it.
- The agent can be changed until the first prompt. After that the other one reads "New thread with …", because a thread keeps its agent.
- The thinking label has its own line: agents offer up to six levels, which must fit in one row.
- Text on a highlighted row uses the text colour; grey on the highlight is too faint.
- A failed switch is reported above the composer, never in the thread.
- It is lined up with the model button and opens above or below the composer, wherever there is room: only the list shrinks. With too little room either way it covers the composer. The workspace list does the same.
- Esc clears the search first, then closes.
- A popover over the header needs `-webkit-app-region: no-drag`, or macOS takes its clicks.

## Permission card
- Docked above the composer, outside the scrolling thread, with a strong border.
- The title is a short question: "Run this command?", "Write this file?".
- What it is about goes under it, verbatim, in a monospaced box that scrolls. Never shortened.
- Over 8 lines, say how many there are: macOS hides scrollbars.
- Rejecting comes first and normally has focus, so a stray Enter never approves.
- `⌘↵` allows once, only from inside the card, only when exactly one choice means "once", never on a held key.
- A card never takes focus from someone writing or from an open popover.
- It says "Scroll to read all" whenever the plan or command is cut off.

## Panes and title bar
- The sidebar button sits beside the window's own buttons, open or closed. The info button is at the right end of the header, at the info pane's edge when that is open. The window's buttons, both pane buttons and the title share one centre line.
- A workspace heading shows New thread (and, except on home, Remove) on hover or keyboard focus. New thread is always last.
- The info pane is empty until extensions fill it. Don't repeat there what the composer already says.
- Panes are resized by their edge: drag, arrow keys, Home and End; double-click to reset. They give way before the conversation drops under 360.

## Menus, dialogs and undo
- Every command is in the menu bar or ⌘K. Menu titles use title case; everything in the window is sentence case.
- The menu never offers approval. Stop is `⌘.` there, never Escape.
- Dialogs are native `<dialog>`s: focus cannot leave them. Cancel has focus; the destructive button has `minus` text and a `strong` border.
- A dialog sits in the middle of the window, over everything else dimmed (`dim`), as a macOS alert does.
- Deleting a thread can be undone until the next delete.
- Quitting leaves agents running. "Restart background agents" stops them, and asks first only while a turn runs.
- Right-click offers what the main interface already does: text editing, Copy Link, open or delete a thread.

## Accessibility
- A hidden live region says when a turn ends, fails or needs approval. It never repeats replies.
- A list driven from a text field points at its row with `aria-activedescendant`.
- Increase Contrast darkens lines and secondary text (`prefers-contrast: more`).
- The focus ring is grey on purpose, not the system accent.

## Motion
- Nothing animates: no transitions, keyframes, enter/exit effects, stagger, icon cross-fades, or press scaling. A running state is a static icon (`LuLoaderCircle`).
- State changes use the token backgrounds: hover `hover`, pressed `select`, disabled `off`, focus the grey ring. Row actions still appear on hover or keyboard focus.
- If a future exception is added here, transition only the exact properties that change (never `transition: all`), prefer CSS transitions over keyframes, and use `will-change` only for `transform`, `opacity` or `filter`, sparingly.

## Apple HIG
Check new UI against the macOS guidance: text at least 10pt, controls at least 20×20pt (28×28pt by default), readable contrast in light and dark, everything reachable from the keyboard, and no two menu entries that do the same thing.

Rules
- Size 14px, colour `currentColor`. The exceptions are waiting (`attn`) and failed (`minus`).
- Icons sit beside text. An icon on its own needs an `aria-label` on the button or image; a decorative one is `aria-hidden`.
- Keyboard hints stay as text (`⌘O`, `esc`, `↵`): they are key names, not icons.
- Add a row to the table before using a new icon.
