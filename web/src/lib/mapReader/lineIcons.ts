// A small picture in front of tooltip lines. Most come with the texts
// themselves ("£stability_texticon  Stability"). This finds one for the lines
// that have none: buildings and resources have pictures of their own, and a
// line called the same as a modifier with an icon gets that one.
import { asText, Block, type Value } from "./block.ts";
import type { Definitions } from "./definitions.ts";
import type { Lookups } from "./lookups.ts";
import { textIcon } from "./sprites.ts";
import type { TipLine } from "./tooltip.ts";

/** The first of these icons the mod has. */
function first(names: readonly string[], defs: Definitions): string {
  for (const name of names) {
    const icon = textIcon(name, defs);
    if (icon) return icon;
  }
  return "";
}

/** Every icon named in this file. No text of a mod may mention them, so the
 * mod library has to be told to keep them. */
export const OWN_ICONS = new Set<string>();

function words(names: string): string[] {
  const list = names.split(" ");
  for (const name of list) OWN_ICONS.add(name);
  return list;
}

const RESEARCH = words("research_bonus_texticon research_speed_texticon research_icon");
const INDUSTRY = words("industry_texticon civ_factory");
const CONSTRUCTION = words("construction_speed_texticon civ_factory");
const EXPERIENCE = words("experience_neutral_texticon neutral_experience");
const COMMANDER = words("army_level_texticon experience_neutral_texticon neutral_experience");
const AGENCY = words("operatives_spies_texticon counter_intelligence");
const WAR_SUPPORT = words("war_support_modifiericons_texticon war_support_texticon war_support_icon");
const ATTACK = words("attack_texticon in_combat");
const DEFENCE = words("defence_texticon fort_texticon");

/** What a modifier is about, by the first pattern its name fits → the icons
 * to choose from, those of the "modifier icons" mods before the game's own. */
