// The line of a modifier for which the usual rules (effects.ts) have none.
// The game writes one for every modifier, but its label often goes by another
// name than the modifier itself, and mods write whole lines of their own.
import { plainName } from "./definitions.ts";
import { labelKeys, visibleEffects } from "./effects.ts";
import { iconsInFront, withoutIcons } from "./sprites.ts";
import { effectValue, formatNumber, type Tooltip } from "./tooltip.ts";

/** Fields of a general's trait that are numbers and yet no modifiers. */
const NOT_MODIFIERS: ReadonlySet<string> = new Set(["gui_row", "gui_column", "gain_xp_on_spotting", "level", "slot", "legacy_id"]);

/** Modifier → its label in the game's text files and how the number looks,
 * see formatNumber. Without a format the label says it all. */
const OTHER_LABELS: Record<string, readonly [string, string?]> = {
  attack_bonus_against: ["MODIFIER_ATTACK_BONUS_AGAINST_A_COUNTRY", "+=%"],
  attack_bonus_against_cores: ["MODIFIER_ATTACK_BONUS_AGAINST_A_COUNTRY_ON_ITS_CORES", "+=%"],
  defense_bonus_against: ["MODIFIER_DEFENSE_BONUS_AGAINST_A_COUNTRY", "+=%"],
  breakthrough_bonus_against: ["MODIFIER_BREAKTHROUGH_BONUS_AGAINST_A_COUNTRY", "+=%"],
  // Compliance goes from 0 to 100, so 0.05 is 0.05% a day.
  army_strength_factor: ["MODIFIER_ARMY_STRENGTH", "+=%1"],
  compliance_gain: ["MODIFIER_COMPLIANCE_GAIN_ADD", "+=%%3"],
  starting_compliance: ["MODIFIER_COMPLIANCE_STARTING_VALUE", "+=%"],
  extra_trade_to_target_factor: ["MODIFIER_TRADE_TO_TARGET_FACTOR", "+=%"],
  generate_wargoal_tension_against: ["MODIFIER_GENERATE_WARGOAL_TENSION_LIMIT_AGAINST_COUNTRY", "-=%"],
  power_balance_daily: ["MODIFIER_POWER_BALANCE_DAILY", "Y%1"],
  war_support_weekly: ["MODIFIER_WAR_SUPPORT_WEEKLY", "+=%2"],
  request_lease_tension: ["MODIFIER_REQUEST_LEASE_TENSION_LIMIT", "-=%"],
  lend_lease_tension_with_overlord: ["MODIFIER_LEND_LEASE_TENSION_LIMIT_WITH_OVERLORD", "-=%"],
  foreign_subversive_activites: ["MODIFIER_FOREIGN_SUBVERSIVE_ACTIVITIES", "-=%"],
  local_supply_impact_factor: ["MODIFIER_LOCAL_SUPPLY_IMPACT", "-=%"],
  local_non_core_supply_impact_factor: ["MODIFIER_LOCAL_NON_CORE_SUPPLY_IMPACT", "-=%"],
  refit_ic_cost: ["MODIFIER_INDUSTRIAL_REFIT_IC_COST_FACTOR", "-=%"],
  // Generals and admirals.
  attack_skill: ["SKILL_ATTACK", "+="],
  defense_skill: ["SKILL_DEFENSE", "+="],
  planning_skill: ["SKILL_PLANNING", "+="],
  logistics_skill: ["SKILL_LOGISTICS", "+="],
  attack_skill_factor: ["BOOST_ATTACK_FACTOR"],
  defense_skill_factor: ["BOOST_DEFENCE_FACTOR"],
  planning_skill_factor: ["BOOST_PLANNING_FACTOR"],
  logistics_skill_factor: ["BOOST_LOGISTICS_FACTOR"],
  maneuvering_skill_factor: ["BOOST_MANEUVERING_FACTOR"],
  coordination_skill_factor: ["BOOST_COORDINATION_FACTOR"],
  skill_bonus_factor: ["MODIFIER_UNIT_LEADER_SKILL_BONUS_FACTOR", "+=%"],
  experience_gain_factor: ["MODIFIER_XP_GAIN_FACTOR", "+=%"],
  experience_gain_army_unit: ["MODIFIER_XP_GAIN_ARMY_UNIT", "+="],
  experience_gain_navy_unit: ["MODIFIER_XP_GAIN_NAVY_UNIT", "+="],
  max_commander_army_size: ["MODIFIER_ARMY_LEADER_MAX_ARMY_SIZE", "+="],
  max_army_group_size: ["MODIFIER_ARMY_GROUP_LEADER_MAX_ARMY_GROUP_SIZE", "+="],
  // On land.
  army_claim_attack_factor: ["MODIFIERS_ARMY_CLAIM_ATTACK_FACTOR", "+=%"],
  army_claim_defence_factor: ["MODIFIERS_ARMY_CLAIM_DEFENCE_FACTOR", "+=%"],
  river_crossing_factor: ["MODIFIER_RIVER_CROSSING_PENALTY_FACTOR", "-=%"],
  river_crossing_factor_against: ["MODIFIER_RIVER_CROSSING_PENALTY_FACTOR_AGAINST_A_COUNTRY", "-=%"],
  max_training: ["MODIFIER_MAX_TRAINING_XP_FACTOR", "+=%"],
  max_organisation: ["MODIFIER_MAX_ORGANISATION_FACTOR", "+="],
  additional_brigade_column_size: ["MODIFIER_BRIGADE_SIZE", "+="],
  army_breakthrough_against_major_factor: ["MODIFIERS_ARMY_BREAKTHROUGH_AGAINST_MAJOR_FACTOR", "+=%"],
  army_breakthrough_against_minor_factor: ["MODIFIERS_ARMY_BREAKTHROUGH_AGAINST_MINOR_FACTOR", "+=%"],
  unit_medal_effectiveness: ["MODIFIER_MEDAL_EFFECTIVENESS", "+=%"],
  choose_preferred_tactics_cost: ["MODIFIER_CHOOSE_PREFERRED_TACTIC_COST", "-="],
  extra_paratrooper_supply_grace: ["MODIFIER_PARATROOPER_EXTRA_SUPPLY_GRACE", "+="],
  paratrooper_aa_defense: ["MODIFIER_PARATROOPER_DEFENSE", "+=%"],
  // At sea.
  invasion_preparation: ["MODIFIER_NAVAL_INVASION_PREPARATION", "-=%"],
  invasion_preparation_against: ["MODIFIER_NAVAL_INVASION_PREPARATION_AGAINST_A_COUNTRY", "-=%"],
  amphibious_invasion_against: ["MODIFIER_AMPHIBIOUS_INVASION_AGAINST_A_COUNTRY", "+=%"],
  naval_invasion_prep_days: ["MODIFIER_NAVAL_INVASION_PREPARATION_DAYS", "-="],
  naval_invasion_planning_bonus_speed: ["MODIFIER_NAVAL_INVASION_PLANNING_SPEED", "+=%"],
  naval_hit_chance_against: ["MODIFIER_NAVAL_HIT_CHANCE_AGAINST_A_COUNTRY", "+=%"],
  naval_critical_score_chance_factor_against: ["MODIFIER_NAVAL_CRITICAL_SCORE_CHANCE_FACTOR_AGAINST_A_COUNTRY", "+=%"],
  spotting_chance_against: ["MODIFIER_SPOTTING_CHANCE_AGAINST_A_COUNTRY", "+=%"],
  navy_capital_ship_attack_factor_against: ["MODIFIER_NAVY_CAPITAL_SHIP_ATTACK_FACTOR_AGAINST_A_COUNTRY", "+=%"],
  navy_capital_ship_defence_factor_against: ["MODIFIER_NAVY_CAPITAL_SHIP_DEFENCE_FACTOR_AGAINST_A_COUNTRY", "+=%"],
  navy_screen_attack_factor_against: ["MODIFIER_NAVY_SCREEN_ATTACK_FACTOR_AGAINST_A_COUNTRY", "+=%"],
  navy_screen_defence_factor_against: ["MODIFIER_NAVY_SCREEN_DEFENCE_FACTOR_AGAINST_A_COUNTRY", "+=%"],
  navy_submarine_attack_factor_against: ["MODIFIERS_SUBMARINE_ATTACK_FACTOR_AGAINST_A_COUNTRY", "+=%"],
  navy_submarine_defence_factor_against: ["MODIFIERS_SUBMARINE_DEFENCE_FACTOR_AGAINST_A_COUNTRY", "+=%"],
  ships_at_battle_start: ["MODIFIER_SHIPS_AT_BATTLE_START_FACTOR", "+=%"],
  naval_attrition: ["MODIFIER_NAVAL_ATTRITION_FACTOR", "-=%"],
  navy_visibility: ["MODIFIER_NAVAL_VISIBILITY_FACTOR", "-=%"],
  critical_receive_chance: ["MODIFIER_NAVAL_CRITICAL_RECEIVE_CHANCE_FACTOR", "-=%"],
  strike_force_movement_org_loss: ["MODIFIER_STRIKE_FORCE_MOVING_ORG", "-=%"],
  // In the air.
  air_invasion_prep_days: ["MODIFIER_AIR_INVASION_PREPARATION_DAYS", "-="],
  air_maximum_speed_factor: ["MODIFIER_AIR_MAX_SPEED_FACTOR", "+=%"],
  air_strategic_bomber_defence_factor: ["MODIFIER_STRATEGIC_BOMBER_DEFENCE_FACTOR", "+=%"],
  air_strategic_bomber_night_penalty: ["MODIFIER_AIR_STRAT_BOMBER_NIGHT_PENALTY", "-=%"],
  strategic_bomb_visibility: ["MODIFIER_STRAT_BOMBING_VISIBILITY", "-=%"],
  fighter_sortie_efficiency: ["MODIFIER_CARRIER_FIGHTER_SORTIE_EFFICIENCY_FACTOR", "+=%"],
  navy_carrier_air_attack_factor: ["MODIFIER_NAVAL_CARRIER_AIR_ATTACK_FACTOR", "+=%"],
  navy_carrier_air_targetting_factor: ["MODIFIER_NAVAL_CARRIER_AIR_TARGETTING_FACTOR", "+=%"],
  navy_carrier_air_agility_factor: ["MODIFIER_NAVAL_CARRIER_AIR_AGILITY_FACTOR", "+=%"],
  // Military industrial organizations.
  military_industrial_organization_task_capacity: ["MODIFIER_MIO_TASK_CAPACITY", "+="],
  military_industrial_organization_policy_cost: ["MODIFIER_MIO_POLICY_COST_FACTOR", "-=%"],
  military_industrial_organization_policy_cooldown: ["MODIFIER_MIO_POLICY_COOLDOWN_FACTOR", "-=%"],
  military_industrial_organization_size_up_requirement: ["MODIFIER_MIO_FUNDS_SIZE_UP_REQUIREMENT", "-=%"],
  military_industrial_organization_design_team_assign_cost: ["MODIFIER_MIO_DESIGN_TEAM_ASSIGN_COST", "-=%"],
  military_industrial_organization_design_team_change_cost: ["MODIFIER_MIO_DESIGN_TEAM_CHANGE_COST", "-=%"],
  military_industrial_organization_industrial_manufacturer_assign_cost: ["MODIFIER_MIO_INDUSTRIAL_MANUFACTURER_ASSIGN_COST", "-=%"],
};

