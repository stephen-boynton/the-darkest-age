# ADR 0011: Class traits are a closed kind catalogue, not statuses

Status: Accepted

## Context

Classes differed only in stats. We wanted each class to have a passive that sets it apart: the Warden opens every battle with 10 block, and the Pyrotechnik ignores the first damage it takes. Rules already have a status behaviour table (`STATUS_BEHAVIOURS`) with turn hooks and damage/block modifiers, so an endless status was the obvious way to model a passive.

## Decision

1. **A closed catalogue of trait kinds.** `TRAIT_KINDS` in `src/rules/traits.ts` is an `as const` list (`startingBlock`, `firstDamageImmunity`). A class authors at most one `trait`, `{ kind, ...that kind's parameters }`, plus a player-facing `traitName`. Content validation rejects unknown kinds, missing or extra parameters, and a trait without a name (or a name without a trait).
2. **Traits are not statuses.** The trait sits on the combatant as `trait`, with a per-battle `traitSpent` flag for one-shot kinds. It has its own small behaviour table: `onBattleStart`, and whether it negates damage. No card applies, removes or re-arms a trait, and it never counts down.
3. **Traits travel by flattening.** `combatantSpecFor` copies `trait` onto `CombatantSpec`, so Rules never read class content (ADR 0008). `traitName` is presentation and stays in content.
4. **The rules text is generated.** `describeTrait(trait)` in `src/content/classes.ts` writes the text from the kind and its parameters ("Starts each battle with 10 block."). The editor, the lobby and the battle panel all show it, so the text can't drift from what the trait does. Only the name is authored.
5. **Traits are public.** They show in the class picker and on battle panels, and every activation emits `TraitTriggered`. Opening block is surfaced in the session's opening events.

## Considered Options

- **An endless status** (`fireproof`, removed when it fires): this reuses the status UI and hooks, but it needs special cases in countdown and display, and nothing would stop a card from applying or stripping it. Rejected.
- **Free-form trigger → effect lists reusing card `Effect`s:** the most flexible option, but it is a scripting engine that two passives don't justify, and it makes validation and AI reasoning harder. Rejected.
- **Bespoke named passives, one per class, fully in code:** no parameters to tune from content or the balance CLI. Rejected.

## Consequences

A new passive needs a new kind in code (behaviour, validation, `describeTrait`, and an editor label) before content can use it. Because `traitSpent` is part of the Turn planner's position key, positions that differ only in whether a trait is spent are never merged. The planner has no scoring weight for an unspent trait; it values a trait only through what `resolve` does.
