Status: ready-for-agent
Blocked by: 02, 04

# 07: Vulnerable effect editor in the CMS

**What to build:** Designers can author `vulnerable` effects in the CMS card editor. The effect option has:
- a tag dropdown listing damage types first, then "All damage" (the `damage` tag);
- an amount;
- a duration.

It's available wherever poison is: actions, Roll branches and combo effects. It round-trips through the card draft, and the card's hover stats and rules text describe it.

Spec: `../spec.md`.

- [ ] The card draft round-trips a `vulnerable` effect in an action, a Roll branch and a combo effect.
- [ ] The tag dropdown lists damage types first, then "All damage".
- [ ] Invalid amounts or durations surface as field errors, matching content validation.
- [ ] Card-stats and card-form tests cover the new effect.
