# Animation

**Plan Flow does not animate.** `DESIGN.md` §Motion is the base rule and overrides the
usual motion guidance from other design systems. Read it before touching state changes.

## Repo rules

- No CSS transitions, keyframes, enter/exit animations, stagger, icon cross-fades or
  press scaling.
- Running states use a static `LuLoaderCircle`; status changes are instant words or icons.
- Hover, pressed and focus feedback comes from tokens (`--hover`, `--select`, `--off`,
  grey focus ring), not motion.
- No `motion`/`framer-motion` dependency; do not add one for icon or panel transitions.
- Row actions appear on hover/keyboard focus by opacity/visibility, without animating in.

## If an exception is ever added

A new motion rule must land in `DESIGN.md` first. When it does:

- Prefer interruptible CSS transitions for interactive state changes; reserve keyframes
  for one-shot sequences.
- Transition only the exact properties that change. Never use `transition: all`.
- Keep exits shorter and subtler than enters.
- Do not use scale-on-press values below 0.95; Plan Flow currently uses none.
- Respect `prefers-reduced-motion`.
- If contextual icon swaps are approved, keep both icons mounted and cross-fade only
  with the exact values documented in `DESIGN.md`; do not add a dependency.
