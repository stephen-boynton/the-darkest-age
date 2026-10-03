import { describe, expect, it } from "vitest";
import {
  validateCardDefinition,
  validateCardMode,
  validateCondition,
  validateEffectParams,
  type CardDefinition,
  type CardMode,
  type Condition,
} from "./types";

// Ported from Godot: tests/content_validator_test.gd (Slice 3 T3)
// plus boundary/structural cases listed in .scratch/cms/issues/01-types-and-validation.md

function validAttack(): CardDefinition {
  return {
    id: "test_attack",
    name: "Test Attack",
    cost: 1,
    effect_type: "attack",
    effect_params: { damage: 6 },
  };
}

function validDefend(): CardDefinition {
  return {
    id: "test_defend",
    name: "Test Defend",
    cost: 1,
    effect_type: "defend",
    effect_params: { block: 5 },
  };
}

function validSynergyOnly(): CardDefinition {
  return {
    id: "test_synergy",
    name: "Test Synergy",
    synergy: {
      cost: 2,
      effect_type: "attack_all",
      effect_params: { damage: 3 },
      conditions: [{ type: "self_hp_below", threshold: 0.5 }],
      combo_effect: { effect_type: "heal_team", effect_params: { health: 4 } },
    },
  };
}

function hasErrorFor(errors: string[], field: string): boolean {
  return errors.some((e) => e.startsWith(field) || e.includes(field));
}

// ---------------------------------------------------------------------------
// Happy paths
// ---------------------------------------------------------------------------

describe("valid cards pass", () => {
  it("valid action card (attack) passes", () => {
    expect(validateCardDefinition(validAttack())).toEqual([]);
  });

  it("valid action card (defend) passes", () => {
    expect(validateCardDefinition(validDefend())).toEqual([]);
  });

  it("valid synergy-only card passes", () => {
    expect(validateCardDefinition(validSynergyOnly())).toEqual([]);
  });

  it("valid dual-mode card (top-level + synergy) passes", () => {
    const card = validAttack();
    card.synergy = {
      cost: 2,
      effect_type: "attack_all",
      effect_params: { damage: 3 },
    };
    expect(validateCardDefinition(card)).toEqual([]);
  });

  // NOTE: the engine has no deck ContentValidator; deck shape is checked in
  // data-conformance.test.ts against the shipped src/content/data/decks.json.
});

// ---------------------------------------------------------------------------
// Structural errors (missing/empty required fields)
// ---------------------------------------------------------------------------

