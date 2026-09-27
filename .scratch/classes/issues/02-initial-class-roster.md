# 02: Initial class roster

Type: grilling
Status: resolved
Blocked by: 01

## Question

Which classes exist at launch, and with what values?

- How the current decks (Warden, Pyrotechnik, Spider Queen, Baby Spider, …) and mode-spec combatants (pve Player/Enemy, coop Warden/Pyre/Wight, pvp North/South) map to classes.
- The starting stat values for each class: HP, energy, energy name, hand draw and initiative. Today's values are 40/3, 35/3 and 90/4, with hand draw 4.
- Which class the added enemy starts as.

## Answer

Resolved by grilling on 2026-09-27.

**Classes at launch (four).** No class ships with images (all use the placeholder) or a custom energy name (all show "Energy"). Descriptions reuse the deck descriptions.

| Id | Name | `classType` | `maxHp` | `energy` | `handDraw` | `initiativeBonus` | `defaultDeck` | `description` |
|---|---|---|---|---|---|---|---|---|
| `warden` | Warden | player | 40 | 3 | 4 | 0 | `warden` | A protector against the dark. |
| `pyrotechnik` | Pyrotechnik | player | 40 | 3 | 4 | 0 | `pyrotechnik` | Firestarter! |
| `spider_queen` | Spider Queen | enemy | 40 | 3 | 4 | 0 | `spider_queen` | Queen of spiders.... |
| `baby_spider` | Baby Spider | enemy | 20 | 3 | 4 | 0 | `baby_spider` | Follows the Queen around. |

**No Wight.** The Wight (90/4) is dropped rather than made a class.

**Mode-spec seats.**
- pve: `player` → `warden`, `enemy` → `spider_queen`.
- coop: `warden` → `warden`, `pyre` → `pyrotechnik`, and the enemy seat → `spider_queen`. The seat id `wight` is renamed (for example to `queen`). This is a deliberate change: the Pyre used to fall back to the Warden deck and now plays Pyrotechnik. The coop enemy is only 40/3 against two 40-HP heroes; the Host raises the difficulty by adding Baby Spiders. Balance is left to editor tuning.
- pvp: `north` → `warden`, `south` → `warden` (a mirror match). The mode keeps a valid mapping even though it's hidden from the lobby (see the map's Out of scope).

**Added enemy default:** `baby_spider` (20/3), replacing `ADDED_ENEMY_STATS` (40/3) and the Spider Queen deck fallback.

**One value per class.** Per-mode stat tuning is dropped: the coop heroes' 35 HP becomes the class's 40.

Whether a seat's display name ("Player", "Pyre") comes from the seat or the class belongs to Rules and session wiring and Battle panel class presentation.
