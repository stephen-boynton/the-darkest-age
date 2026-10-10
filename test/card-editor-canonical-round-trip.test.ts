// Ticket 01: canonical card round trip — editor save → catalog load.
// A card written through the card editor's canonical save seam must load
// through the game's content catalog validation with no conversion step.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadCanonicalCards,
  saveCanonicalCard,
} from "../src/cms/src/lib/canonical-store.js";
import {
  loadCanonicalDecks,
  saveCanonicalDeck,
} from "../src/cms/src/lib/canonical-deck-store.js";
import {
  addActionRoll,
  blankCard,
  canonicalCardToDraft,
  draftToCanonicalCard,
  validateDraft,
} from "../src/cms/src/lib/card-draft.js";
import {
  loadCanonicalClasses,
  saveCanonicalClass,
} from "../src/cms/src/lib/canonical-class-store.js";
import {
  classDraftToDefinition,
  emptyClassDraft,
} from "../src/cms/src/lib/class-draft.js";
import { validateContent, type RawContent } from "../src/content/catalog.js";
import type { Mode } from "../src/rules/types.js";

/** A minimal class playing the given deck. */
function classFor(defaultDeck: string): Record<string, unknown> {
  return {
    name: "Hero",
    description: "A hero.",
    classType: "player",
    maxHp: 30,
    energy: 3,
    handDraw: 4,
    initiativeBonus: 0,
    defaultDeck,
  };
}

const BASE: RawContent = {
  cards: [
    {
      id: "attack",
      name: "Attack",
      colour: "red",
      actionCost: 1,
      tags: ["melee"],
      action: [{ kind: "damage", amount: 6 }],
    },
  ],
  decks: {
    starter: { name: "Starter", description: "Attacks.", cards: ["attack"] },
  },
  classes: { hero: classFor("starter") },
  modes: {
    pve: [
      {
        id: "hero",
        name: "Hero",
        team: 0,
        controller: "human",
        classId: "hero",
      },
    ],
    coop: [],
    pvp: [],
  } as unknown as RawContent["modes"],
  addedEnemyClass: "hero",
};

function minimalContent(cards: unknown): RawContent {
  // Fill all modes with valid single-combatant specs using the starter deck.
  const modes: Record<Mode, Array<Record<string, unknown>>> = {
    pve: [
      { id: "a", name: "A", team: 0, controller: "human", classId: "hero" },
    ],
    coop: [
      { id: "b", name: "B", team: 0, controller: "human", classId: "hero" },
    ],
    pvp: [
      { id: "c", name: "C", team: 0, controller: "human", classId: "hero" },
    ],
  };
  return {
    ...(BASE as RawContent),
    cards: cards as RawContent["cards"],
    modes: modes as unknown as RawContent["modes"],
  };
}

