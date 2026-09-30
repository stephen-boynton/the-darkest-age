# 07: Enemy policy and class data

Type: grilling
Status: resolved
Blocked by:

## Question

Should the AI enemy policy (`src/rules/` enemy policy, see `test/enemy-policy.test.ts`) read any class data, now that combatants carry an opaque `classId` and a per-combatant `handDraw`?

- Does the policy need to change because of the per-turn draw and turn-end discard (for example, spending its hand because unplayed cards are discarded)? Or does it already play greedily enough?
- Should it ever branch on `classId`? Rules and session wiring for class stats settled that rules carries `classId` but never reads it. Is that a hard line for the policy too?
- If the answer is "no change", record that so the spec says it explicitly.

## Answer

Resolved by grilling on 2026-09-27.

**No policy change for the per-turn draw and turn-end discard.** `chooseEnemyIntent` (`src/rules/enemy-policy.ts`) returns one intent per call, and the session's `playAiTurn` loops it until the turn ends. So the AI already plays every card it can afford (combo close, then synergy stage, then action), including cards drawn mid-turn, and ends its turn only when nothing is affordable. It never holds cards back, so the turn-end discard only ever takes cards it couldn't have played. Smarter energy spending (for example ranking plays by cost) is a general AI-quality question, not a Classes one.

**The policy never reads class data.** It reads only `BattleState` and card definitions, the same line Rules and session wiring for class stats drew for rules. It doesn't branch on `classId`. Enemy classes play differently only through their decks, which the editor already controls. Class-specific AI behaviour is out of scope for this effort (see the map).

**For the spec:** the enemy policy is unchanged. Its tests move to flat specs or the session seam along with the rest of `createBattle(mode)`'s callers (see Rules and session wiring for class stats), and none of their expectations change apart from the new draw/discard hand contents.