/** Fractions the game shows as a percentage although neither their name nor a
 * text file says so. The game's list of modifiers gives most of them no
 * decimals at all, and mods that write such a line by hand write "+10%". */
const list = (keys: string) => keys.split(/\s+/);
const GOOD_PERCENT = list(`air_detection army_experience_from_volunteers army_speed_factor_for_controller
  carrier_night_traffic carrier_traffic cic_construction_boost enemy_attrition enemy_declare_war_tension
  equipment_capture_for_controller female_divisional_commander_chance own_operative_intel_extraction_rate
  enemy_operative_detection_chance_factor_over_occupied_tag enemy_operative_recruitment_chance forced_surrender_limit
  fuel_gain_factor_from_states intelligence_operation_speed license_tech_difference_speed local_non_core_manpower
  local_org_regain local_resources local_supplies_for_controller max_planning max_surrender_limit_offset
  naval_has_potf_in_combat_defense naval_night_attack naval_retreat_chance naval_retreat_chance_after_initial_combat
  naval_retreat_speed naval_retreat_speed_after_initial_combat naval_strike night_spotting_chance
  occupied_operative_recruitment_chance peace_score_ratio_transferred_to_players research_sharing_per_country_bonus
  resistance_decay terrain_penalty_reduction`);
const BAD_PERCENT = list(`air_accidents air_invasion_preparation attrition_for_controller
  carrier_capacity_penalty_reduction civil_war_involvement_tension consumer_goods_expected_value fortification_collateral_chance
  enemy_intel_network_gain_factor_over_occupied_tag
  enemy_local_supplies guarantee_cost heat_attrition justify_war_goal_when_in_major_war_time
  license_armor_purchase_cost license_infantry_purchase_cost license_naval_purchase_cost local_factory_sabotage
  local_intel_to_enemies naval_enemy_retreat_chance operative_death_on_capture_chance
  peace_score_ratio_transferred_to_overlord resistance_decay_on_our_occupied_states send_volunteer_divisions_required
  sickness_chance training_time_army transport_capacity winter_attrition`);
