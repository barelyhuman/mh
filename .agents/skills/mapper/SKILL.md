---
name: mapper
description: "Map a proposed or existing code change with parallel subagents: observable behavior, credible breakage areas, and behavioral test coverage. Use only when explicitly invoked to understand a diff, PR, symbol, file set, or described change."
disable-model-invocation: true
---

# Mapper

Build one evidence-based map of a change from three independent, readonly
investigations. Do not edit code.

## Hard Rules
- Spawn sub agents for each mapping area, be smart about the agents for this, use cheaper agents like composer or haiku to get information and then pass that information to sonnet or grok models to understand what's going on. Each mapper agent can do this 
- The report is to be super detailed so as to not miss any detail that the code is having, this could have un-intended behaviours and other items that were added accidentally by the author. 
- If in a PR, go through the PR's comments and changes to understand if the tests has modifications that aren't correct. For each test make sure you understand if the utilities or similar behaviour is being managed somewhere else before making suggestions. 

## Establish the target

Use the target supplied by the user. It may be a PR, diff, commit range, symbol,
file set, or described change. If no target is stated, use the active PR or
current branch diff when one exists; otherwise ask for the target.

Give every subagent the same target, repository root, and relevant diff or
commit range. Tell each one to cite real `file:line` evidence, distinguish
observed facts from inference, and return `Not found` rather than inventing
evidence.

## Map in parallel

Launch these three readonly subagents together in one message:

1. **Behavior mapper**
   - Trace entry points, inputs, outputs, side effects, errors, and externally
     observable contracts affected by the target.
   - Follow important calls across module and service boundaries.
   - Separate current behavior from behavior introduced or changed by the
     target.
   - Return a compact behavior map with evidence and confidence.

2. **Breakage mapper**
   - Find direct and indirect consumers, shared state, schemas, wire formats,
     lifecycle or ordering assumptions, feature flags, and external
     integrations that the target can affect.
   - Identify the concrete condition required for each failure and estimate
     likelihood and impact.
   - Record risks checked and cleared separately from credible risks.
   - Return breakage areas with evidence, confidence, and the cheapest way to
     verify each material risk.

3. **Coverage mapper**
   - Locate tests that exercise the mapped observable behaviors, including
     integration, end-to-end, contract, and compile-time checks.
   - Match tests to behaviors by what they prove, not by filename or incidental
     implementation details.
   - For every missing behavior, state the failure the absent test would catch
     and the most appropriate test level.
   - Return covered behaviors, weak or indirect coverage, and supported test
     gaps with evidence.

Wait for all three results. If one subagent fails, retry it once. If it still
fails, mark that section incomplete; do not silently replace evidence with the
parent's assumptions.

## Reconcile

Merge the results instead of concatenating them:

- Resolve disagreements by checking the cited code.
- Link each breakage area and test gap to a mapped behavior.
- Remove speculative risks that lack a reachable failure path.
- Do not call a test gap actionable unless the behavior matters and existing
  tests do not already prove it.
- Preserve uncertainty explicitly.

## Output contract

Return exactly these sections:

```markdown
## Target
[Scope, baseline, and change being mapped]

## Behavior map
- [Behavior] — [current/changed/new] — [evidence] — Confidence: [high/medium/low]

## Breakage map
- [Failure and trigger] — Likelihood: [high/medium/low] — Impact: [high/medium/low] — [evidence] — Verify: [check]

## Coverage map
- [Behavior] — Coverage: [strong/weak/none] — [test evidence or "Not found"]

## Test gaps
- [Observable behavior to cover, failure caught, and suggested test level]

## Cleared
- [Risk or apparent gap checked and why it is covered or safe]

## Unknowns
- [Unresolved question, missing evidence, or incomplete subagent result]
```

Use `None supported by the evidence` when a section has no findings. Keep the
report concise enough to serve as input to another skill.