const MODIFIERS: readonly [RegExp, readonly string[]][] = [
  // Whose name says one thing and means another.
  [/^consumer_goods/, words("consumer_goods_texticon")],
  [/^out_of_power|power_impact/, words("out_of_power_texticon energy_texticon")],
  [/^energy_gain/, words("energy_texticon")],
  [/energy/, words("energy_consumption_texticon energy_texticon")],
  [/^embargo_threshold/, words("world_tension_embargo_texticon embargo_cost_texticon")],
  [/^embargo/, words("embargo_cost_texticon")],
  [/^guarantee/, words("guarantee_cost_texticon")],
  [/wargoal|war_goal|declare_war/, words("war_goal_texticon")],
  [/^generate_.*tension|tension/, words("world_tension_texticon")],
  [/special_forces.*(contribution|_cap)|^special_forces_cap/, words("specops_max_texticon specops_texticon")],
  [/supply_consumption/, words("supply_consumption_texticon supply_texticon")],
  [/^(specialization|sp|special_project)_/, RESEARCH],
  [/special_forces/, words("specops_texticon")],
  [/^(military_industrial_organization|mio)_/, INDUSTRY],
  [/research|^license_tech/, words("research_speed_texticon research_icon")],
  [/mastery|doctrine/, words("doctrine_mastery neutral_doctrine_cost_texticon")],
  [/spirit_category/, words("pol_idea")],
  [/^planning_skill/, words("army_level_planning_texticon army_level_texticon")],
  [/^logistics_skill/, words("army_level_logistics_texticon army_level_texticon")],
  [/^attack_skill/, words("army_level_attack_texticon army_level_texticon")],
  [/^defense_skill/, words("army_level_defence_texticon army_level_texticon")],
  [/^maneuvering_skill/, words("army_level_maneuver_texticon army_level_texticon")],
  [/^coordination_skill/, words("army_level_coordination_texticon army_level_texticon")],
  [/medal/, words("medal_texticon")],
  [/^tactic|preferred_tactic/, words("tactics_texticon")],
  [/_design_cost/, words("tank_design_cost_texticon production_cost")],
  // Politics.
  [/^stability|_stability/, words("stability_texticon")],
  [/^war_support|_war_support/, WAR_SUPPORT],
  [/political_power/, words("political_power_texticon pol_power")],
  [/command_power|command_cap/, words("command_power_texticon command_power")],
  [/compliance/, words("compliance_texticon")],
  [/^resistance|garrison/, words("political_violence_texticon pol_violence")],
  [/autonomy_manpower|manpower|conscription|recruitable|monthly_population/, words("manpower_texticon")],
  [/autonomy/, words("autonomy_texticon")],
  [/annex_subject|master_build|_subject|_overlord|_master/, words("puppet_texticon autonomy_texticon")],
  [/^(democratic|communism|fascism|neutrality)_(drift|acceptance)|popularity/, words("boost_popularity_texticon")],
  [/drift_defence/, words("drift_defence_texticon")],
  [/opinion/, words("improve_relations_texticon")],
  [/trade|min_export/, words("trade_texticon resources_to_market_icon")],
  [/^faction_/, words("faction_initiative_texticon")],
  [/surrender/, words("surrender_texticon")],
  [/agency|operative|intel|crypto|decryption|encryption/, AGENCY],
  // Industry.
  [/dockyard/, words("dockyard_output_texticon dockyard_texticon nav_dockyard_texticon")],
  [/production_factory_(max|start)|efficiency_cap/, words("prod_eff_cap")],
  [/^production_factory|line_change/, words("prod_eff")],
  [/^industrial_capacity|industry_free|^industry/, words("factory_output_texticon mil_factory")],
  [/^cic_construction_boost|construction|production_speed|repair_speed/, CONSTRUCTION],
  [/^conversion|equipment_conversion/, words("equipment_conversion_texticon mil_factory")],
  [/equipment|license|production_cost/, words("production_cost")],
  [/fuel/, words("fuel_texticon")],
  [/resources/, words("resources_texticon")],
  [/convoy/, words("convoy_texticon")],
  [/supply|supplies/, words("supply_texticon")],
  // Forces.
  [/bunker|fort/, words("fort_texticon")],
  [/redeployment/, words("railways_texticon train_texticon")],
  [/invasion/, words("naval_invasion_texticon")],
  [/planning/, words("planning_max_texticon planning_trait_texticon")],
  [/experience|_xp_|^max_training|training/, EXPERIENCE],
  [/attrition/, words("attrition_texticon")],
  [/_org$|_org_|organi[sz]ation|morale/, words("organization_texticon")],
  [/dig_in|entrench/, words("dig_in_texticon")],
  [/breakthrough/, words("breakthrough_texticon attack_texticon in_combat")],
  [/attack|damage|strike|bombing/, ATTACK],
  [/defen[cs]e|defend|armor/, DEFENCE],
  [/speed/, words("movement_texticon")],
];