const IN_PERCENT = new Map([...GOOD_PERCENT.map((key) => [key, "+=%"] as const), ...BAD_PERCENT.map((key) => [key, "-=%"] as const)]);

/** Modifiers that are either there or not: the label says it all. */
const YES_OR_NO: Record<string, string> = {
  disable_strategic_redeployment: "MODIFIER_STRATEGIC_REDEPLOYMENT_DISABLED",
  disable_strategic_redeployment_for_controller: "MODIFIER_STRATEGIC_REDEPLOYMENT_DISABLED_FOR_CONTROLLER",
  can_guarantee_other_ideologies: "CAN_GUARANTEE_OTHER_IDEOLOGIES",
  can_master_build_for_us: "MODIFIER_CAN_MASTER_BUILD_FOR_US",
  cannot_use_abilities: "MODIFIER_CANNOT_USE_ABILITIES",
  crypto_department_enabled: "MODIFIER_CRYPTO_DEPARTMENT_ENABLED",
  no_compliance_gain: "MODIFIER_NO_COMPLIANCE_GAIN",
  nuclear_production: "MODIFIER_NUCLEAR_PRODUCTION",
  thermonuclear_production: "MODIFIER_THERMONUCLEAR_PRODUCTION",
};
/** `cannot_use_abilities = yes` is the same as `= 1`. */
export const canBeYes = (key: string): boolean => Object.hasOwn(YES_OR_NO, key);

