# Typography

Base rules live in `DESIGN.md` §Shape and type, §Replies and §Composer. This reference
explains how to apply them; if anything here conflicts with `DESIGN.md`, `DESIGN.md` wins.

## Text wrapping

- Use `text-wrap: balance` on short headings and titles: the new-thread question,
  `header h1`, confirmation titles and short section headings that fit within the
  browser's short-block limit.
- Use `text-wrap: pretty` on body copy where orphans look wrong: Markdown paragraphs,
  failure copy and context excerpts. Do not apply either to `pre`, `code`, tool command
  rows or anything preformatted.
- Keep the existing `overflow-wrap: anywhere` on cards, replies, detail boxes and error
  text; wrapping rules add typographic polish without changing overflow protection.
- Match the `DESIGN.md` block spacing and heading text styles for Markdown; style every
  element `Markdown.tsx` can produce.

## Type scale and labels

- Use only the sizes and weights in `DESIGN.md` §Shape and type and §Replies. Nothing
  under 11px.
- Window labels are sentence case, never all capitals. Menu bar titles use title case.
- Keyboard hints stay text (`⌘O`, `esc`, `↵`), not icons or emoji.
- Preserve the system font stack in `styles.css`; do not introduce a webfont or per-element
  font smoothing. If `DESIGN.md` later adopts root font smoothing, apply it once at the root
  and update screenshot baselines deliberately.

## Tabular numbers

- Use `font-variant-numeric: tabular-nums` for numbers that change while the user watches:
  sidebar ages (`.trail`), tool line counts (`.counts`), permission line counts and similar
  counters.
- Do not apply it to static prose, version strings, code blocks or preformatted output.
- Check the result in both themes; some system fonts widen the digit `1` with tabular
  figures.

## Direction and mixed text

- Each Markdown block takes `dir="auto"`; code stays LTR. Use logical `start` and `end`
  properties rather than `left`/`right` so Arabic and Hebrew read correctly.
- Keep code, commands and paths verbatim; don't reflow or truncate what the user is
  approving.
