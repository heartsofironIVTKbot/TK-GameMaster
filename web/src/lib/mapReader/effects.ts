// What a national spirit or trait does, worded and colored like the in-game
// tooltip. Same rules as scripts/hoi4_scraper.py, so custom maps and the
// built-in maps read alike.
import { asNumber, asText, Block } from "./block.ts";
import type { Localisation } from "./localisation.ts";

export interface Effect {
  key: string;
  label: string;
  value: number;
  percent: boolean | "direct";
  kind: "good" | "bad" | "neutral";
  decimals: number | null;
  yellow: boolean;
}

/** Fields of an idea, trait or dynamic modifier that are not effects. */
const NOT_EFFECTS = new Set([
  "icon", "picture", "enable", "allowed", "allowed_civil_war", "visible", "ai_will_do", "removal_cost",
  "cancellation_cost", "name", "desc", "default", "allowed_to_remove", "cost", "equipment_bonus", "research_bonus",
  "military_industrial_organization", "designer", "political_advisor", "theorist", "army_chief", "navy_chief",
  "air_chief", "high_command", "custom_modifier_tooltip", "custom_effect_tooltip", "traits", "rule", "available",
  "idea_token", "allowed_to_remove_in_civil_war", "sprite", "random", "disabled_ideas", "type", "remove_trigger",
  "attacker_modifier",
]);

/** Fractions the game shows as a percentage although the name does not say so. */
const PERCENT_KEYS = new Set([
  "conscription", "attrition", "stability_weekly", "air_mission_efficiency", "air_cas_efficiency",
  "air_escort_efficiency", "air_intercept_efficiency", "air_superiority_efficiency", "air_nav_efficiency",
  "air_bombing_targetting", "convoy_escort_efficiency", "screening_efficiency", "screening_without_screens",
  "equipment_capture", "equipment_conversion_speed", "compliance_growth", "invasion_preparation",
  "amphibious_invasion", "planning_speed", "mobilization_speed", "naval_invasion_prep_speed", "naval_hit_chance",
  "naval_detection", "naval_coordination", "spotting_chance", "intelligence_agency_defense", "navy_visibility",
  "strategic_bomb_visibility", "non_core_manpower", "local_manpower", "local_factories", "local_supplies",
  "local_factory_energy_consumption", "equipment_upgrade_xp_cost", "land_equipment_upgrade_xp_cost",
  "air_equipment_upgrade_xp_cost", "license_subject_master_purchase_cost", "refit_ic_cost", "refit_speed",
  "license_production_speed", "agency_upgrade_time", "justify_war_goal_time", "enemy_justify_war_goal_time",
  "military_industrial_organization_funds_gain", "military_industrial_organization_research_bonus",
  "land_reinforce_rate", "cas_damage_reduction", "army_org_regain", "experience_gain_factor",
  "naval_has_potf_in_combat_attack", "party_popularity_stability_factor", "min_export", "surrender_limit",
  "resistance_target", "resistance_activity", "resistance_growth_on_our_occupied_states",
  "resistance_garrison_penetration_chance", "resistance_damage_to_garrison_on_our_occupied_states",
]);

/** Effects where more is worse: red when positive, green when negative. */
const WORSE_WHEN_HIGHER = new Set([
  "air_accidents_factor", "air_fuel_consumption_factor", "army_fuel_consumption_factor",
  "navy_fuel_consumption_factor", "factory_energy_consumption", "supply_consumption_factor", "out_of_supply_factor",
  "special_forces_out_of_supply_factor", "supply_combat_penalties_on_core_factor", "attrition",
  "heat_attrition_factor", "winter_attrition_factor", "justify_war_goal_time",
  "production_lack_of_resource_penalty_factor", "industry_air_damage_factor", "experience_loss_factor",
  "org_loss_when_moving", "strike_force_movement_org_loss", "consumer_goods_factor", "consumer_goods_expected_value",
  "country_resource_cost_oil", "country_resource_cost_rubber", "navy_visibility",
  "enemy_army_bonus_air_superiority_factor", "reassignment_duration_factor", "air_wing_xp_loss_when_killed_factor",
  "min_export",
]);
const WORSE_ENDINGS =
  /(_cost_factor|_penalty|_penalty_factor|_consumption_factor|_attrition_factor|_intel_to_others|_to_overlord_factor|_xp_cost)$/;
