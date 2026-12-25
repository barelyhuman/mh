---
name: simplifier
description: "Find the smallest safe shape for a code change by consolidating repeated decisions, deleting unnecessary machinery, and minimizing the diff without changing required behavior. Use only when explicitly invoked for simplification or refactoring."
disable-model-invocation: true
---

# Simplifier

Recommend the least code that safely preserves the required behavior.

## Model choices

Pick the smartest model you have to do the thinking for the simplification and planning of the simplification, then pass the execution to an executor model like composer 2.5 or haiku/sonnet based on the complexity of the implementation. 

## Get the map

Use a mapper report already present in the conversation only when it covers the
same target and contains all sections from the mapper output contract.
Otherwise read and follow the [`mapper` skill](../mapper/SKILL.md) for the
target first.

Treat the map as the safety boundary:

- Preserve every required item in **Behavior map**.
- Address credible items in **Breakage map**.
- Do not claim safety from missing coverage; carry relevant **Test gaps** into
  verification.
- Keep **Unknowns** visible instead of designing around guesses.

## Apply the Laziness Protocol

1. **Consolidate decisions.** Find choices repeated across callers, branches,
   flags, adapters, configuration, or tests. Put each genuine decision behind
   one source of truth and pass only the result needed by consumers.
2. **Minimize the diff.** Prefer deleting or reusing code over adding
   abstractions, layers, wrappers, options, or signal threading. Choose the
   smallest change that solves the mapped problem.

For each candidate simplification, ask:

- What behavior requires this code?
- Can existing code express it without a new concept?
- Can a branch, layer, parameter, type, or dependency be removed?
- Does consolidation reduce decisions, or merely hide them behind another
  abstraction?
- Would the smaller shape expand a mapped breakage area?
- What is the cheapest behavioral test or check that proves it safe?

Reject simplifications that alter required behavior, move complexity without
reducing it, introduce a speculative abstraction, or depend on an unresolved
unknown.

## Output

```markdown
## Smallest safe shape
[A short description of the recommended design]

## Delete or collapse
- [Concrete code or concept] — [why it is unnecessary] — [evidence]

## Consolidate
- [Repeated decision] — Source of truth: [location] — Consumers receive: [simple result]

## Minimal change sequence
1. [Small, ordered edit]

## Preserve
- [Mapped behavior or boundary that must not change]

## Verify
- [Existing check to run or mapped test gap to close]

## Rejected complexity
- [Alternative not chosen and why]

## Unknowns
- [Anything preventing a safe simplification]
```

Use `None` for empty sections. Cite the mapper evidence and relevant code
locations. Recommend; do not edit unless the user separately asks to implement.
