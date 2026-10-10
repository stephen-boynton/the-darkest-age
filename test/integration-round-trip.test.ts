// Ticket 06: clean-checkout integration proof — the repository-level round trip.
//
// Proves the full editor → content → rules → client chain on repository seams:
//   1. A content author saves a valid card and deck through the card editor's
//      canonical stores (no parallel data store, no conversion step).
//   2. The validated content catalog loads them, and a runtime mode
//      specification resolves the editor-saved deck into a battle.
//   3. The rules engine plays the editor-saved card from that deck.
//   4. The client-facing art reference for the saved card resolves through the
//      shared contract to a real file under canonical `src/art/`, with the
//      card-back fallback for unusable metadata.
//
// It also pins the bundle boundary: editor-only dependencies (Svelte, Vite,
// browser APIs) must not enter rules or server bundles, and the pure layers
// must not reach into the editor or the client.
import {
  readdirSync,
  existsSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  loadCanonicalCards,
  saveCanonicalCard,
} from "../src/cms/src/lib/canonical-store.js";
import { saveCanonicalDeck } from "../src/cms/src/lib/canonical-deck-store.js";
import { validateContent, type RawContent } from "../src/content/catalog.js";
import { createBattleSession } from "../src/session/index.js";
import { cardIndex } from "../src/rules/content.js";
import { resolve } from "../src/rules/index.js";
import { resolveCardArt } from "../src/client/card-art.js";
import { artUrlToFilename, cardBackUrl } from "../src/content/art.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ART_DIR = join(REPO_ROOT, "src", "art");

const BASE_CARDS: RawContent["cards"] = [
  {
    id: "attack",
    name: "Attack",
    colour: "red",
    actionCost: 1,
    tags: ["melee"],
    action: [{ kind: "damage", amount: 6 }],
  },
];

function modeContent(
  cards: RawContent["cards"],
  decks: RawContent["decks"],
): RawContent {
  const combatant = (id: string, team: number) => ({
    id,
    name: id,
    team,
    controller: "human" as const,
    classId: "hero",
  });
  return {
    cards,
    decks,
    classes: {
      hero: {
        name: "Hero",
        description: "A hero.",
        classType: "player",
        maxHp: 30,
        energy: 3,
        handDraw: 4,
        initiativeBonus: 0,
        defaultDeck: "hero_deck",
      },
    },
    modes: {
      pve: [combatant("hero", 0), combatant("enemy", 1)],
      coop: [combatant("warden", 0)],
      pvp: [combatant("north", 0)],
    },
    addedEnemyClass: "hero",
  };
}