const WORSE_STARTS = /^(training_time|resistance_|production_cost_)/;

/** Labels the game has built in and never writes in its text files. */
const BUILT_IN_LABELS: Record<string, string> = {
  production_cost_max_ship_hull_carrier: "Carrier Max Cost",
  production_cost_max_ship_hull_cruiser: "Cruiser Max Cost",
  production_cost_max_ship_hull_heavy: "Heavy Ship Max Cost",
};

/** ` $MODIFIER_STABILITY_FACTOR$: $RIGHT|+=%1$` → label, color rule, format. */
const TOOLTIP = /^\s*\$([A-Za-z0-9_]+)\$:?\s*\$RIGHT\|(.)=([^$]*)\$/;

/** The keys of the texts that say what an effect is called, the best first. */
export function labelKeys(key: string, loc: Localisation): string[] {
  const own = TOOLTIP.exec(loc.raw(`${key}_tt`) ?? "")?.[1];
  return [...(own ? [own] : []), `MODIFIER_${key.toUpperCase()}`, `modifier_${key}`];
}

const isWorse = (key: string) => WORSE_WHEN_HIGHER.has(key) || WORSE_ENDINGS.test(key) || WORSE_STARTS.test(key);

function describe(key: string, loc: Localisation): Omit<Effect, "value"> | null {
  // A few labels have a place for the number, which we write ourselves.
  const named = (loc.get(`MODIFIER_${key.toUpperCase()}`) ?? loc.get(`modifier_${key}`))?.replace(/:?\s*\$[A-Z]+(?:\|[^$]*)?\$%*$/, "");
  const tooltip = TOOLTIP.exec(loc.raw(`${key}_tt`) ?? "");
  if (tooltip) {
    const [, labelKey, flag, format] = tooltip;
    const digits = format.replace(/\D/g, "");
    const yellow = flag === "Y";
    let kind: Effect["kind"] = "good";
    if (yellow) kind = isWorse(key) ? "bad" : "good";
    else if (flag === "-" || flag === "R") kind = "bad";
    else if (flag === "W" || flag === "0") kind = "neutral";
    return {
      key,
      label: loc.get(labelKey) || named || key,
      percent: format.includes("%%") ? "direct" : format.includes("%"),
      kind,
      decimals: digits ? Number(digits) : null,
      yellow,
    };
  }
  const builtIn = BUILT_IN_LABELS[key];
  // Without any label the game never shows the line, so neither do we.
  if (named === undefined && builtIn === undefined) return null;
  let percent: Effect["percent"] = PERCENT_KEYS.has(key);
  if (key.endsWith("_intel_to_others")) percent = "direct";
  else if (/(_factor|_mult|_penalty)$/.test(key)) percent = true;
  return {
    key,
    label: builtIn ?? (named || key),
    percent,
    kind: builtIn ? "neutral" : isWorse(key) ? "bad" : "good",
    decimals: null,
    yellow: false,
  };
}

/** The raw `effect → value` pairs of an idea, trait or dynamic modifier.
 * `current` holds a dynamic modifier's live values from the save, listed in
 * the same order as the lines in the mod file. */
export function effectValues(
  definition: Block,
  variables: Readonly<Record<string, number>>,
  current?: readonly number[],
): [string, number][] {
  const lines: [string, string][] = [];
  const source = definition.block("modifier") ?? definition;
  for (const [key, value] of source.entries()) {
    if (key === null || value instanceof Block || NOT_EFFECTS.has(key)) continue;
    lines.push([key, asText(value) ?? ""]);
  }
  const live = current && current.length === lines.length ? current : undefined;
  return lines.map(([key, text], index) => {
    const value = live?.[index] ?? asNumber(text) ?? variables[text] ?? variables[text.replace(/^(root|this)[.:]/i, "")];
    return [key, value ?? 0];
  });
}

/** Effects worth showing: zero lines and AI hints are hidden, like in game. */
export function visibleEffects(values: readonly [string, number][], loc: Localisation): Effect[] {
  const effects: Effect[] = [];
  for (const [key, value] of values) {
    if (Math.abs(value) < 1e-9 || key.startsWith("ai_")) continue;
    const description = describe(key, loc);
    if (description) effects.push({ ...description, value });
  }
  return effects;
}
