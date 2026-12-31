---
name: make-interfaces-feel-better
description: Design-engineering checklist for Plan Flow's Cursor-style macOS Electron UI. Use when building or reviewing React/CSS UI, composer, thread, sidebar, pane, popover or typography details, hover/focus states, spacing, radii, or any visual polish. Reads DESIGN.md as the source of truth and enforces its token-only, no-shadow, no-animation rules. Triggers on UI polish, design details, "make it feel better", spacing, radii, typography, hover/focus states and visual review.
---

# Details that make interfaces feel better

Plan Flow's interface is Cursor-style: quiet greys, system font, round corners, 1px lines,
no shadows and no animation. The full rules live in [DESIGN.md](../../../DESIGN.md); this
skill is the working lens for applying them to UI changes.

## Base: DESIGN.md is the source of truth

1. **Read `DESIGN.md` first.** It owns tokens, radii, type sizes, heights, pane widths,
   component rules, accessibility, motion and the Apple HIG checks.
2. **Read `AGENTS.md` for the gates** before changing UI, tests or screenshots.
3. **`DESIGN.md` wins.** If this skill, a reference file or an outside design system
   disagrees with `DESIGN.md`, follow `DESIGN.md`.
4. **Change `DESIGN.md` first.** If a new rule or exception is needed, add it to
   `DESIGN.md` before encoding it in a component or reference. References point at
   `DESIGN.md`; they do not own base values.

## Quick Reference

| Category | When to read | Base in DESIGN.md |
| --- | --- | --- |
| [Typography](references/typography.md) | Text wrapping, sentence case, tabular numbers, RTL, replies | Tokens · Shape and type · Replies · Composer |
| [Surfaces](references/surfaces.md) | Radii, optical alignment, borders, icons, hit areas, quiet actions | Tokens · Shape and type · Icons · Panes · Apple HIG |
| [Animation](references/animations.md) | Any hover, press, enter/exit, state change or icon swap | Motion · Apple HIG |
| [Performance](references/performance.md) | Transitions, `will-change`, streaming updates, listeners | Motion · Conversation · Replies |

## Core principles

1. **Tokens only.** Colours come from variables in `styles.css`, with light, dark and
   `prefers-contrast: more` values. No raw colours, shadows or gradients in components.
2. **Concentric radii.** Use the corner scale in `DESIGN.md`; when surfaces nest,
   `outerRadius = innerRadius + padding`.
3. **Optical over geometric.** If an icon or asymmetric control looks off-center, adjust
   spacing optically. Use Lucide (`react-icons/lu`) only and add a new icon to the
   `DESIGN.md` table before using it.
4. **Borders, not shadows.** `--line` is faint; `--strong` marks popovers and waiting
   cards; `--dim` sits behind dialogs. Elevation is not expressed with shadows.
5. **No animation.** Running states use static icons. No transitions, keyframes,
   stagger, icon cross-fades, press scaling or motion libraries.
6. **Quiet by default.** Row actions appear on hover or keyboard focus; hover uses
   `--hover`, pressed uses `--select`, disabled uses `--off`.
7. **Typography follows `DESIGN.md`.** Keep the type scale, sentence case, no text under
   11, balanced short headings, pretty body copy, tabular numbers for changing counts.
8. **Respect hit areas.** Follow the Apple HIG sizes in `DESIGN.md`; extend small visual
   controls with a pseudo-element like `.resizer::after` without overlapping targets.
9. **Use the existing interaction patterns.** Popovers use `usePlacement`, native
   `<dialog>` for confirmations, `-webkit-app-region: no-drag` over the header, and
   keyboard paths through the command palette.
10. **Ship evidence.** New UI has a screenshot test and an inspected image; new behaviour
    has a fake-agent scenario and a real-agent eval when it depends on the agent.

## Common mistakes

| Mistake | Plan Flow fix |
| --- | --- |
| Same radius on nested parent and child | Calculate `outerRadius = innerRadius + padding` within the `DESIGN.md` scale |
| Adding a shadow for depth | Use `--card`, `--line`/`--strong` borders, `--dim` behind dialogs |
| Animating a hover, toggle or icon | Leave it instant; running state is a static `LuLoaderCircle` |
| `transition: all` or `will-change: all` | No transitions by default; if an exception is added to `DESIGN.md`, name exact properties |
| Inflating controls to a generic 40px visual size | Follow Apple HIG in `DESIGN.md` and extend the hit area with a pseudo-element |
| Adding a new colour or icon family | Use tokens in `styles.css`; use `react-icons/lu` and add its table row |
| Hiding a new rule in a component note | Write it into `DESIGN.md` first, then reference it |

## Review checklist

- [ ] `DESIGN.md` was read and, if needed, updated first
- [ ] Tokens only; light, dark and increased contrast work
- [ ] No shadows, gradients, transitions, keyframes or press scaling
- [ ] Nested radii follow the concentric rule
- [ ] Type scale, sentence case and wrapping/tabular-number rules are respected
- [ ] Icons are Lucide, from the `DESIGN.md` table, with correct labels
- [ ] Hit areas meet Apple HIG and do not overlap
- [ ] Hover/focus/disabled states use tokens; focus ring stays grey
- [ ] Popovers use `usePlacement` and dialogs use native `<dialog>`
- [ ] Screenshot test updated and the image inspected
- [ ] `pnpm verify` passes where the environment allows; tests/evals cover new behaviour
