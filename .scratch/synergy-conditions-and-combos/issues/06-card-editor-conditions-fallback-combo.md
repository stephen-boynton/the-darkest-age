# 06: Card editor authors conditions, fallback and combo effects

**What to build:** Designers can author gated Synergy cards in the card editor and save them to the canonical catalog. In Synergy mode, the primary effect saves as `fallback`. The combo effect saves as `synergy.effect`, is required when Synergy is enabled, and its `attack_all` option saves as `damageAll`. The conditions `self_hp_below` and `did_not_defend_last_turn` save as the two canonical kinds. Other condition types still fail with a "not supported yet" error on that field. Enabling both Action and Synergy is a field error. The editor's canonical validation matches the content-catalog validation. The ADR 0001 amendment records that conditions and combo effects are now in the canonical contract.

**Blocked by:** 03 (`didNotDefendLastTurn` condition), 04 (Staging target and fallback on expiry), 05 (Both combo effects fire)

**Status:** ready-for-agent

- [ ] `self_hp_below` (with the threshold as a fraction of max HP) and `did_not_defend_last_turn` convert to `selfHpBelow` and `didNotDefendLastTurn`
- [ ] Every other condition type produces a "not supported yet" error mapped to that condition's field; the blanket "Conditions are not supported" error is gone
- [ ] The Synergy primary effect converts to `fallback`; the combo effect converts to `synergy.effect`, and a missing combo effect with Synergy enabled is a field error
- [ ] `attack_all` converts to `damageAll`
- [ ] Enabling both Action and Synergy produces a field error
- [ ] Draft → canonical → draft is lossless for conditions, fallback and combo effect
- [ ] A card saved from the editor loads in the game's content catalog (in a test that shares the catalog validation)
- [ ] ADR 0001 has a dated amendment, in the style of the existing one: decision 5's rejection now applies only to condition types that remain unsupported
