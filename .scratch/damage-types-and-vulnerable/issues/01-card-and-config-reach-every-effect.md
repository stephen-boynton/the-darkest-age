Status: ready-for-agent
Blocked by: None (can start immediately)

# 01: Pass the card and rules config to every effect

**What to build:** A prefactor with no behaviour change. When effects resolve, they know which card they came from and have the battle's `RulesConfig`. That holds on every path: a card's action, its Roll branches, its **Combo version** (both the held card and the pairing card), an unpaired action that resolves on expiry, and each target of `damageAll`. This lets later tickets gate Strength on `melee` and apply Vulnerable from the attacking card's tags, without adding new plumbing.

Status behaviour lookup also goes through a single resolver instead of indexing the behaviour table by the raw status key. Turn hooks, countdown, and the outgoing-damage and block-gain modifiers all use it. A later ticket can then map many keys (`vulnerable:<tag>`) onto one behaviour. For now the resolver returns the same entries as the raw lookup did.

Spec: `../spec.md`.

- [ ] Every path that resolves card effects (action, Roll branch, Combo version, expired unpaired action) has access to the source card and `RulesConfig`.
- [ ] Every status-table lookup goes through one resolver function.
- [ ] No behaviour change: the full test suite passes unchanged, and replays stay deterministic.
