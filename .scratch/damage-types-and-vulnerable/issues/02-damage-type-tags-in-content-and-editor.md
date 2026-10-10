Status: ready-for-agent
Blocked by: None (can start immediately)

# 02: Damage-type tags in content and the card editor

**What to build:** Designers can classify cards by **Damage type**, and every shipped damage card carries one. Battle behaviour doesn't change in this ticket.

- `ranged` joins the closed **Card tag** list, and a closed `DAMAGE_TYPES` subset (`fire`, `melee`, `ranged`) is exported alongside it. `damage` stays derived (ADR 0010, ADR 0016).
- Content validation rejects a card that deals damage but carries no damage type.
- In the CMS card editor:
  - `tags` becomes a canonical field that round-trips through the editor draft. Today the editor rejects it as unknown.
  - The card form gets a tag checkbox group, with damage types under a "Damage type" heading.
  - The derived `damage` tag shows read-only when the card's effects deal damage.
  - A missing damage type shows as a field error.
- Tag the shipped content:
  - `melee`: Attack, Wild Swing, Reckless Blow, Slash, Impale, Orc Smash, Master Strike, Mortal Blow, Opportunity Attack, Bite, Royal Bite, Ensnare.
  - `fire`: Fireball, Blister, and Aflame (flavour only, since Aflame deals poison).
  - `ranged`: Sharpshot.

The CMS tag editing and the content tagging land together, so tagged cards never get locked out of the editor.

Spec: `../spec.md`.

- [ ] `ranged` is an accepted card tag.
- [ ] A damage card without a damage type fails content validation with a clear message.
- [ ] The shipped content validates, with every card above tagged as listed.
- [ ] The card draft round-trips `tags`, and a tagged shipped card loads and saves in the editor.
- [ ] The card form shows the tag checkboxes with a "Damage type" group and the read-only derived `damage` tag.
- [ ] The missing-damage-type field error appears in the card form.