test("editor-saved card and deck resolve through the validated catalog, a mode specification, and the rules engine", () => {
  const dir = mkdtempSync(join(tmpdir(), "integration-"));
  try {
    const cardsFile = join(dir, "cards.json");
    const decksFile = join(dir, "decks.json");
    writeFileSync(cardsFile, JSON.stringify(BASE_CARDS, null, "\t") + "\n");
    writeFileSync(decksFile, "{}\n");

    // 1. The editor saves a card and a deck straight into the canonical files.
    const editorCard = {
      id: "storm_banner",
      name: "Storm Banner",
      colour: "blue",
      actionCost: 2,
      tags: ["melee"],
      action: [{ kind: "damage", amount: 4 }],
      art_family: "Thunder_Card",
      art_tier: 3,
    };
    assert.equal(
      saveCanonicalCard(cardsFile, editorCard, { mode: "create" }).status,
      "saved",
    );
    assert.equal(
      saveCanonicalDeck(
        decksFile,
        {
          id: "hero_deck",
          name: "Hero Deck",
          description: "Attack and storm.",
          cards: ["attack", "storm_banner"],
        },
        cardsFile,
        { mode: "create" },
      ).status,
      "saved",
    );

    // 2. The game's validated content catalog loads the same files. The decks
    //    come back from the raw editor-saved file; saveCanonicalDeck already
    //    validated every reference against the cards file.
    const { cards } = loadCanonicalCards(cardsFile);
    const decks = JSON.parse(
      readFileSync(decksFile, "utf-8"),
    ) as RawContent["decks"];
    const catalog = validateContent(modeContent(cards, decks));
    const saved = catalog.cards.find((c) => c.id === "storm_banner");
    assert.ok(saved, "editor-saved card is present in the validated catalog");
    assert.ok(
      catalog.decks.get("hero_deck")!.cards.includes("storm_banner"),
      "editor-saved deck resolves in the catalog",
    );

    // 3. A runtime mode specification resolves the deck into a battle.
    const battle = createBattleSession("pve", 7, catalog).state;
    // The card may already be in the starting hand (battle creation deals one from the shuffled deck),
    // so it's the combatant's deck+hand together that must resolve from the editor-saved deck.
    assert.ok(
      battle.combatants[0]!.deck.includes("storm_banner") ||
        battle.combatants[0]!.hand.includes("storm_banner"),
      "mode spec draws from the editor-saved deck",
    );

    // The rules engine plays the editor-saved card from that deck. The drawn
    // hand is simulated by staging the card directly — draw timing is
    // rules-internal and covered elsewhere — and resolving through the rules
    // seam that the session calls.
    const staged = structuredClone(battle);
    staged.combatants[0]!.deck = [];
    staged.combatants[0]!.hand = ["storm_banner"];
    const result = resolve(
      staged,
      { kind: "PLAY_CARD", cardIndex: 0, row: "action", targetIndex: 1 },
      cardIndex(catalog.cards),
    );
    assert.ok(
      result.events.some(
        (e) => e.type === "CardPlayed" && e.cardId === "storm_banner",
      ),
      "the editor-saved card is played by the rules engine",
    );
    assert.ok(
      result.events.some((e) => e.type === "DamageDealt"),
      "the editor-saved card effect resolves",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an editor-saved Roll card with a Lose HP backfire loads through validateContent and rolls once on the real rng", () => {
  const dir = mkdtempSync(join(tmpdir(), "integration-roll-"));
  try {
    const cardsFile = join(dir, "cards.json");
    const decksFile = join(dir, "decks.json");
    writeFileSync(cardsFile, JSON.stringify(BASE_CARDS, null, "\t") + "\n");
    writeFileSync(decksFile, "{}\n");

    // A Reckless Blow shape: a Roll with a success branch and a Lose HP failure branch.
    const gamble = {
      id: "gamble",
      name: "Gamble",
      colour: "red",
      actionCost: 1,
      tags: ["melee"],
      action: [
        {
          kind: "roll",
          sides: 6,
          hitsOn: 4,
          success: [{ kind: "damage", amount: 15 }],
          failure: [{ kind: "loseHp", amount: 3 }],
        },
      ],
      art_family: "Moon_Card",
      art_tier: 7,
    };
    assert.equal(
      saveCanonicalCard(cardsFile, gamble, { mode: "create" }).status,
      "saved",
    );
    assert.equal(
      saveCanonicalDeck(
        decksFile,
        {
          id: "hero_deck",
          name: "Hero Deck",
          description: "Attack and gamble.",
          cards: ["attack", "gamble"],
        },
        cardsFile,
        { mode: "create" },
      ).status,
      "saved",
    );

    const { cards } = loadCanonicalCards(cardsFile);
    const decks = JSON.parse(
      readFileSync(decksFile, "utf-8"),
    ) as RawContent["decks"];
    const catalog = validateContent(modeContent(cards, decks));
    assert.deepEqual(
      catalog.cards.find((c) => c.id === "gamble")?.action,
      gamble.action,
      "the Roll loads as it was saved",
    );

    const staged = structuredClone(
      createBattleSession("pve", 7, catalog).state,
    );
    staged.combatants[0]!.deck = [];
    staged.combatants[0]!.hand = ["gamble"];
    const { events } = resolve(
      staged,
      { kind: "PLAY_CARD", cardIndex: 0, row: "action", targetIndex: 1 },
      cardIndex(catalog.cards),
    );

    const played = events.findIndex(
      (e) => e.type === "CardPlayed" && e.cardId === "gamble",
    );
    const rolled = events.findIndex((e) => e.type === "DieRolled");
    assert.ok(
      played >= 0 && rolled > played,
      "CardPlayed comes before DieRolled",
    );
    const roll = events[rolled]!;
    assert.ok(
      roll.type === "DieRolled" &&
        roll.combatantIndex === 0 &&
        roll.cardId === "gamble" &&
        roll.sides === 6 &&
        roll.hitsOn === 4,
    );
    assert.equal(
      roll.success,
      roll.value >= 4,
      "the named outcome matches the face against the Hit number",
    );

    // Only the named branch's events follow the roll: the hit's damage to the target, or the backfire on the roller.
    const branch = events
      .slice(rolled + 1)
      .filter((e) => e.type === "DamageDealt");
    const hit = {
      type: "DamageDealt",
      sourceIndex: 0,
      targetIndex: 1,
      amount: 15,
      blocked: 0,
      cause: "damage",
    };
    const backfire = {
      type: "DamageDealt",
      sourceIndex: 0,
      targetIndex: 0,
      amount: 3,
      blocked: 0,
      cause: "hpLoss",
    };
    assert.deepEqual(branch, [roll.success ? hit : backfire]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the client-facing art reference for an editor-saved card resolves to a real canonical art file", () => {
  // The raw editor-saved entry is what the server would ship as card metadata.
  const art = resolveCardArt({ art_family: "Thunder_Card", art_tier: 3 });
  assert.equal(art.fallback, false);
  assert.equal(
    art.faceUrl,
    "/art/base_cards/cut/Thunder_Card_3_emblem_text_panel.png",
  );
  // The public URL maps back, through the shared contract, to a real file.
  const filename = artUrlToFilename(art.faceUrl);
  assert.ok(filename, "the public art URL is path-safe under the contract");
  assert.ok(
    existsSync(join(ART_DIR, filename!)),
    `served art file exists: ${filename}`,
  );
  assert.ok(
    existsSync(join(ART_DIR, "Back_Card_emblem_text_panel.png")),
    "the card-back fallback asset is canonical",
  );
  // Unusable metadata degrades to the card back — never a broken URL.
  const fallback = resolveCardArt({ art_family: "../escape", art_tier: 3 });
  assert.equal(fallback.fallback, true);
  assert.equal(fallback.faceUrl, cardBackUrl());
  // Discovery sees the canonical art directory (asset check).
  assert.ok(
    readdirSync(ART_DIR).length > 100,
    "the canonical art directory is checked into the repository",
  );
});

test("editor-only dependencies never enter rules, content, session, net, or server sources", () => {
  const layers = [
    "src/rules",
    "src/content",
    "src/session",
    "src/net",
    "src/server",
  ];
  const forbidden = [
    /\bfrom\s+['"][^'"]*svelte[^'"]*['"]/,
    /\bfrom\s+['"][^'"]*vite[^'"]*['"]/,
    /\bfrom\s+['"][^'"]*cms[^'"]*['"]/,
    /\bfrom\s+['"][^'"]*\/client\/[^'"]*['"]/,
    /\bfrom\s+['"][^'"]*\.svelte['"]/,
  ];
  const browserOnly = [
    /\bdocument\b/,
    /\bwindow\b/,
    /\blocalStorage\b/,
    /\bnavigator\b/,
    /\bHTMLElement\b/,
  ];
  const nodeOnly = [/\bfrom\s+['"]node:/];
  for (const layer of layers) {
    const files = listTsFiles(join(REPO_ROOT, layer));
    assert.ok(files.length > 0, `${layer} contains sources to guard`);
    for (const file of files) {
      const source = readFileSync(file, "utf-8");
      for (const pattern of forbidden) {
        assert.doesNotMatch(
          source,
          pattern,
          `${file} must not import editor/client-only modules`,
        );
      }
      for (const pattern of browserOnly) {
        assert.doesNotMatch(
          source,
          pattern,
          `${file} must not use browser-only globals`,
        );
      }
      if (layer === "src/rules") {
        for (const pattern of nodeOnly) {
          assert.doesNotMatch(
            source,
            pattern,
            "rules must stay free of node builtins (pure engine)",
          );
        }
      }
    }
  }
});

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTsFiles(full));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts"))
      out.push(full);
  }
  return out;
}
