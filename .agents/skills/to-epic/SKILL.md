---
name: to-epic
description: "Turn the current conversation into an epic document: a major implementation milestone that will later break down into specs."
disable-model-invocation: true
---

This skill takes the current conversation context and codebase understanding and produces an **epic**: a major milestone of implementation that is too large for a single spec. The epic defines the scope, boundaries, and success criteria for a significant body of work. Do NOT interview the user about details; synthesize what you already know into a high-level milestone document.

The issue tracker conventions and triage labels should already be known. If not, tell the user to run `/setup-matt-pocock-skills`.

## When to use this skill

Use `to-epic` when the user is describing a **large, multi-phase, or cross-cutting body of work** that needs to be broken into multiple specs, not a single feature. If the user says things like "this is a big one" or "there are several parts to this" or "the major milestones are...", reach for this skill before `to-spec`.

Use `to-spec` instead when the user is describing a single, coherent feature that can be fully specified in one document.

## Process

1. **Explore the repo** to understand the current state of the codebase, if you haven't already. Use the project's domain glossary vocabulary, and respect any ADRs in the area you're touching. Keep the exploration lightweight — you need breadth, not depth.

2. **Define the epic boundaries.** With the user, clarify:
   - The **goal** of this milestone: what does "done" look like?
   - The **scope**: what specific capabilities or outcomes are included?
   - The **boundaries**: what is deliberately out of scope for this epic?
   - The **success criteria**: how will we know this epic is complete?
   - **Dependencies or sequencing**: does this epic depend on other work, or unlock later work?

   Check that these boundaries match the user's expectations.

3. **Identify the sub-features.** List the coherent sub-features or phases that will each need their own spec later. This is a sketch, not a commitment — the user will break each down properly with `to-spec` when ready. For each sub-feature, capture:
   - A short name
   - A one-sentence description of what it delivers
   - Rough size or risk (small / medium / large)

4. **Write the epic** using the template below, then publish it to the project issue tracker as `.scratch/<epic-slug>/epic.md`.

5. **Create child issues for sub-features** (optional, if the user wants). Create stub files at `.scratch/<epic-slug>/features/<NN>-<sub-feature-slug>.md` with a brief description and status `needs-spec` (or `needs-triage` if you prefer). These are placeholders for future `to-spec` work.

## Epic template

<epic-template>

# <Epic title>

**Status:** `draft`

**Goal:** One sentence describing what this milestone achieves.

## Problem / Opportunity

The problem or opportunity this epic addresses, from the user's or business perspective. Why does this milestone matter? What changes when it ships?

## Scope

What is in-scope for this epic? A bulleted list of capabilities, outcomes, or areas touched.

## Out of Scope

What is deliberately excluded from this epic? This protects the boundaries and prevents scope creep.

## Success Criteria

How will we know this epic is complete? These should be observable and evaluable, not vague.

- [ ] Criterion 1
- [ ] Criterion 2
- [ ] Criterion 3

## Sub-features / Phases

The coherent pieces of work that will each need their own spec. List in roughly the order they would be implemented.

| # | Name | Description | Size |
|---|------|-------------|------|
| 1 | <name> | <one sentence> | small/medium/large |
| 2 | <name> | <one sentence> | small/medium/large |
| 3 | <name> | <one sentence> | small/medium/large |

## Dependencies

What this epic depends on (upstream work that must be complete first), and what it unlocks (downstream work that becomes possible after).

## Risks and Assumptions

Key risks, unknowns, or assumptions that could threaten this epic. These are candidates for `to-questionnaire` or `to-questionnaire-big-picture` work.

## Further Notes

Any additional context, prior art, or notes that help someone picking this up later.

</epic-template>

## Sub-feature stub template

If creating placeholder files for sub-features, use this minimal template:

<sub-feature-stub-template>

# <Sub-feature name>

**Epic:** <link to epic.md>
**Status:** `needs-spec`
**Size:** small/medium/large

## Description

<one-paragraph description from the epic table>

## Notes

<any additional context from the conversation>

</sub-feature-stub-template>

## Relationship to other skills

| Skill | When to use | Output |
|-------|-------------|--------|
| `to-epic` (this skill) | Large milestone that breaks into multiple specs | `.scratch/<epic-slug>/epic.md` + optional sub-feature stubs |
| `to-spec` | Single coherent feature | `.scratch/<feature-slug>/spec.md` |
| `to-tickets` | Spec exists, needs implementation tasks | `.scratch/<feature-slug>/issues/NN-<slug>.md` |
| `to-questionnaire` | Need facts from someone to resolve a detail | `to-questionnaire-<slug>.md` |
| `to-questionnaire-big-picture` | Need strategic validation before committing to direction | `to-questionnaire-big-picture-<slug>.md` |

Epics may contain sub-features that become specs. Specs live in their own `.scratch/<feature-slug>/` directories. You can link from the epic to its specs, or keep them nested under `.scratch/<epic-slug>/features/`, whichever the project prefers.
