# Surfaces

Base rules live in `DESIGN.md` §Tokens, §Shape and type, §Icons, §Panes and §Apple HIG.
This reference explains application details; `DESIGN.md` wins on any conflict.

## Concentric border radius

Use the corner scale in `DESIGN.md`: 6 for rows and buttons, 12 for cards, messages and
popovers, round for the one-line composer and Send. When surfaces nest:

`outerRadius = innerRadius + padding`

- Example: a 12px card with 6px padding can hold a 6px inner row.
- If padding is large enough that the surfaces read as separate layers, choose each radius
  from the scale independently rather than forcing the math.
- Do not introduce arbitrary radii or a new radius token without updating `DESIGN.md`.

## Optical alignment

- Use Lucide icons only (`react-icons/lu`). Add the icon to the `DESIGN.md` table before
  using it.
- Size icons at the `DESIGN.md` default, `currentColor`, and keep the existing gap.
- For icon-and-text buttons, equal padding can make the icon side look heavier; adjust the
  icon-side padding by about 2px only when it visibly looks off.
- Asymmetric icons (triangles, arrows, carets) may need a 1–2px optical nudge; prefer
  spacing over editing SVG paths ad hoc.
- Icon-only buttons always carry an `aria-label`; decorative icons are `aria-hidden`.

## Borders, not shadows

Plan Flow overrides the "shadows over borders" habit:

- Never use `box-shadow` for depth, cards, buttons or popovers. Use `--card` on `--bg`
  with 1px `--line`, and `--strong` for popovers and waiting cards.
- Keep borders for layout dividers, table rules, permission detail boxes and form inputs.
- Use `--dim` behind native dialogs; the focus ring stays grey, not the system accent.
- No gradients or decorative images.

## Images and Markdown

A picture in a reply is a link with its description; the page loads nothing from
elsewhere. Do not add image outlines or remote image rendering unless `DESIGN.md` changes
that rule.

## Minimum hit area

- Follow `DESIGN.md` §Apple HIG: controls at least 20×20, 28×28 by default. Preserve the
  26px sidebar row and 28px control/menu rows.
- If the visible control is smaller, extend its hit area with a pseudo-element like
  `.resizer::after` rather than making the visual box huge.
- Keep hit areas collision-free: two interactive targets must never overlap.
- Row actions stay visually quiet (opacity 0) until hover or keyboard focus, but remain
  focusable and reachable.
