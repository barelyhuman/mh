---
name: refiner
description: "Deepens a mapper report with per-behavior code evidence: guards, workarounds, accidental behavior, and contract-bearing details versus fluff. Use only when explicitly invoked before writing tests, minimizing implementation, or validating that nothing observable was missed."
disable-model-invocation: true
---

# Refiner

Turn a mapper report into a contract-grade detail sheet. Readonly: do not edit
code unless the user separately asks to implement.

Downstream uses include behavioral tests, E2E scenarios, smallest-safe
implementation, and cross-checking the simplifier **Preserve** list.

## Get the map

Use a mapper report already present in the conversation only when it covers the
same target and contains all sections from the mapper output contract. Otherwise
read and follow the [`mapper` skill](../mapper/SKILL.md) for the target first.

Carry forward **Target**, **Behavior map**, **Breakage map**, **Coverage map**,
**Test gaps**, **Cleared**, and **Unknowns**. The refiner does not replace the
mapper; it adds granularity the mapper deliberately keeps compact.

## What to refine

For each item in **Behavior map**, run a **behavior deep dive**:

1. **Anchor** — Restate the observable behavior in one sentence (user, caller, or
   system-visible outcome).
2. **Trace** — Follow the real execution path from entry to outcome: branches,
   early returns, defaults, empty inputs, errors, retries, caching, ordering,
   async boundaries, and platform or feature-flag forks.
3. **Mine** — Record nitty-gritty facts the code enforces today, including:
   - guards and preconditions that silently no-op or short-circuit;
   - compatibility shims, legacy paths, and “do not change” comments;
   - implicit limits (length, count, timeout, debounce, throttle);
   - data shape assumptions (null, undefined, missing keys, coercion);
   - side effects (IO, storage, events, telemetry) and when they fire;
   - behavior that looks accidental but is relied on (tests, callers, tickets);
   - behavior added to **avoid** shipping a feature (stub, flag off, unreachable UI).
4. **Cross-check** — Read tests and PR discussion for the same behavior. Note
   where tests assert observables vs where they only touch implementation.
5. **Link** — Tie each detail to related **Breakage map** rows and **Test gaps**.

Prioritize deep dives: **changed/new** behaviors first, then behaviors tied to
high-impact breakage or **none/weak** coverage, then the rest.

## Model and subagent use

Be economical but do not skip depth on prioritized behaviors.

- Use cheaper readonly subagents to trace paths and collect `file:line` facts.
- Use a stronger model to classify details and merge into the output contract.
- One subagent may handle several low-risk behaviors; spawn a dedicated pass for
  each high-risk or poorly understood behavior.
- If a subagent fails, retry once; mark that behavior incomplete in **Unknowns**.

Every retained detail needs evidence. Return `Not found` rather than inventing
behavior.

## Necessary detail vs fluff

Classify **every** mined fact. When unsure, keep it as **Unknown** with evidence,
not as fluff.

| Class | Meaning | Keep in output? |
|-------|---------|-----------------|
| **contract** | Changing it would change an observable outcome callers or users can see | Yes — **Contract surface** |
| **guard** | Prevents bad states or limits scope; observable as absence or error | Yes |
| **workaround** | Exists to paper over another bug or missing feature; may still be observable | Yes — note **avoid expanding** |
| **accidental** | Unintended but possibly relied upon; needs explicit decision | Yes — flag for author |
| **choice** | Implementation detail with no distinct observable today | Yes in behavior section only; omit from **Contract surface** unless simplifier needs it |
| **fluff** | Style, naming, refactor noise, or duplicate of mapper text with no new fact | No — list in **Fluff dropped** |

**Keep** when any of these hold:

- a test or caller would break if the detail changed;
- the detail explains *why* a feature is absent or partial today;
- the detail is the cheapest assertion for a **Test gap**;
- **Breakage map** references this path under a concrete trigger.

**Drop as fluff** when all of these hold:

- no reachable path changes observable outcome;
- mapper already stated the same fact with no finer trigger or edge;
- it is internal structure with identical user-visible behavior under all inputs
  the code accepts today.

Do not drop edge cases because they are rare if the code explicitly handles them.

## Reconcile

- Merge duplicate details across behaviors; keep one canonical row with evidence.
- If two behaviors disagree, cite both and leave **Unknowns** until code is checked.
- Ensure every **Test gap** behavior has at least one **contract** or **guard**
  detail, or an **Unknown** explaining why not.
- Do not promote **choice** to **contract** without an observable failure scenario.

## Output contract

Return exactly these sections:

```markdown
## Target
[Same scope as mapper, or restated if refined]

## Refinement summary
[What was deep-dived, what was skipped and why, confidence overall]

## Behavior refinements

### [Behavior label from mapper]
- [Detail] — Class: [contract|guard|workaround|accidental|choice] — When: [trigger/input/state] — Observable: [outcome] — [evidence] — Confidence: [high/medium/low]

## Contract surface
- [Must-not-miss rule for tests or minimal implementation] — Tied to: [behavior] — [evidence]

## Avoid or do not add
- [Feature or expansion that would violate today's guards/workarounds] — Why today: [evidence]

## Test seeds
- [Behavior] — Scenario: [given/when] — Assert: [observable outcome] — Level: [unit/integration/e2e] — Maps to gap: [yes/no]

## Fluff dropped
- [Detail considered] — [one-line reason]

## Mapper follow-ups
- [Suggested mapper correction or new unknown from deep dive]

## Unknowns
- [Behavior or detail that could not be confirmed]
```

Use `None` for empty sections. Use one **Behavior refinements** subsection per
mapper behavior; write `No additional detail beyond mapper` only when a prioritized
deep dive genuinely found nothing beyond the mapper line.

## Handoff

- **Tests / test-gaps-comment**: feed **Contract surface** and **Test seeds**;
  prefer observables over private fields.
- **Simplifier**: **Contract surface** and **guard/workaround/accidental** rows
  are non-negotiable; **choice** rows may be simplification targets.
- **Implementation minimization**: implement only what **Contract surface**
  requires; treat **Avoid or do not add** as out of scope unless the user expands
  the target.

Recommend and document; do not edit code unless the user separately asks.