/** Effects that give or take something you can count, and those of war. */
const EFFECTS: Readonly<Record<string, readonly string[]>> = {
  add_stability: words("stability_texticon"),
  set_stability: words("stability_texticon"),
  add_war_support: WAR_SUPPORT,
  set_war_support: WAR_SUPPORT,
  add_political_power: words("political_power_texticon pol_power"),
  set_political_power: words("political_power_texticon pol_power"),
  add_command_power: words("command_power_texticon command_power"),
  add_manpower: words("manpower_texticon"),
  army_experience: words("army_experience"),
  navy_experience: words("navy_experience"),
  air_experience: words("air_experience"),
  add_fuel: words("fuel_texticon"),
  set_fuel: words("fuel_texticon"),
  set_fuel_ratio: words("fuel_texticon"),
  add_threat: words("world_tension_texticon"),
  add_named_threat: words("world_tension_texticon"),
  add_autonomy_ratio: words("autonomy_texticon"),
  add_autonomy_score: words("autonomy_texticon"),
  add_legitimacy: words("legitimacy"),
  add_power_balance_value: words("power_balance_texticon"),
  add_faction_initiative: words("faction_initiative_texticon"),
  add_opinion_modifier: words("improve_relations_texticon"),
  reverse_add_opinion_modifier: words("improve_relations_texticon"),
  add_popularity: words("boost_popularity_texticon"),
  add_compliance: words("compliance_texticon"),
  add_resistance: words("political_violence_texticon pol_violence"),
  add_resistance_target: words("political_violence_texticon pol_violence"),
  add_victory_points: words("victory_points"),
  add_extra_state_shared_building_slots: words("slot_texticon industry_texticon"),
  build_railway: words("railways_texticon"),
  build_supply_node: words("supply_hub_texticon"),
  create_supply_node: words("supply_hub_texticon"),
  add_research_slot: words("research_icon"),
  add_tech_bonus: RESEARCH,
  add_doctrine_cost_reduction: words("neutral_doctrine_cost_texticon doctrine_mastery"),
  add_mastery: words("doctrine_mastery"),
  add_daily_mastery: words("doctrine_mastery"),
  add_mastery_bonus: words("doctrine_mastery"),
  set_technology: words("tech_mod"),
  add_breakthrough_points: RESEARCH,
  add_breakthrough_progress: RESEARCH,
  add_mio_funds: INDUSTRY,
  add_mio_funds_gain_factor: INDUSTRY,
  add_mio_size: INDUSTRY,
  add_mio_task_capacity: INDUSTRY,
  add_mio_research_bonus: INDUSTRY,
  add_mio_size_up_requirement_factor: INDUSTRY,
  add_mio_design_team_assign_cost: INDUSTRY,
  add_mio_design_team_change_cost: INDUSTRY,
  add_mio_industrial_manufacturer_assign_cost: INDUSTRY,
  create_intelligence_agency: AGENCY,
  upgrade_intelligence_agency: AGENCY,
  add_intel: words("civilian_intel_texticon counter_intelligence"),
  add_decryption: words("decryption_texticon crypto_defense"),
  gain_xp: EXPERIENCE,
  add_skill_level: COMMANDER,
  add_attack: words("army_level_attack_texticon attack_texticon"),
  add_defense: words("army_level_defence_texticon defence_texticon"),
  add_planning: words("army_level_planning_texticon"),
  add_logistics: words("army_level_logistics_texticon"),
  add_maneuver: words("army_level_maneuver_texticon"),
  add_coordination: words("army_level_coordination_texticon"),
  add_ace: words("ace_generation_texticon air_experience"),
  add_days_mission_timeout: words("time_texticon"),
  add_days_remove: words("time_texticon"),
  reduce_focus_completion_cost: words("time_texticon"),
  create_wargoal: words("war_goal_texticon"),
  declare_war_on: words("war_goal_texticon"),
  give_guarantee: words("guarantee_cost_texticon"),
  send_embargo: words("embargo_cost_texticon"),
};

