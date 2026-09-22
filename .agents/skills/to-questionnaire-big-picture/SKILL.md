---
name: to-questionnaire-big-picture
description: Turn a strategic or architectural decision into a questionnaire for a domain expert or stakeholder to validate.
---

Turn a **strategic or architectural open question** into a **big-picture questionnaire**: a Markdown document that surfaces hidden constraints, forces, and priorities the user can't see alone. The recipient holds context about the domain, the business, or the system; the questionnaire pulls out the structural assumptions that would otherwise wreck a later spec.

**Grill the frame, not the facts.** Interview the user only about the _frame_, which they can always answer: what area they're trying to navigate, and what would go wrong if they guess wrong. The questions in the document target the **structural gap** between what the recipient knows about reality and what the user is assuming.


1. **What strategic or architectural area are you navigating?** Ask, in one exchange, what high-level decision or problem space the user is trying to resolve. This fixes the questionnaire's scope and altitude. Done when you can name the decision in a sentence and explain why a spec would be premature now.

2. **Who holds the context you lack?** Ask, in one exchange, the recipient's role, authority, and relationship to the system or business. This fixes how hard the questionnaire can push and how much shared language it can assume. Done when you know who the recipient is and what structural knowledge they hold that the user doesn't.

3. **What would go wrong if you guessed wrong?** Ask, in one exchange, the specific risks, hidden constraints, or misaligned assumptions that would cause a later implementation to fail or be rejected. Done when you have a concrete list of forces the user needs surfaced before they can write a coherent spec.

4. **Write the questionnaire.** Draft questions aimed at the structural gap from steps 1–3, following the Document structure below. Write it to `to-questionnaire-big-picture-<slug>.md` in the current directory (slug from the topic) and report the path. Done when the file exists and every risk the user named in step 3 is covered by a question.

## Document structure

Frame the document as a **strategy questionnaire**: the user lacks structural context, the recipient holds it. Order questions most-dangerous-first—what would invalidate the most work if misunderstood—since async means you may only get one pass, and group them under `##` headings by force once there are more than a handful. Write it using the template below.

<questionnaire-template>

# <Questionnaire title>

**Purpose:** why this questionnaire exists and what strategic decision it unblocks.

**From:** <the user>, **To:** <the recipient>, **How your answers will be used:** <where they go — e.g., to inform a spec, to validate an architecture direction, to sequence a roadmap>

## Context

Two to three paragraphs orienting a recipient who wasn't in the user's head. Cover: the problem space, what the user is trying to decide, and why the user's current view might be incomplete. Enough to answer well; if it needs more than three paragraphs, the scope is too broad.

## How to answer

Deadline and rough effort. Disagreement is useful: flag anywhere the user's framing feels wrong rather than answering within it. "This question assumes X, but actually Y" is a valid and valuable answer.

## <Force heading>

One `##` section per force or constraint area. Under each, its questions, most-dangerous-first. Every question targets one structural assumption, never a Implementation detail, with an answer stub directly beneath, and a one-line _why this matters_ explaining what it protects against.

<question-example>
### What is the maximum acceptable downtime for this system during migration?

_Why this matters: if zero-downtime is required, the architecture must support blue-green cutover; if hours are acceptable, the whole approach changes._

>
</question-example>

## Tradeoffs and priorities

If the recipient's answers will force a choice between competing goods, surface those tensions explicitly. The user should not have to infer the tradeoff from scattered answers.

## Anything else?

A closing catch-all: any structural assumption we're making that we should validate, or any force we haven't accounted for?

</questionnaire-template>