describe("structural errors", () => {
  it("missing id fails", () => {
    const data = validAttack();
    delete (data as Partial<CardDefinition>).id;
    const errors = validateCardDefinition(data);
    expect(hasErrorFor(errors, "id")).toBe(true);
  });

  it("empty id fails", () => {
    const data = validAttack();
    data.id = "";
    expect(hasErrorFor(validateCardDefinition(data), "id")).toBe(true);
  });

  it("missing name fails", () => {
    const data = validAttack();
    delete (data as Partial<CardDefinition>).name;
    expect(hasErrorFor(validateCardDefinition(data), "name")).toBe(true);
  });

  it("empty name fails", () => {
    const data = validAttack();
    data.name = "";
    expect(hasErrorFor(validateCardDefinition(data), "name")).toBe(true);
  });

  it("missing cost fails for action-only card", () => {
    const data = validAttack();
    delete (data as Partial<CardDefinition>).cost;
    expect(hasErrorFor(validateCardDefinition(data), "cost")).toBe(true);
  });

  it("missing effect_type fails", () => {
    const data = validAttack();
    delete (data as Partial<CardDefinition>).effect_type;
    expect(hasErrorFor(validateCardDefinition(data), "effect_type")).toBe(true);
  });

  it("missing effect_params fails", () => {
    const data = validAttack();
    delete (data as Partial<CardDefinition>).effect_params;
    expect(hasErrorFor(validateCardDefinition(data), "effect_params")).toBe(
      true,
    );
  });

  it("empty card fails on all required fields", () => {
    const errors = validateCardDefinition({} as CardDefinition);
    expect(hasErrorFor(errors, "id")).toBe(true);
    expect(hasErrorFor(errors, "name")).toBe(true);
    expect(hasErrorFor(errors, "cost")).toBe(true);
    expect(hasErrorFor(errors, "effect_type")).toBe(true);
    expect(hasErrorFor(errors, "effect_params")).toBe(true);
  });

  it("invalid effect_type fails", () => {
    const data = validAttack();
    data.effect_type = "heal" as never;
    expect(hasErrorFor(validateCardDefinition(data), "effect_type")).toBe(true);
  });

  it("partial action block alongside synergy is rejected", () => {
    const card = validSynergyOnly();
    // Only cost present — effect_type/effect_params missing → all three required
    card.cost = 1;
    const errors = validateCardDefinition(card);
    expect(errors).toEqual([
      "effect_type is required when Action fields are present",
      "effect_params is required when Action fields are present",
    ]);
  });

  it("partial action block (effect_params only) alongside synergy demands cost and effect_type", () => {
    const card = validSynergyOnly();
    card.effect_params = { damage: 1 };
    const errors = validateCardDefinition(card);
    expect(errors).toEqual([
      "cost is required when Action fields are present",
      "effect_type is required when Action fields are present",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Boundary conditions
// ---------------------------------------------------------------------------

describe("boundary conditions", () => {
  it("negative cost fails", () => {
    const data = validAttack();
    data.cost = -1;
    expect(hasErrorFor(validateCardDefinition(data), "cost")).toBe(true);
  });

  it("non-integer cost fails", () => {
    const data = validAttack();
    data.cost = "one" as never;
    expect(hasErrorFor(validateCardDefinition(data), "cost")).toBe(true);
  });

  it("zero cost is valid", () => {
    const data = validAttack();
    data.cost = 0;
    expect(validateCardDefinition(data)).toEqual([]);
  });

  it("zero damage is invalid", () => {
    const data = validAttack();
    data.effect_params = { damage: 0 };
    const errors = validateCardDefinition(data);
    expect(errors.some((e) => e.includes("damage"))).toBe(true);
  });

  it("negative damage is invalid", () => {
    const data = validAttack();
    data.effect_params = { damage: -5 };
    expect(validateCardDefinition(data).some((e) => e.includes("damage"))).toBe(
      true,
    );
  });

  it("non-integer damage is invalid", () => {
    const data = validAttack();
    data.effect_params = { damage: 2.5 };
    expect(validateCardDefinition(data).some((e) => e.includes("damage"))).toBe(
      true,
    );
  });

  it("zero block is invalid", () => {
    const data = validDefend();
    data.effect_params = { block: 0 };
    expect(validateCardDefinition(data).some((e) => e.includes("block"))).toBe(
      true,
    );
  });

  it("zero magnitude is invalid", () => {
    const data = validAttack();
    data.effect_type = "apply_status";
    data.effect_params = { status_type: "strength", magnitude: 0, duration: 2 };
    expect(
      validateCardDefinition(data).some((e) => e.includes("magnitude")),
    ).toBe(true);
  });

  it("negative magnitude is valid (mirrors terrify.json)", () => {
    const data = validAttack();
    data.effect_type = "apply_status";
    data.effect_params = {
      status_type: "frail",
      magnitude: -2,
      duration: 2,
      target: "enemy",
    };
    expect(validateCardDefinition(data)).toEqual([]);
  });

  it("zero duration is invalid", () => {
    const data = validAttack();
    data.effect_type = "apply_status";
    data.effect_params = { status_type: "strength", magnitude: 1, duration: 0 };
    expect(
      validateCardDefinition(data).some((e) => e.includes("duration")),
    ).toBe(true);
  });

  it("empty status_type is invalid", () => {
    const data = validAttack();
    data.effect_type = "apply_status";
    data.effect_params = { status_type: "", magnitude: 1, duration: 2 };
    expect(
      validateCardDefinition(data).some((e) => e.includes("status_type")),
    ).toBe(true);
  });

  it("invalid target is invalid", () => {
    const data = validAttack();
    data.effect_type = "apply_status";
    data.effect_params = {
      status_type: "strength",
      magnitude: 1,
      duration: 2,
      target: "ally" as never,
    };
    expect(validateCardDefinition(data).some((e) => e.includes("target"))).toBe(
      true,
    );
  });

  it("valid targets self/enemy pass", () => {
    for (const target of ["self", "enemy"] as const) {
      const data = validAttack();
      data.effect_type = "apply_status";
      data.effect_params = {
        status_type: "poison",
        magnitude: 1,
        duration: 2,
        target,
      };
      expect(validateCardDefinition(data)).toEqual([]);
    }
  });

  it("heal_team zero health is invalid; positive is valid", () => {
    const data = validAttack();
    data.effect_type = "heal_team";
    data.effect_params = { health: 0 };
    expect(validateCardDefinition(data).some((e) => e.includes("health"))).toBe(
      true,
    );

    data.effect_params = { health: 3 };
    expect(validateCardDefinition(data)).toEqual([]);
  });

  it("defend_other zero block is invalid; positive is valid", () => {
    const data = validAttack();
    data.effect_type = "defend_other";
    data.effect_params = { block: 0 };
    expect(validateCardDefinition(data).some((e) => e.includes("block"))).toBe(
      true,
    );

    data.effect_params = { block: 2 };
    expect(validateCardDefinition(data)).toEqual([]);
  });

  it("shield_team zero block is invalid; positive is valid", () => {
    const data = validAttack();
    data.effect_type = "shield_team";
    data.effect_params = { block: 0 };
    expect(validateCardDefinition(data).some((e) => e.includes("block"))).toBe(
      true,
    );

    data.effect_params = { block: 2 };
    expect(validateCardDefinition(data)).toEqual([]);
  });

  it("debuff_all valid params pass", () => {
    const data = validAttack();
    data.effect_type = "debuff_all";
    data.effect_params = { status_type: "frail", magnitude: -1, duration: 2 };
    expect(validateCardDefinition(data)).toEqual([]);
  });

  it("attack_all valid params pass", () => {
    const data = validAttack();
    data.effect_type = "attack_all";
    data.effect_params = { damage: 2 };
    expect(validateCardDefinition(data)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Condition validation (all 5 types)
// ---------------------------------------------------------------------------

describe("condition validation", () => {
  function withCondition(
    card: CardDefinition,
    condition: Condition,
  ): CardDefinition {
    card.synergy = {
      cost: 1,
      effect_type: "attack",
      effect_params: { damage: 1 },
      conditions: [condition],
    };
    return card;
  }

  it("self_hp_below valid threshold passes", () => {
    const errors = validateCondition({ type: "self_hp_below", threshold: 0.5 });
    expect(errors).toEqual([]);
  });

  it("threshold 0 and 1 are boundary-valid", () => {
    expect(validateCondition({ type: "self_hp_below", threshold: 0 })).toEqual(
      [],
    );
    expect(
      validateCondition({ type: "target_hp_below", threshold: 1 }),
    ).toEqual([]);
  });

  it("threshold out of range is rejected", () => {
    expect(
      validateCondition({ type: "self_hp_below", threshold: -0.1 }),
    ).not.toEqual([]);
    expect(
      validateCondition({ type: "target_hp_below", threshold: 1.1 }),
    ).not.toEqual([]);
  });

  it("missing threshold is rejected", () => {
    const errors = validateCondition({ type: "self_hp_below" } as Condition);
    expect(hasErrorFor(errors, "threshold")).toBe(true);
  });

  it("non-number threshold is rejected", () => {
    const errors = validateCondition({
      type: "self_hp_below",
      threshold: "half" as never,
    });
    expect(hasErrorFor(errors, "threshold")).toBe(true);
  });

  it("self_has_status with status passes; empty fails", () => {
    expect(
      validateCondition({ type: "self_has_status", status: "poison" }),
    ).toEqual([]);
    expect(
      hasErrorFor(
        validateCondition({ type: "self_has_status", status: "" }),
        "status",
      ),
    ).toBe(true);
  });

  it("did_not_defend_last_turn has no required params", () => {
    expect(validateCondition({ type: "did_not_defend_last_turn" })).toEqual([]);
  });

  it("ally_has_synergy_staged passes with and without color", () => {
    expect(validateCondition({ type: "ally_has_synergy_staged" })).toEqual([]);
    expect(
      validateCondition({ type: "ally_has_synergy_staged", color: "red" }),
    ).toEqual([]);
  });

  it("unknown condition type is rejected", () => {
    const errors = validateCondition({
      type: "nonsense",
    } as unknown as Condition);
    expect(errors).not.toEqual([]);
  });

  it("conditions are validated inside synergy block", () => {
    const card = withCondition(validSynergyOnly(), {
      type: "self_hp_below",
      threshold: 2,
    });
    const errors = validateCardDefinition(card);
    expect(errors.some((e) => e.includes("synergy.conditions[0]"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// validateCardMode / validateEffectParams direct seams
// ---------------------------------------------------------------------------

describe("validateCardMode", () => {
  it("valid mode passes", () => {
    const mode: CardMode = {
      cost: 1,
      effect_type: "attack",
      effect_params: { damage: 2 },
    };
    expect(validateCardMode(mode, "synergy")).toEqual([]);
  });

  it("invalid effect_type is reported with prefix", () => {
    const mode = {
      cost: 1,
      effect_type: "bogus",
      effect_params: { damage: 2 },
    } as unknown as CardMode;
    const errors = validateCardMode(mode, "synergy");
    expect(errors.some((e) => e.startsWith("synergy.effect_type"))).toBe(true);
  });

  // Ticket 09: combo_effect must be validated, not silently accepted.
  it("valid combo_effect passes", () => {
    const mode: CardMode = {
      cost: 1,
      effect_type: "attack",
      effect_params: { damage: 2 },
      combo_effect: { effect_type: "heal_team", effect_params: { health: 4 } },
    };
    expect(validateCardMode(mode, "synergy")).toEqual([]);
  });

  it("combo_effect with unknown effect_type is reported", () => {
    const mode = {
      cost: 1,
      effect_type: "attack",
      effect_params: { damage: 2 },
      combo_effect: { effect_type: "heal", effect_params: {} },
    } as unknown as CardMode;
    const errors = validateCardMode(mode, "synergy");
    expect(
      errors.some((e) => e.startsWith("synergy.combo_effect.effect_type")),
    ).toBe(true);
  });

  it("combo_effect with invalid params is reported", () => {
    const mode: CardMode = {
      cost: 1,
      effect_type: "attack",
      effect_params: { damage: 2 },
      combo_effect: { effect_type: "heal_team", effect_params: { health: 0 } },
    };
    const errors = validateCardMode(mode, "synergy");
    expect(
      errors.some(
        (e) =>
          e.startsWith("synergy.combo_effect.effect_params") &&
          e.includes("health"),
      ),
    ).toBe(true);
  });
});

describe("top-level combo_effect (ticket 09 — engine surface parity)", () => {
  it("valid top-level combo_effect passes", () => {
    const card: CardDefinition = {
      id: "test_action_combo",
      name: "Test Action Combo",
      cost: 1,
      effect_type: "defend",
      effect_params: { block: 4 },
      combo_effect: { effect_type: "attack_all", effect_params: { damage: 2 } },
    };
    expect(validateCardDefinition(card)).toEqual([]);
  });

  it("invalid top-level combo_effect is reported", () => {
    const card = {
      id: "test_action_combo",
      name: "Test Action Combo",
      cost: 1,
      effect_type: "defend",
      effect_params: { block: 4 },
      combo_effect: { effect_type: "heal_team", effect_params: { health: 0 } },
    } as unknown as CardDefinition;
    const errors = validateCardDefinition(card);
    expect(
      errors.some(
        (e) =>
          e.startsWith("combo_effect.effect_params") && e.includes("health"),
      ),
    ).toBe(true);
  });
});

describe("validateEffectParams", () => {
  it("attack without damage fails", () => {
    expect(validateEffectParams("attack", {})).not.toEqual([]);
  });

  it("defend without block fails", () => {
    expect(validateEffectParams("defend", {})).not.toEqual([]);
  });

  it("heal_team without health fails", () => {
    expect(validateEffectParams("heal_team", {})).not.toEqual([]);
  });

  it("apply_status without any fields reports all three", () => {
    const errors = validateEffectParams("apply_status", {});
    expect(errors.some((e) => e.includes("status_type"))).toBe(true);
    expect(errors.some((e) => e.includes("magnitude"))).toBe(true);
    expect(errors.some((e) => e.includes("duration"))).toBe(true);
  });
});