test("editor-saved card loads through validateContent with identity, cost, colour, action, combo version and art metadata intact", () => {
  const dir = mkdtempSync(join(tmpdir(), "round-trip-"));
  try {
    const file = join(dir, "cards.json");
    writeFileSync(file, JSON.stringify(BASE.cards, null, "\t") + "\n");

    // The editor saves a new card straight into the canonical catalog file.
    const canonicalCard = {
      id: "storm_banner",
      name: "Storm Banner",
      colour: "blue",
      actionCost: 2,
      action: [{ kind: "defend", amount: 3 }],
      combo: {
        key: "strike",
        effect: { kind: "shieldTeam", amount: 4 },
        expiresAfterTurn: 1,
      },
      art_family: "Thunder_Card",
      art_tier: 3,
    };
    const saved = saveCanonicalCard(file, canonicalCard, { mode: "create" });
    assert.equal(saved.status, "saved");

    // The game catalog loads the same file — no conversion step.
    const { cards } = loadCanonicalCards(file);
    const validated = validateContent(minimalContent(cards));
    const card = validated.cards.find((c) => c.id === "storm_banner");
    assert.ok(card, "saved card is present in the validated catalog");
    assert.equal(card.name, "Storm Banner");
    assert.equal(card.colour, "blue");
    assert.equal(card.actionCost, 2);
    assert.deepEqual(card.action, [{ kind: "defend", amount: 3 }]);
    assert.deepEqual(card.combo, {
      key: "strike",
      effect: { kind: "shieldTeam", amount: 4 },
      expiresAfterTurn: 1,
    });
    // Art metadata survives the round trip on the raw canonical entry.
    const raw = JSON.parse(readFileSync(file, "utf-8")).find(
      (c: { id: string }) => c.id === "storm_banner",
    );
    assert.equal(raw.art_family, "Thunder_Card");
    assert.equal(raw.art_tier, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A gated combo card authored in the editor (action, conditions and a
// damage-all combo version) saves to the canonical catalog and loads in the game.
test("an editor-authored gated combo card loads through validateContent with its action, conditions and combo version intact", () => {
  const dir = mkdtempSync(join(tmpdir(), "round-trip-gated-"));
  try {
    const file = join(dir, "cards.json");
    writeFileSync(file, JSON.stringify(BASE.cards, null, "\t") + "\n");
    const draft = blankCard();
    Object.assign(draft, {
      name: "Sharpshot",
      id: "sharpshot",
      idEdited: true,
      cost: 1,
      comboEnabled: true,
    });
    draft.action.effects = [
      { kind: "effect", effectType: "attack", params: { damage: 9 } },
    ];
    draft.combo = {
      ...draft.combo,
      conditions: [
        { type: "did_not_defend_last_turn" },
        { type: "self_hp_below", threshold: 0.75 },
      ],
      effectType: "attack_all",
      params: { damage: 6 },
    };
    assert.deepEqual(validateDraft(draft), []);
    assert.equal(
      saveCanonicalCard(file, draftToCanonicalCard(draft).card, {
        mode: "create",
      }).status,
      "saved",
    );

    const { cards } = loadCanonicalCards(file);
    const card = validateContent(minimalContent(cards)).cards.find(
      (c) => c.id === "sharpshot",
    );
    assert.deepEqual(card?.combo, {
      key: "strike",
      conditions: [
        { type: "didNotDefendLastTurn" },
        { type: "selfHpBelow", threshold: 0.75 },
      ],
      effect: { kind: "damageAll", amount: 6 },
      expiresAfterTurn: 1,
    });
    assert.deepEqual(card?.action, [{ kind: "damage", amount: 9 }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Chance cards ticket 16: an Action card holds an ordered effect list. One
// authored in the editor saves in order, loads through the game catalog, and
// reloads into the editor to exactly what was saved.
test("an editor-authored multi-effect Action card loads deep-equal to what was saved", () => {
  const dir = mkdtempSync(join(tmpdir(), "round-trip-multi-"));
  try {
    const file = join(dir, "cards.json");
    writeFileSync(file, JSON.stringify(BASE.cards, null, "\t") + "\n");
    const draft = blankCard();
    Object.assign(draft, {
      name: "Bracing Strike",
      id: "bracing_strike",
      idEdited: true,
    });
    draft.cost = 2;
    draft.action.effects = [
      { kind: "effect", effectType: "defend", params: { block: 3 } },
      { kind: "effect", effectType: "attack", params: { damage: 5 } },
      { kind: "effect", effectType: "draw", params: { amount: 1 } },
    ];
    assert.deepEqual(validateDraft(draft), []);
    const saved = draftToCanonicalCard(draft).card;
    assert.equal(
      saveCanonicalCard(file, saved, { mode: "create" }).status,
      "saved",
    );

    const { cards } = loadCanonicalCards(file);
    const card = validateContent(minimalContent(cards)).cards.find(
      (c) => c.id === "bracing_strike",
    );
    assert.deepEqual(card?.action, [
      { kind: "defend", amount: 3 },
      { kind: "damage", amount: 5 },
      { kind: "draw", amount: 1 },
    ]);

    const raw = cards.find((c) => c.id === "bracing_strike")!;
    assert.deepEqual(raw, saved);
    const reloaded = canonicalCardToDraft(raw);
    assert.deepEqual(validateDraft(reloaded), []);
    assert.deepEqual(draftToCanonicalCard(reloaded).card, saved);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Damage types (ADR 0016): Vulnerable effects authored in the editor, in the
// action, a Roll branch and the combo effect, load through the game catalog
// and reload into the editor to exactly what was saved.
test("an editor-authored Vulnerable card loads deep-equal to what was saved", () => {
  const dir = mkdtempSync(join(tmpdir(), "round-trip-vulnerable-"));
  try {
    const file = join(dir, "cards.json");
    writeFileSync(file, JSON.stringify(BASE.cards, null, "\t") + "\n");
    const draft = blankCard();
    Object.assign(draft, { name: "Kindle", id: "kindle", idEdited: true, tags: ["fire"] });
    draft.action.effects = [
      { kind: "effect", effectType: "vulnerable", params: { tag: "fire", amount: 2, duration: 2 } },
      { kind: "roll", sides: 6, hitsOn: 4, success: [{ effectType: "vulnerable", params: { tag: "damage", amount: 1, duration: 1 } }], failure: [], failureEnabled: false },
    ];
    draft.comboEnabled = true;
    Object.assign(draft.combo, { effectType: "vulnerable", params: { tag: "melee", amount: 3, duration: 2 } });
    assert.deepEqual(validateDraft(draft), []);
    const saved = draftToCanonicalCard(draft).card;
    assert.equal(saveCanonicalCard(file, saved, { mode: "create" }).status, "saved");

    const { cards } = loadCanonicalCards(file);
    const card = validateContent(minimalContent(cards)).cards.find((c) => c.id === "kindle");
    assert.deepEqual(card?.action, [
      { kind: "vulnerable", tag: "fire", amount: 2, duration: 2 },
      { kind: "roll", sides: 6, hitsOn: 4, success: [{ kind: "vulnerable", tag: "damage", amount: 1, duration: 1 }] },
    ]);
    assert.deepEqual(card?.combo?.effect, { kind: "vulnerable", tag: "melee", amount: 3, duration: 2 });

    const raw = cards.find((c) => c.id === "kindle")!;
    assert.deepEqual(raw, saved);
    const reloaded = canonicalCardToDraft(raw);
    assert.deepEqual(validateDraft(reloaded), []);
    assert.deepEqual(draftToCanonicalCard(reloaded).card, saved);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Chance cards ticket 17: Chance cards authored in the editor (a Gambit Guard
// shape with a Roll after a plain effect, and a Reckless Blow shape with a
// Lose HP backfire) save, load through the game catalog, and reload into the
// editor to exactly what was saved.
test("editor-authored Chance cards load deep-equal to what was saved", () => {
  const dir = mkdtempSync(join(tmpdir(), "round-trip-chance-"));
  try {
    const file = join(dir, "cards.json");
    writeFileSync(file, JSON.stringify(BASE.cards, null, "\t") + "\n");

    const gambit = blankCard();
    Object.assign(gambit, {
      name: "Gambit Guard",
      id: "gambit_guard",
      idEdited: true,
      colour: "blue",
    });
    gambit.action.effects = [
      { kind: "effect", effectType: "defend", params: { block: 4 } },
    ];
    addActionRoll(gambit);
    Object.assign(gambit.action.effects[1]!, {
      sides: 4,
      hitsOn: 3,
      success: [
        { effectType: "defend", params: { block: 4 } },
        { effectType: "draw", params: { amount: 1 } },
      ],
    });

    const reckless = blankCard();
    Object.assign(reckless, {
      name: "Reckless Blow",
      id: "reckless_blow",
      idEdited: true,
    });
    reckless.action.effects = [];
    addActionRoll(reckless);
    Object.assign(reckless.action.effects[0]!, {
      success: [{ effectType: "attack", params: { damage: 12 } }],
      failure: [{ effectType: "lose_hp", params: { amount: 3 } }],
      failureEnabled: true,
    });

    const saved = [gambit, reckless].map((draft) => {
      assert.deepEqual(validateDraft(draft), []);
      const card = draftToCanonicalCard(draft).card;
      assert.equal(
        saveCanonicalCard(file, card, { mode: "create" }).status,
        "saved",
      );
      return card;
    });

    const { cards } = loadCanonicalCards(file);
    const validated = validateContent(minimalContent(cards));
    assert.deepEqual(
      validated.cards.find((c) => c.id === "gambit_guard")?.action,
      [
        { kind: "defend", amount: 4 },
        {
          kind: "roll",
          sides: 4,
          hitsOn: 3,
          success: [
            { kind: "defend", amount: 4 },
            { kind: "draw", amount: 1 },
          ],
        },
      ],
    );
    assert.deepEqual(
      validated.cards.find((c) => c.id === "reckless_blow")?.action,
      [
        {
          kind: "roll",
          sides: 6,
          hitsOn: 4,
          success: [{ kind: "damage", amount: 12 }],
          failure: [{ kind: "loseHp", amount: 3 }],
        },
      ],
    );

    for (const card of saved) {
      const raw = cards.find((c) => c.id === card.id)!;
      assert.deepEqual(raw, card);
      const reloaded = canonicalCardToDraft(raw);
      assert.deepEqual(validateDraft(reloaded), []);
      assert.deepEqual(draftToCanonicalCard(reloaded).card, card);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Ticket 02: canonical deck round trip — the editor saves a deck into the
// canonical decks.json; a runtime mode specification referencing that deck
// resolves through the validated content catalog.
test("editor-saved deck round-trips and resolves via a runtime mode specification", () => {
  const dir = mkdtempSync(join(tmpdir(), "deck-round-trip-"));
  try {
    const cardsFile = join(dir, "cards.json");
    const decksFile = join(dir, "decks.json");
    writeFileSync(
      cardsFile,
      JSON.stringify(
        [
          ...BASE.cards,
          {
            id: "storm_banner",
            name: "Storm Banner",
            colour: "blue",
            actionCost: 2,
            tags: ["melee"],
            action: [{ kind: "damage", amount: 4 }],
          },
        ],
        null,
        "\t",
      ) + "\n",
    );
    writeFileSync(decksFile, JSON.stringify(BASE.decks, null, "\t") + "\n");

    // The editor saves a new deck straight into the canonical deck catalog.
    const deck = {
      id: "storm_deck",
      name: "Storm Deck",
      description: "Thunder and steel.",
      cards: ["attack", "storm_banner"],
    };
    assert.equal(
      saveCanonicalDeck(decksFile, deck, cardsFile, { mode: "create" }).status,
      "saved",
    );

    // A runtime mode spec plays a class whose default deck is the new deck.
    const modes: Record<Mode, Array<Record<string, unknown>>> = {
      pve: [
        { id: "a", name: "A", team: 0, controller: "human", classId: "storm" },
      ],
      coop: [
        { id: "b", name: "B", team: 0, controller: "human", classId: "storm" },
      ],
      pvp: [
        { id: "c", name: "C", team: 0, controller: "human", classId: "storm" },
      ],
    };

    // The game catalog loads the same files — no conversion step.
    const { cards } = loadCanonicalCards(cardsFile);
    const { decks } = loadCanonicalDecks(decksFile);
    const classes = { storm: classFor("storm_deck") };
    const validated = validateContent({
      cards: cards as RawContent["cards"],
      decks,
      classes,
      modes: modes as unknown as RawContent["modes"],
      addedEnemyClass: "storm",
    });
    assert.ok(validated.decks.has("storm_deck"));
    // The metadata the editor authored is what a player will see in the lobby.
    assert.deepEqual(validated.decks.get("storm_deck"), {
      name: "Storm Deck",
      description: "Thunder and steel.",
      cards: ["attack", "storm_banner"],
    });
    assert.equal(
      validated.classes.get(validated.modeSpecs.pve[0]!.classId)?.defaultDeck,
      "storm_deck",
    );

    // Unknown card references are rejected before the catalog ever sees them.
    assert.equal(
      saveCanonicalDeck(decksFile, { ...deck, cards: ["ghost"] }, cardsFile, {
        mode: "upsert",
      }).status,
      "error",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Classes ticket 18: a class authored in the editor and saved into the
// canonical classes.json loads through the game's content validation, and a
// mode seat playing it resolves.
test("an editor-saved class round-trips through validateContent", () => {
  const dir = mkdtempSync(join(tmpdir(), "class-round-trip-"));
  try {
    const classesFile = join(dir, "classes.json");
    const decksFile = join(dir, "decks.json");
    writeFileSync(decksFile, JSON.stringify(BASE.decks, null, "\t") + "\n");
    const doc = classDraftToDefinition({
      ...emptyClassDraft(),
      id: "spider_queen",
      name: "Spider Queen",
      description: "Queen of spiders.",
      classType: "enemy",
      maxHp: "40",
      energy: "3",
      handDraw: "4",
      initiativeBonus: "-1",
      energyName: "Venom",
      defaultDeck: "starter",
      smallImage: "queen_small.png",
    });
    assert.equal(
      saveCanonicalClass(classesFile, doc, decksFile, { mode: "create" })
        .status,
      "saved",
    );

    const { classes } = loadCanonicalClasses(classesFile);
    const seat = {
      id: "queen",
      name: "Queen",
      team: 1,
      controller: "ai",
      classId: "spider_queen",
    };
    const validated = validateContent({
      cards: BASE.cards,
      decks: loadCanonicalDecks(decksFile).decks,
      classes,
      modes: {
        pve: [seat],
        coop: [seat],
        pvp: [seat],
      } as unknown as RawContent["modes"],
      addedEnemyClass: "spider_queen",
    });
    assert.deepEqual(validated.classes.get("spider_queen"), {
      name: "Spider Queen",
      description: "Queen of spiders.",
      classType: "enemy",
      maxHp: 40,
      energy: 3,
      energyName: "Venom",
      handDraw: 4,
      initiativeBonus: -1,
      defaultDeck: "starter",
      smallImage: "queen_small.png",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