/** Labels that have a place for the number themselves. */
const WHOLE_LINES: Record<string, string> = {
  command_cap_increase: "COMMAND_POWER_CAP_ADD_ADVISOR",
  female_random_army_leader_chance: "MODIFIER_FEMALE_ARMY_LEADER_CHANCE",
  female_random_scientist_chance: "MODIFIER_FEMALE_SCIENTIST_CHANCE",
  female_random_operative_chance: "MODIFIER_FEMALE_OPERATIVE_CHANCE",
  female_random_admiral_chance: "MODIFIER_FEMALE_ADMIRAL_CHANCE",
  female_random_country_leader_chance: "MODIFIER_FEMALE_COUNTRY_LEADER_CHANCE",
};

/** Modifiers there is one of for every building, unit, doctrine and so on:
 * "~" is what players call that one. */
const FAMILIES: readonly [RegExp, string, string][] = [
  [/^(.+)_track_mastery_gain_factor$/, "~ track mastery gain factor", "+=%"],
  [/^(.+)_mastery_gain_factor$/, "~ mastery gain", "+=%"],
  [/^(?:state_)?production_speed_(.+)_factor$/, "~ construction speed", "+=%"],
  [/^(?:state_)?production_cost_(?!max_)(.+)_factor$/, "~ construction cost", "-=%"],
  [/^(?:state_)?repair_speed_(.+)_factor$/, "~ repair speed", "+=%"],
  [/^production_cost_max_(.+)$/, "~ Max Cost", "Y"],
  [/^(?:state_)?(.+)_max_level_terrain_limit$/, "Maximum ~ level", "+="],
  [/^experience_gain_(.+)_combat_factor$/, "~ experience gain from combat", "+=%"],
  [/^experience_gain_(.+)_training_factor$/, "~ experience gain from training", "+=%"],
  [/^trait_(.+)_xp_gain_factor$/, "~ trait experience gain", "+=%"],
  [/^(?:unit_|module_)?(.+)_design_cost_factor$/, "~ design cost", "-=%"],
];