/** Equipment by what its id says it is; the rest is what soldiers carry. */
const EQUIPMENT: readonly [RegExp, readonly string[]][] = [
  [/convoy/, words("convoy_texticon")],
  [/train/, words("train_texticon")],
  [/anti_air/, words("unit_anti_air_icon_small")],
  [/anti_tank/, words("unit_anti_tank_icon_small")],
  [/artillery/, words("unit_artillery_icon_small")],
  [/motorized|truck/, words("unit_motorized_icon_small")],
  [/mechanized/, words("unit_mechanized_icon_small")],
  [/airframe|plane|fighter|bomber|cas_|interceptor/, words("unit_fighter_icon_small")],
  [/tank|armor/, words("unit_medium_armor_icon_small")],
  // Each of these has the letters of its class on it, such as "DD".
  [/submarine/, words("ship_submarine_icon_small")],
  [/carrier/, words("ship_carrier_icon_small")],
  [/super_heavy|sh_battleship/, words("ship_sh_battleship_icon_small ship_battleship_icon_small")],
  [/battle_?cruiser/, words("ship_battle_cruiser_icon_small")],
  [/heavy_cruiser/, words("ship_heavy_cruiser_icon_small")],
  [/light_cruiser/, words("ship_light_cruiser_icon_small")],
  [/ship_hull_heavy|dreadnought|battleship/, words("ship_battleship_icon_small")],
  [/ship_hull_light|destroyer/, words("ship_destroyer_icon_small")],
  // A cruiser hull becomes a light or a heavy one: a ship without letters.
  [/ship|cruiser/, words("ship_transport_icon_small")],
  [/^(infantry|support|manpower|equipment|garrison)/, words("infantry_equipment_texticon mil_factory")],
];
/** What lines written by hand are about when no modifier is called so. */
const LABELS: readonly [RegExp, readonly string[]][] = [
  [/research (speed|time)/, words("research_speed_texticon research_icon")],
  [/special projects? (speed|progress)$/, RESEARCH],
  [/political power/, words("political_power_texticon pol_power")],
  [/command power/, words("command_power_texticon command_power")],
  [/stability/, words("stability_texticon")],
  [/war support/, WAR_SUPPORT],
  [/recruitable population|manpower/, words("manpower_texticon")],
  [/^daily .* support$/, words("boost_popularity_texticon")],
  [/construction speed/, CONSTRUCTION],
  [/\battack( factor)?$/, ATTACK],
  [/\bdefen[cs]e( factor)?$/, DEFENCE],
  [/\borganization$/, words("organization_texticon")],
  [/recovery rate$/, words("army_morale_texticon organization_texticon")],
  [/^(movement|(division )?speed)$/, words("movement_texticon")],
  [/^resource (extraction|gain)/, words("resources_texticon")],
  [/autonomy|independence$/, words("autonomy_texticon")],
];
const GIVES_EQUIPMENT: ReadonlySet<string> = new Set(["add_equipment_to_stockpile", "add_equipment_production", "send_equipment"]);

const RESOURCE = /^(?:(?:temporary_)?state|country)_resource_(?:cost_)?(\w+)$|^local_resources_(\w+)_factor$/;
const BUILDING = /^(?:state_)?(?:production_speed|repair_speed|production_cost(?:_max)?)_(\w+?)(?:_factor)?$|^(?:state_)?(\w+)_max_level_terrain_limit$/;

export class LineIcons {
  private readonly defs: Definitions;
  private readonly look: Lookups;
  private labels: Map<string, string> | null = null;

  constructor(defs: Definitions, look: Lookups) {
    this.defs = defs;
    this.look = look;
  }

  /** The picture of a building: its place in the strip of the state window. */
  building(id: string | undefined): string {
    if (!id) return "";
    const all = [...this.look.buildings.values()];
    const own = this.look.buildings.get(id);
    // `tags = dam_building`: any of that kind, if they all look the same.
    const kind = own ? [own] : all.filter((block) => block.block("tags")?.items().includes(id));
    const frames = new Set(kind.map((block) => block.number("icon_frame")));
    const [frame] = frames;
    if (!frame || frames.size > 1) return "";
    // Dams have the factory's place there, landmarks all the same one. They
    // are drawn with a picture of their own.
    const drawn = all.filter((block) => block.number("icon_frame") === frame).length > 1 ? kind[0].text("special_icon") : undefined;
    return (drawn && textIcon(`${drawn}|1`, this.defs)) || textIcon(`buildings_strip|${frame}`, this.defs);
  }

  resource(id: string | undefined): string {
    const frame = this.look.resourceFrames.get(id ?? "");
    return frame ? textIcon(`resources_strip|${frame}`, this.defs) : "";
  }

