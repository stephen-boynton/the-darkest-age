# 12: Classes drive combatant stats

**What to build:** The tracer bullet for **Class**. Canonical content gains `classes.json`, and every combatant's max HP, energy, hand draw and default deck now come from its class, not its seat.

- **Content:** `classes.json` is keyed by snake_case class id and ships the four-class roster from [Initial class roster](02-initial-class-roster.md):

  | id | name | classType | maxHp | energy | handDraw | initiativeBonus | defaultDeck |
  |---|---|---|---|---|---|---|---|
  | `warden` | Warden | player | 40 | 3 | 4 | 0 | `warden` |
  | `pyrotechnik` | Pyrotechnik | player | 40 | 3 | 4 | 0 | `pyrotechnik` |
  | `spider_queen` | Spider Queen | enemy | 40 | 3 | 4 | 0 | `spider_queen` |
  | `baby_spider` | Baby Spider | enemy | 20 | 3 | 4 | 0 | `baby_spider` |

  None of them has an `energyName` or images. Descriptions are reused from the matching decks.
- **Validation:** one per-class validator lives in the content layer, and `validateContent` uses it (the editor's class store will reuse it later). The field rules come from [Class content schema](01-class-content-schema.md): required non-empty `name`/`description`; `classType` player|enemy|both; `maxHp`/`energy`/`handDraw` integers ≥ 1; `initiativeBonus` any integer; optional non-empty `energyName`; optional filename-safe `.png` `smallImage`/`largeImage`. The validator also rejects:
  - unknown fields;
  - a missing file, or one with no classes ("No classes: add at least one class in the card editor");
  - an unresolved `defaultDeck`;
  - duplicate names (ignoring case and surrounding whitespace);
  - an unresolved mode-spec or added-enemy class reference.

  There is no fallback class.
- **Mode specs:** seats carry `{ id, name, team, controller, classId }`, with no stats and no deck:
  - pve: player→`warden`, enemy→`spider_queen`;
  - coop: warden→`warden`, pyre→`pyrotechnik`, and a new `queen` seat→`spider_queen` (the Wight is dropped);
  - pvp: north and south→`warden`.

  `ADDED_ENEMY_STATS` becomes an added-enemy default class, `baby_spider`. `ADDED_ENEMY_TEAM` stays.
- **Flattening:** a single content-side function turns class + seat + chosen deck into `CombatantSpec { id, name, team, controller, classId, maxHp, energy, handDraw, deck }`. The initiative bonus isn't copied. `BattleCatalog` gains `classes`. `createBattleSession(mode, …)` flattens each seat with its class's default deck.
- **Room runtime:** room seats hold a `classId` and `deckId`. At start and on release, a seat takes its mode-spec class and that class's default deck, which replaces `defaultDeckFor` and its Deck-type fallback (now removed). An added enemy starts as `baby_spider` with its default deck, rather than copying the last seat's deck. At battle start the runtime flattens every seat, added enemies included, with its chosen class and deck. A deck override chosen through `select_deck`/`set_ai_deck` still applies.
- **Rules passthrough:** `Combatant` gains `classId` and `handDraw` from its spec, and `PublicCombatantView` carries `classId`. Rules never reads class content. The turn rhythm stays as it is for now, since per-combatant draw arrives in 13.
- Test fixtures (the content fixture, lobby fixtures and battle-view fixtures) gain classes.
- In CONTEXT.md, drop the "(Being charted…)" pointer from **Class**.

**Demo:** in coop, both heroes start at 40 HP, the Pyre plays the Pyrotechnik deck, the enemy is a 40-HP Spider Queen, and a Host-added enemy is a 20-HP Baby Spider.

**Blocked by:** 11 (Move battle creation onto flat specs)

**Status:** ready-for-agent

- [ ] `classes.json` ships the four-class roster above, and the shipped content validates
- [ ] Content tests cover each class-field rule, unknown-field rejection, a missing or empty classes file, an unresolved `defaultDeck`, duplicate names, and unresolved mode-spec and added-enemy class references
- [ ] Mode-spec seats carry only `{ id, name, team, controller, classId }`; the Wight is gone and coop's enemy seat is a Spider Queen
- [ ] `ADDED_ENEMY_STATS` is gone; added enemies default to `baby_spider`
- [ ] The flatten function turns class + seat + deck into the expected `CombatantSpec` (tested), without copying the initiative bonus
- [ ] `defaultDeckFor` is gone; seats start with, and reset on release to, their mode-spec class's default deck
- [ ] Room-runtime tests: battle start builds combatants from each seat's class and deck, added enemies start as Baby Spiders with the Baby Spider deck, and a deck override still wins
- [ ] `Combatant` carries `classId` and `handDraw`, and `classId` appears in `PublicCombatantView`
- [ ] The CONTEXT.md **Class** entry no longer says it's being charted