/** Less of these is better. */
const COSTLY = /(_cost|_cost_factor|_penalty|_tension|_tension_against|_consumption|_consumption_factor|_attrition|_risk|_time)$|^country_resource_cost_/;
const PERCENT = /(_factor|_mult|_penalty|_chance|_bonus)$|^(operation|target_sabotage)\w*_(cost|risk|outcome)$/;

/** `stability_factor_tt`, unless a mod has something else by that name. */
function lineFor(key: string, tip: Tooltip): string | undefined {
  const line = tip.world.defs.loc.raw(`${key}_tt`);
  return line !== undefined && /\$(RIGHT|VALUE|VAL)\b/.test(line) ? line : undefined;
}

/** A mod's own line with a place for the number: "Dockyard Output: +20%". */
function wholeLine(key: string, value: number, tip: Tooltip): string | undefined {
  for (const id of [`${key}_tt`, `modifier_${key}_tt`]) {
    const places = tip.world.defs.loc.raw(id)?.match(/\$(RIGHT|VALUE|VAL)\b/g);
    // Of a broken file two lines can have become one.
    const line = places?.length === 1 ? tip.line(id, { RIGHT: value, VALUE: value, VAL: value }) : undefined;
    if (line?.text && line.sure) return line.text;
  }
  return undefined;
}

/** Undefined: there are no words for it. Empty: nothing to show. */
function text(key: string, value: number, tip: Tooltip): string | undefined {
  const said = (id: string): string | undefined => {
    const line = tip.line(id, { VALUE: formatNumber(value, PERCENT.test(key) ? "+=%" : "+=") });
    return line?.text && line.sure ? line.text.replace(/\s*\(\s*\)/g, "").replace(/:\s*$/, "") : undefined;
  };
  if (WHOLE_LINES[key]) return said(WHOLE_LINES[key]);
  if (canBeYes(key)) {
    const label = said(YES_OR_NO[key]);
    // Less than nothing: an idea that had it makes way for one that hasn't.
    return label && (value > 0 ? label : `${label}: No`);
  }
  const [name, format] = OTHER_LABELS[key] ?? [];
  const label = name && said(name);
  // "More likely to …" is not what less of it means.
  if (label && !format) return value > 0 ? label : undefined;
  if (label) return `${label}: ${formatNumber(value, format)}`;
  // "Extra £water": the picture says of what.
  const resource = /^(?:country|state|temporary_state)_resource_(?!cost_)(.+)$/.exec(key)?.[1];
  if (resource && !tip.has(`${key}_tt`)) {
    const start = /£/.test(tip.world.defs.loc.raw(key) ?? "") ? said(key) : undefined;
    const thing = tip.world.defs.resources.get(resource) ?? tip.nameFor(resource, `PRODUCTION_MATERIALS_${resource.toUpperCase()}`, key);
    const before = !start || withoutIcons(start).trim() === thing ? iconsInFront(start ?? "") : `${start} `;
    return `${before}${thing}: ${formatNumber(value, "+=")}`;
  }
  const own = said(key) ?? said(`modifier_${key}`) ?? said(`MODIFIER_${key.toUpperCase()}`);
  // Some labels are a sentence: "We can't leave our faction right now."
  if (own && /[.!]$|\n/.test(own.replace(/§./g, ""))) return own;
  if (own) return `${own}: ${formatNumber(value, (COSTLY.test(key) ? "-=" : "+=") + (PERCENT.test(key) ? "%" : ""))}`;
  for (const [pattern, words, look] of FAMILIES) {
    const [, id] = pattern.exec(key) ?? [];
    if (id) return `${words.replace("~", `§Y${tip.nameFor(id, tip.knows?.nameKey(id) ?? id)}§!`)}: ${formatNumber(value, look)}`;
  }
  return undefined;
}