  modifier(key: string): string {
    const id = key.toLowerCase();
    const [, resource, local] = RESOURCE.exec(id) ?? [];
    const [, built, limited] = BUILDING.exec(id) ?? [];
    const own = this.resource(resource ?? local) || this.building(built ?? limited);
    if (own) return own;
    for (const [pattern, names] of MODIFIERS) {
      const icon = pattern.test(id) ? first(names, this.defs) : "";
      if (icon) return icon;
    }
    return "";
  }

  effect(kind: string, value: Value): string {
    if (Object.hasOwn(EFFECTS, kind)) return first(EFFECTS[kind], this.defs);
    if (!(value instanceof Block)) return "";
    if (kind === "add_resource" || kind === "modify_building_resources") return this.resource(value.text("type") ?? value.text("resource"));
    if (kind === "construct_building_in_random_province") return this.building([...value.entries()][0]?.[0] ?? undefined);
    if (/^(add_building_construction|set_building_level|remove_building|damage_building|add_offsite_building)$/.test(kind)) {
      return this.building(value.text("type") ?? value.text("building") ?? value.text("tags"));
    }
    if (!GIVES_EQUIPMENT.has(kind)) return "";
    const type = (value.text("type") ?? asText(value.block("equipment")?.get("type")) ?? "").toLowerCase();
    return first(EQUIPMENT.find(([pattern]) => pattern.test(type))?.[1] ?? [], this.defs);
  }

  /** "Stability: +5%", "Stability +5%" or "+5% Stability", written by hand:
   * the icon of the modifier that is called so. */
  private label(text: string): string {
    const line = simple(text);
    // "Mountain: Attack: +5%"
    const name = (/(?:^|: )([^:\n]+):\s*[+-]?[\d.]/.exec(line) ?? /^([^:\n\d]+) [+-][\d.]+%?[.,]?$/.exec(line) ?? /^[+-][\d.]+%? ([^:\n\d]+?)\.?$/.exec(line))?.[1];
    if (!name) return "";
    return this.known().get(name) || first(LABELS.find(([pattern]) => pattern.test(name))?.[1] ?? [], this.defs);
  }

  /** What each modifier, and each text with an icon in front, calls the
   * thing → its icon. */
  private known(): Map<string, string> {
    if (this.labels) return this.labels;
    const [modifiers, plain, others] = [new Map<string, string>(), new Map<string, string>(), new Map<string, string>()];
    for (const [key, raw] of this.defs.loc.entries()) {
      const modifier = /^modifier_(\w+)$/i.exec(key)?.[1];
      // "Infantry" of the mastery texts is a kind of unit, not a bonus.
      if (!modifier && (!raw.includes("£") || /^mastery_converter_/i.test(key))) continue;
      const [, written, label] = /^\s*(?:£([A-Za-z0-9_|]+)£?\s+)?([^£\\\n]+)$/.exec(raw) ?? [];
      // "Attack: $VALUE|+=%$" is called "Attack".
      const name = label && simple(label.replace(/\$[^$]*\$.*$/, ""));
      const icon = name && (written ? textIcon(written, this.defs) : modifier ? this.modifier(modifier) : "");
      if (!icon) continue;
      const group = !modifier ? others : written ? modifiers : plain;
      if (!group.has(name)) group.set(name, icon);
    }
    return (this.labels = new Map([...plain, ...others, ...modifiers]));
  }

  /** The same line with this icon in front, unless it has one. */
  static put(line: TipLine, icon: string): TipLine {
    return icon && !line.text.includes("£{") ? { ...line, text: line.text.replace(/^(?:-\s+)?/, (dash) => `${dash}${icon} `) } : line;
  }

  /** Finished lines, those written by hand with the icon of their label. */
  dress(lines: readonly TipLine[]): TipLine[] {
    return lines.map((line) => (line.text.includes("£{") ? line : LineIcons.put(line, this.label(line.text))));
  }
}

/** Without colors, dashes and what stands at the end. */
const simple = (text: string): string => text.replace(/§./g, "").replace(/^[\s-]+/, "").replace(/[:\s]+$/, "").trim().toLowerCase();