/** The label of a modifier with the icon the mod's text has in front of it. */
function withIcon(label: string, key: string, tip: Tooltip): string {
  if (iconsInFront(label)) return label;
  for (const name of labelKeys(key, tip.world.defs.loc)) {
    const icons = iconsInFront(tip.line(name)?.text ?? "");
    if (icons) return icons + label;
  }
  return label;
}

/** One whose number only the running game knows: "Stability: ?". */
export function openModifier(key: string, tip: Tooltip): string {
  const { loc } = tip.world.defs;
  const label = labelKeys(key.toLowerCase(), loc).map((name) => loc.get(name)).find((text) => text && !text.includes("$"));
  return `${label ? withoutIcons(label).replace(/:\s*$/, "").trim() : tip.nameFor(key)}: ?`;
}

/** `stability_factor = 0.05` as "Stability: +5%". Empty for what the game
 * doesn't show either: zero, and what is meant for the computer player. */
export function modifierText(key: string, value: number, tip: Tooltip): { text: string; sure: boolean } {
  const nothing = { text: "", sure: true };
  if (Math.abs(value) < 1e-9 || /^ai_/i.test(key)) return nothing;
  const { loc } = tip.world.defs;
  // Scripts don't care about capitals: MONTHLY_POPULATION, army_org_Factor.
  // Text files do, and there the game writes them small.
  const small = key.toLowerCase();
  const spellings = [...new Set(tip.has(`${key}_tt`) ? [key, small] : [small, key])];
  for (const id of spellings) {
    const [usual] = visibleEffects([[id, value]], loc);
    const line = lineFor(id, tip);
    // The tables above stand back where a text file has a line for it.
    const inTable = line === undefined && (Object.hasOwn(OTHER_LABELS, id) || canBeYes(id));
    // A line that doesn't borrow its label says better how the number looks.
    const borrows = usual && (line === undefined || /^\s*\$[A-Za-z0-9_]+\$:?\s*\$RIGHT\|/.test(line));
    const own = inTable || borrows ? undefined : wholeLine(id, value, tip);
    if (own) return { text: own, sure: true };
    if (usual && !inTable) {
      // "Food Gain per $OIL|H$" borrows a word that may be missing.
      // Millennium Dawn's texts leave out the names of some of the game's own.
      const known = usual.label === id ? (loc.get(OTHER_LABELS[id]?.[0] ?? "") ?? plainName(id)) : usual.label;
      const label = known.includes("$") ? tip.fill(known) : { text: known, sure: true };
      const share = line === undefined ? IN_PERCENT.get(id) : undefined;
      const shown = share ? formatNumber(value, share) : effectValue(usual);
      // Next to nothing is still more than nothing.
      const exact = /[1-9]/.test(shown) ? shown : effectValue({ ...usual, decimals: 4 });
      return { text: `${withIcon(label.text, id, tip)}: ${exact}`, sure: label.sure };
    }
    if (NOT_MODIFIERS.has(id)) return nothing;
    const other = text(id, value, tip);
    if (other !== undefined) return { text: other, sure: true };
  }
  return { text: `${plainName(key)}: ${formatNumber(value, "=")}`, sure: false };
}
