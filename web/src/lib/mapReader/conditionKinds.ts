// The sentence for each kind of condition, in the game's own words where it
// has them (localisation/english/triggers_l_english.yml). Every kind has one
// for "is" and one for "is not"; a NOT around it asks for the second.
import { asNumber, asText, Block, type Value } from "./block.ts";
import type { Answer } from "./conditions.ts";
import { collectionName, readable } from "./conditionScopes.ts";
import { plainName } from "./definitions.ts";
import { country, either, fill, named, number, part, state, thisCountry, thisState, type Get, type Places } from "./effectParts.ts";
import { SCRIPT_EFFECTS } from "./effectsInScript.ts";
import { equipmentName, traitName } from "./ideaWords.ts";
import { formatNumber, listOf, paint, toLines, type Fillings, type TipLine } from "./tooltip.ts";
import type { Here, Kind, Words } from "./words.ts";

const flipped = (here: Here): Here => ({ ...here, not: !here.not });
const deeper = (here: Here): Here => ({ ...here, not: false, any: false, depth: here.depth + 1 });

/** One of the game's sentences by its key, or one of our own: those have spaces. */
const sentenceOf = (text: string, fillings: Fillings, here: Here, words: Words) =>
  words.tip.line(text, fillings, here.scope, here.prev) ?? (text.includes(" ") ? words.tip.fill(text, fillings, here.scope, here.prev) : undefined);

// ---- Yes or no ----

/** `key = yes`, or `key = X` for a thing. `no` is null where the game has no
 * sentence for the opposite, or a wrong one. */
const fact = (yes: string, no: string | null, places: Places = {}): Kind => (value, here, words) => {
  const fillings = fill(places, value, here, words);
  if (!fillings) return null;
  const say = (text: string) => sentenceOf(text, fillings, here, words);
  return words.either(say(yes), no === null ? undefined : say(no), asText(value) === "no" ? flipped(here) : here);
};

/** For sentences whose keys only differ in a NOT_ after the start. */
const plain = (start: string, rest: string, places?: Places): Kind => fact(`${start}_${rest}`, `${start}_NOT_${rest}`, places);

const COUNTRY = country("target", "tag", "country");
const about = (yes: string, no: string | null, place = "COUNTRY"): Kind => fact(yes, no, { [place]: COUNTRY });
const anywhere = (yes: string, no: string | null, place = "STATE"): Kind => fact(yes, no, { [place]: state("state", "id") });

/** The country or state spoken of. */
const spokenOf: Get = either(thisCountry, thisState);
const speaker: Get = (_value, here, words) => words.tip.scopeName(here.scope) ?? "That person";

/** Characters by their id; older mods write a leader's name instead. */
const person = (...fields: string[]): Get => (value, here, words) => {
  const id = asText(part(value, fields));
  if (id === undefined) return undefined;
  if (id === "yes" || id === "no") return speaker(value, here, words);
  const scope = words.scopeOf(id, here);
  if (scope.kind === "character") return scope.name ?? undefined;
  return words.tip.line(id)?.text ?? (id.includes("_") ? undefined : id);
};
const trait = (...fields: string[]): Get => (value, _here, words) => {
  const id = asText(part(value, fields));
  return id && traitName(id, words);
};
const equipment = (...fields: string[]): Get => (value, _here, words) => {
  const id = asText(part(value, fields));
  return id && equipmentName(id, words);
};
/** What a license is for: a whole family of equipment, or one kind of it. */
const licensed: Get = (value, here, words) =>
  equipment("archetype")(value instanceof Block ? value : new Block(), here, words) ??
  equipment("type")((value instanceof Block && value.block("equipment")) || new Block(), here, words);
/** A game text with the id inside its key. */
const keyed = (start: string, ...fields: string[]): Get => (value, _here, words) => words.tip.line(start + asText(part(value, fields)))?.text;
/** The game writes it aluminium, the site aluminum. */
const resourceName = (id: string, words: Words): string | undefined => words.tip.world.defs.resources.get(id === "aluminium" ? "aluminum" : id);
const resource: Get = (value, _here, words) => {
  const id = asText(part(value, ["resource"])) ?? "";
  // Not all of it counts: the game leaves that out of its sentence.
  const only = value instanceof Block ? ["extracted", "buildings", "only_imported"].filter((key) => value.text(key) === "yes").map((key) => key.replace(/_/g, " ")) : [];
  const name = resourceName(id, words);
  return name && only.length > 0 ? `${name} (${only.join(", ")})` : name;
};
const ideology: Get = (value, _here, words) => {
  const id = asText(value) ?? "";
  const { ideologies } = words.tip.world.defs;
  return (ideologies.get(id) ?? ideologies.get(id.toLowerCase()))?.name ?? (words.look.ideologyOf.has(id) ? words.tip.nameFor(id) : undefined);
};

/** "Steel in Alsace", or all there is in the state. */
const rightsTo: Get = (value, here, words) => {
  if (!(value instanceof Block)) return undefined;
  const names = listOf(value.get("resources") ?? "").map((id) => resourceName(id, words) ?? "");
  const place = either(state("state"), thisState)(value, here, words);
  return place === undefined || names.includes("") ? undefined : `${names.join(", ") || "all resources"} in ${place}`;
};
/** A modifier can be about a country or a state: which one belongs to it. */
const dynamicModifier: Get = (value, here, words) => {
  const name = named("modifier")(value, here, words);
  if (!(value instanceof Block) || value.get("scope") === undefined) return name;
  const about = either(country("scope"), state("scope"))(value, here, words);
  return about && `${name} (${about})`;
};
/** `political_advisor` and the like are lines of the game too. */
const slotName = (...fields: string[]): Get => (value, _here, words) => {
  const id = asText(part(value, fields));
  return id && words.tip.nameFor(id);
};

const FACTS: Record<string, Kind> = {
  // The country itself
  has_war: fact("TRIGGER_HAS_WAR", "TRIGGER_HAS_NOT_WAR"),
  has_war_with_major: plain("TRIGGER_HAS", "WAR_WITH_MAJOR"),
  has_offensive_war: plain("TRIGGER_HAS", "OFFENSIVE_WAR"),
  has_defensive_war: plain("TRIGGER_HAS", "DEFENSIVE_WAR"),
  has_civil_war: plain("TRIGGER_IS", "IN_CIVIL_WAR"),
  is_in_faction: plain("TRIGGER_IS", "IN_FACTION"),
  is_faction_leader: plain("TRIGGER_IS", "FACTION_LEADER"),
  is_major: plain("TRIGGER_IS", "MAJOR"),
  is_puppet: plain("TRIGGER_IS", "PUPPET", { COUNTRY: thisCountry }),
  is_subject: plain("TRIGGER_IS", "SUBJECT", { COUNTRY: thisCountry }),
  has_capitulated: plain("TRIGGER_HAS", "CAPITULATED"),
  has_elections: plain("TRIGGER_HAS", "ELECTIONS"),
  exists: fact("TRIGGER_EXISTS", "TRIGGER_DOES_NOT_EXIST"),
  is_ai: plain("TRIGGER_IS", "AI", { COUNTRY: thisCountry }),
  is_spymaster: plain("TRIGGER_IS", "SPYMASTER"),
  has_intelligence_agency: plain("TRIGGER_HAS", "CREATED_AGENCY"),
  has_attache: plain("TRIGGER_HAS", "ATTACHE"),
  has_any_license: plain("TRIGGER_HAS", "ANY_LICENSE"),
  has_any_power_balance: plain("TRIGGER_HAS", "ANY_POWER_BALANCE"),
  is_government_in_exile: fact("TRIGGER_IS_GOVERNMENT_IN_EXILE", "TRIGGER_NOT_IS_GOVERNMENT_IN_EXILE"),
  is_in_peace_conference: plain("TRIGGER_IS", "IN_PEACE_CONFERENCE"),
  is_staging_coup: plain("TRIGGER_IS", "STAGING_COUP"),
  is_target_of_coup: plain("TRIGGER_IS", "TARGET_OF_COUP"),
  is_ironman: plain("TRIGGER_IS", "IRONMAN"),
  is_historical_focus_on: fact("Historical AI focuses are on", "Historical AI focuses are off"),
  is_tutorial: fact("Plays the tutorial", "Does not play the tutorial"),
  is_dynamic_country: fact("Is a country that only came into being during the game", "Is not a country that only came into being during the game"),
  is_female: (value, here, words, key) => plain("TRIGGER_IS", here.scope.kind === "country" ? "FEMALE_LEADER_COUNTRY" : "FEMALE_LEADER_ARMY")(value, here, words, key),
  always: fact("TRIGGER_ALWAYS_TRUE", "TRIGGER_ALWAYS_FALSE"),
  has_dlc: fact("Plays with $DLC|H$", "Plays without $DLC|H$", { DLC: (value) => asText(value) }),
  // About another country
  country_exists: about("TRIGGER_COUNTRY_EXISTS", "TRIGGER_COUNTRY_DOES_NOT_EXIST"),
  tag: about("TRIGGER_COUNTRY_IS", "TRIGGER_COUNTRY_IS_NOT", "NAME"),
  original_tag: about("ORIGINAL_TAG_IS", "ORIGINAL_TAG_IS_NOT"),
  civilwar_target: about("CIVILWAR_TARGET_IS", "CIVILWAR_TARGET_IS_NOT"),
  is_subject_of: about("TRIGGER_IS_SUBJECT_OF", "TRIGGER_IS_NOT_SUBJECT_OF", "MASTER"),
  is_puppet_of: about("TRIGGER_IS_PUPPET_OF", "TRIGGER_IS_NOT_PUPPET_OF", "MASTER"),
  has_subject: about("TRIGGER_HAS_SUBJECT", "TRIGGER_HAS_NOT_SUBJECT", "SUBJECT"),
  has_war_with: about("TRIGGER_HAS_WAR_WITH", "TRIGGER_HAS_NOT_WAR_WITH"),
  has_offensive_war_with: about("TRIGGER_HAS_OFFENSIVE_WAR_WITH", null),
  has_defensive_war_with: about("TRIGGER_HAS_DEFENSIVE_WAR_WITH", null),
  has_war_together_with: about("TRIGGER_HAS_WAR_TOGETHER_WITH", "TRIGGER_HAS_NOT_WAR_TOGETHER_WITH"),
  has_truce_with: about("TRIGGER_HAS_TRUCE_WITH", "TRIGGER_HAS_NOT_TRUCE_WITH"),
  is_ally_with: about("TRIGGER_IS_FRIEND", "TRIGGER_IS_NOT_FRIEND", "OTHER"),
  is_in_faction_with: about("TRIGGER_IS_IN_FACTION_WITH", "TRIGGER_IS_NOT_IN_FACTION_WITH"),
  is_guaranteed_by: about("TRIGGER_IS_GUARANTEED_BY", "TRIGGER_IS_NOT_GUARANTEED_BY"),
  has_guaranteed: about("TRIGGER_HAS_GUARANTEED", "TRIGGER_HAS_NOT_GUARANTEED"),
  has_military_access_to: about("TRIGGER_HAS_MILITARY_ACCESS_TO", "TRIGGER_HAS_NOT_MILITARY_ACCESS_TO"),
  gives_military_access_to: about("TRIGGER_GIVES_MILITARY_ACCESS_TO", "TRIGGER_GIVES_NOT_MILITARY_ACCESS_TO"),
  has_non_aggression_pact_with: about("TRIGGER_HAS_NAP_WITH", "TRIGGER_HAS_NOT_NAP_WITH"),
  is_neighbor_of: about("TRIGGER_IS_NEIGHBOR_OF", "TRIGGER_IS_NOT_NEIGHBOR_OF"),
  // Unlike the one before, only what it owns counts, not what it controls.
  is_owner_neighbor_of: about("Owns states that border $COUNTRY|H$", "Does not own states that border $COUNTRY|H$"),
  can_declare_war_on: about("TRIGGER_CAN_DECLARE_WAR_ON", "TRIGGER_NOT_CAN_DECLARE_WAR_ON"),
  is_justifying_wargoal_against: about("TRIGGER_IS_JUSTIFYING_WARGOAL_AGAINST", "TRIGGER_IS_NOT_JUSTIFYING_WARGOAL_AGAINST"),
  is_embargoed_by: about("TRIGGER_IS_EMBARGOED_BY", "TRIGGER_IS_NOT_EMBARGOED_BY"),
  is_embargoing: about("TRIGGER_IS_EMBARGOING", "TRIGGER_IS_NOT_EMBARGOING"),
  has_attache_from: about("TRIGGER_HAS_ATTACHE_FROM", "TRIGGER_HAS_NOT_ATTACHE_FROM"),
  has_market_access_with: about("TRIGGER_HAS_MARKET_ACCESS_WITH", "TRIGGER_HAS_NOT_MARKET_ACCESS_WITH"),
  is_licensing_to: plain("TRIGGER_IS", "LICENSING_TO", { EQUIPMENT: licensed, COUNTRY }),
  is_licensing_any_to: plain("TRIGGER_IS", "LICENSING_ANY_TO", { COUNTRY }),
  is_decrypting: plain("TRIGGER_IS", "DECRYPTING", { COUNTRY }),
  is_fully_decrypted: plain("TRIGGER_IS", "FULLY_DECRYPTED", { COUNTRY }),
  is_on_same_continent_as: plain("TRIGGER_IS", "SAME_CONTINENT_AS", { COUNTRY: either(COUNTRY, state()) }),
  is_exiled_in: about("TRIGGER_IS_EXILED_IN", "TRIGGER_IS_NOT_EXILED_IN", "HOST"),
  is_hosting_exile: about("TRIGGER_IS_HOSTING_EXILE", "TRIGGER_NOT_IS_HOSTING_EXILE", "EXILE"),
  any_claim: fact("TRIGGER_ANY_CLAIM", "TRIGGER_NOT_ANY_CLAIM", { COUNTRY: either(COUNTRY, thisCountry) }),
  has_border_war_with: plain("TRIGGER_HAS", "BORDER_WAR_WITH", { NAME1: spokenOf, NAME2: either(COUNTRY, state()) }),
  has_border_war: plain("TRIGGER_HAS", "ANY_BORDER_WAR", { NAME: spokenOf }),
  has_annex_war_goal: fact("TRIGGER_HAVE_ANNEX_WAR_GOAL", "TRIGGER_NOT_HAVE_ANNEX_WAR_GOAL", { COUNTRY: thisCountry, ENEMY: COUNTRY }),
  has_volunteers_in: about("TRIGGER_HAS_VOLUNTEERS_IN_TARGET", "TRIGGER_HAS_NO_VOLUNTEERS_IN_TARGET"),
  // About a state
  owns_state: anywhere("TRIGGER_OWNS_STATE", "TRIGGER_NOT_OWNS_STATE"),
  controls_state: anywhere("TRIGGER_CONTROLS_STATE", "TRIGGER_NOT_CONTROLS_STATE"),
  has_full_control_of_state: anywhere("TRIGGER_FULL_CONTROLS_STATE", "TRIGGER_NOT_FULL_CONTROLS_STATE"),
  state: anywhere("TRIGGER_STATE_ID", "TRIGGER_STATE_ID_NOT", "NAME"),
  region: fact("TRIGGER_STRAT_REGION_ID", "TRIGGER_STRAT_REGION_ID_NOT", { NAME: keyed("STRATEGICREGION_") }),
  is_owned_by: about("TRIGGER_IS_OWNED_BY", "TRIGGER_IS_NOT_OWNED_BY"),
  is_controlled_by: about("TRIGGER_IS_CONTROLLED_BY", "TRIGGER_IS_NOT_CONTROLLED_BY"),
  is_owned_and_controlled_by: about("TRIGGER_IS_OWNED_AND_CONTROLLED_BY", "TRIGGER_IS_NOT_OWNED_AND_CONTROLLED_BY"),
  is_fully_controlled_by: about("TRIGGER_FULLY_CONTROLLED_BY", "TRIGGER_NOT_FULLY_CONTROLLED_BY"),
  is_core_of: about("TRIGGER_STATE_CORE_OF_COUNTRY", "TRIGGER_STATE_NOT_CORE_OF_COUNTRY"),
  is_claimed_by: about("TRIGGER_STATE_CLAIMED_BY_COUNTRY", "TRIGGER_STATE_NOT_CLAIMED_BY_COUNTRY"),
  occupied_country_tag: about("TRIGGER_HAS_WAR_OCCUPIED_TAG_IS", "TRIGGER_HAS_NOT_OCCUPIED_TAG_IS_NOT"),
  is_coastal: plain("TRIGGER_IS", "COASTAL"),
  is_capital: plain("TRIGGER_IS", "CAPITAL"),
  impassable: plain("TRIGGER_IS", "IMPASSABLE"),
  is_demilitarized_zone: plain("TRIGGER_IS", "DEMILITARIZED", { STATE: thisState }),
  is_border_conflict: plain("TRIGGER_IS", "BORDER_CONFLICT", { STATE: thisState }),
  is_in_home_area: fact("TRIGGER_IS_IN_HOME_AREA", null),
  is_one_state_island: fact("TRIGGER_IS_ONE_STATE_ISLAND", "TRIGGER_IS_ONE_NOT_STATE_ISLAND"),
  is_island_state: fact("Consists of small islands only", "Does not consist of small islands only"),
  has_resistance: plain("TRIGGER_HAS", "RESISTANCE"),
  has_active_resistance: plain("TRIGGER_HAS", "ACTIVE_RESISTANCE"),
  has_damaged_buildings: fact("TRIGGER_HAS_DAMAGED_BUILDINGS", "TRIGGER_HAS_NO_DAMAGED_BUILDINGS"),
  has_state_category: plain("TRIGGER_HAS", "STATE_CATEGORY", { CATEGORY: named() }),
  is_on_continent: plain("TRIGGER_IS", "ON_CONTINENT", { CONTINENT: named() }),
  // Things a country has
  has_completed_focus: plain("TRIGGER_HAS", "COMPLETED_FOCUS", { FOCUS: named() }),
  has_focus_tree: plain("TRIGGER_HAS", "FOCUS_TREE", { TREE: named() }),
  has_tech: plain("TRIGGER_HAS", "TECH", { TECH: named() }),
  can_research: fact("TRIGGER_CAN_RESEARCH", "TRIGGER_CAN_NOT_RESEARCH", { TECH: named() }),
  is_researching_technology: plain("TRIGGER_IS", "RESEARCHING_TECHNOLOGY", { TECHNOLOGY: named() }),
  has_decision: plain("TRIGGER_HAS", "DECISION", { DECISION: named() }),
  has_active_mission: plain("TRIGGER_HAS", "ACTIVE_MISSION", { MISSION: named() }),
  has_autonomy_state: plain("TRIGGER_HAS", "AUTONOMY_STATE", { NAME: named() }),
  has_dynamic_modifier: plain("TRIGGER_HAS", "DYMAMIC_MODIFIER", { NAME: dynamicModifier }),
  has_opinion_modifier: plain("TRIGGER_HAS", "OPINION_MODIFIER", { OPINION: named("modifier") }),
  has_relation_modifier: plain("TRIGGER_HAS", "RELATION_MODIFIER", { MODIFIER: named("modifier"), COUNTRY }),
  has_idea_with_trait: plain("TRIGGER_HAS", "IDEA_WITH_TRAIT", { TRAIT: trait() }),
  has_power_balance: plain("TRIGGER_HAS", "POWER_BALANCE", { POWER_BALANCE: named("id") }),
  has_power_balance_modifier: plain("TRIGGER_HAS", "POWER_BALANCE_MODIFIER", { POWER_BALANCE: named("id"), MODIFIER: named("modifier") }),
  is_power_balance_side_active: fact("TRIGGER_POWER_BALANCE_SIDE_ACTIVE", "TRIGGER_POWER_BALANCE_SIDE_NOT_ACTIVE", {
    POWER_BALANCE: named("id"), SIDE: named("side"),
  }),
  is_special_project_completed: plain("TRIGGER_IS", "SPECIAL_PROJECT_COMPLETED", { PROJECT: named() }),
  is_special_project_being_researched: plain("TRIGGER_IS", "SPECIAL_PROJECT_BEING_RESEARCHED", { PROJECT: named() }),
  has_facility_specialization: fact("Has a facility for $NAME|H$", "Does not have a facility for $NAME|H$", { NAME: named() }),
  has_design_based_on: plain("TRIGGER_HAS", "DESIGN_BASED_ON", { ARCHETYPE: equipment() }),
  has_template: plain("TRIGGER_HAS", "TEMPLATE", { TEMPLATE: (value) => asText(value) }),
  has_template_containing_unit: plain("TRIGGER_HAS", "TEMPLATE_CONTAINING_UNIT", { UNIT: named() }),
  has_license: plain("TRIGGER_HAS", "LICENSE_FROM", { EQUIPMENT: licensed, COUNTRY: country("from") }),
  has_tech_bonus: plain("TRIGGER_HAS", "TECH_BONUS", { TECH: named("technology", "category") }),
  is_in_tech_sharing_group: plain("TRIGGER_IS", "IN_TECHNOLOGY_SHARING_GROUP", { GROUPNAME: named() }),
  has_done_agency_upgrade: plain("TRIGGER_HAS", "COMPLETED_AGENCY_UPGRADE", { UPGRADE: named() }),
  has_doctrine: fact("Has the doctrine $NAME|H$", "Does not have the doctrine $NAME|H$", { NAME: named() }),
  has_subdoctrine_in_track: plain("TRACK_HAS", "SUBDOCTRINE_TRIGGER", { NAME: named() }),
  has_any_grand_doctrine: plain("TRACK_HAS", "GRAND_DOCTRINE_TRIGGER", { FOLDER_NAME: named() }),
  has_completed_track: fact("TRACK_COMPLETED_TRIGGER", "TRACK_NOT_COMPLETED_TRIGGER", { NAME: named() }),
  has_mastery: plain("HAS", "MASTERY_TRIGGER", { AMOUNT: number("amount"), TRACK: named("track") }),
  has_mastery_level: plain("HAS", "MASTERY_LEVEL_TRIGGER", { NUMBER: number("amount"), SUBDOCTRINE: named("sub_doctrine") }),
  has_faction_template: plain("TRIGGER_HAS", "FACTION_TEMPLATE", { COUNTRY: thisCountry, FACTION: named() }),
  has_faction_goal: plain("TRIGGER_HAS", "FACTION_GOAL", { COUNTRY_OR_FACTION: thisCountry, GOAL: named() }),
  has_completed_faction_goal: plain("TRIGGER_HAS", "COMPLETED_FACTION_GOAL", { COUNTRY_OR_FACTION: thisCountry, GOAL: named() }),
  has_active_faction_rule: plain("TRIGGER_HAS", "ACTIVE_FACTION_RULE", { COUNTRY_OR_FACTION: thisCountry, RULE: named() }),
  has_rule: plain("TRIGGER_HAS", "RULE", {
    RULE: (value, _here, words) => { const rule = asText(value); return rule && words.tip.nameFor(rule, rule.toUpperCase()); },
  }),
  occupation_law: fact("TRIGGER_OCCUPATION_LAW", "TRIGGER_OCCUPATION_LAW_NOT", { MODIFIER: named() }),
  has_occupation_modifier: plain("TRIGGER_HAS", "OCCUPATION_MODIFIER", { MODIFIER: named() }),
  can_construct_building: fact("CAN_CONSTRUCT_BUILDING_IN_STATE", "NOT_CAN_CONSTRUCT_BUILDING_IN_STATE", { BUILDING: named("building"), STATE: thisState }),
  can_build_railway: fact("A railway can be built from $START|H$ to $GOAL|H$", "No railway can be built from $START|H$ to $GOAL|H$", {
    START: state("start_state"), GOAL: state("target_state"),
  }),
  has_railway_connection: fact("TRIGGER_HAS_RAILWAY_CONNECTION", null, { START: state("start_state"), GOAL: state("target_state") }),
  has_railway_level: fact("TRIGGER_HAS_RAILWAY_LEVEL", null, { LEVEL: number("level"), STATE: either(state("state"), thisState) }),
  has_event_target: plain("TRIGGER_HAS", "EVENT_TARGET", { NAME: (value) => readable(asText(value) ?? "") ?? undefined }),
  has_resources_rights: plain("TRIGGER_HAS", "RESOURCES_RIGHT", { COUNTRY: either(country("receiver"), thisCountry), RESOURCES: rightsTo }),
  has_advisor_role: plain("TRIGGER_HAS", "CHARACTER_SLOT", { CHARACTER: speaker, SLOT: slotName() }),
  advisor_can_be_fired: fact("$NAME|Y$ can be fired", "$NAME|Y$ cannot be fired", { NAME: speaker }),
  // People
  has_character: fact("TRIGGER_HAS_CHARACTER", "TRIGGER_NOT_HAS_CHARACTER", { NAME: person() }),
  is_character: fact("TRIGGER_IS_CHARACTER", "TRIGGER_NOT_IS_CHARACTER", { INPUTNAME: person() }),
  is_country_leader: plain("TRIGGER_IS", "COUNTRY_LEADER", { NAME: speaker }),
  can_be_country_leader: fact("TRIGGER_CAN_BE_COUNTRY_LEADER", "TRIGGER_CANT_BE_COUNTRY_LEADER", { NAME: person() }),
  has_trait: plain("TRIGGER_HAS", "TRAIT", { NAME: trait() }),
  // The game's sentence for the opposite says the same as this one.
  has_country_leader_with_trait: fact("TRIGGER_HAS_COUNTRY_LEADER_TRAIT", null, { TRAIT: trait() }),
  has_ideology: plain("TRIGGER_HAS", "IDEOLOGY", { NAME: speaker, IDEOLOGY: ideology }),
  has_ideology_group: plain("TRIGGER_HAS", "IDEOLOGY_GROUP", { NAME: speaker, IDEOLOGY: ideology }),
  has_country_leader_ideology: plain("TRIGGER_LEADER_HAS", "IDEOLOGY", { NAME: () => "The country leader", IDEOLOGY: ideology }),
  ...Object.fromEntries(
    ["advisor", "hired_as_advisor", "political_advisor", "theorist", "army_chief", "navy_chief", "air_chief", "high_command", "unit_leader",
      "army_leader", "corps_commander", "navy_leader", "operative", "leading_army", "leading_army_group", "exile_leader"]
      .map((role) => [`is_${role}`, plain("TRIGGER_IS", role.toUpperCase())]),
  ),
  is_field_marshal: plain("TRIGGER_IS", "FIELD_MARSHALL"),
  is_assigned: fact("TRIGGER_IS_ASSIGNED_ARMY_OR_NAVY", "TRIGGER_NOT_IS_ASSIGNED_ARMY_OR_NAVY"),
  is_general_captured: fact("TRIGGER_GENERAL_CAPTURED", "TRIGGER_GENERAL_NOT_CAPTURED"),
  has_any_captured_general: fact("TRIGGER_ANY_GENERAL_CAPTURED", "TRIGGER_NO_GENERAL_CAPTURED"),
  has_any_general_captured_by: about("TRIGGER_HAS_GENERAL_CAPTURED_BY", "TRIGGER_HAS_NOT_GENERAL_CAPTURED_BY"),
  // Divisions
  is_unit_template_reserves: plain("TRIGGER_UNIT_IS", "RESERVES"),
  division_has_battalion_in_template: plain("TRIGGER_UNIT_HAS", "BATTALION_TEMPLATE", { TYPE: named() }),
  division_has_majority_template: plain("TRIGGER_UNIT_HAS", "TEMPLATE_MAJORITY", { TYPE: named() }),
  // Military industrial organizations
  has_military_industrial_organization: fact("TRIGGER_MIO_HAS_ORGANIZATION", "TRIGGER_MIO_NOT_HAS_ORGANIZATION", { NAME: named() }),
  is_military_industrial_organization: fact("TRIGGER_MIO_IS_MIO", "TRIGGER_MIO_NOT_IS_MIO", { NAME: named() }),
  has_mio_trait: fact("TRIGGER_MIO_HAS_TRAIT", "TRIGGER_MIO_NOT_HAS_TRAIT", { TRAIT: named("trait") }),
  is_mio_trait_available: fact("TRIGGER_MIO_IS_TRAIT_AVAILABLE", "TRIGGER_MIO_NOT_IS_TRAIT_AVAILABLE", { TRAIT: named("trait") }),
  is_mio_trait_completed: fact("TRIGGER_MIO_IS_TRAIT_COMPLETED", "TRIGGER_MIO_NOT_IS_TRAIT_COMPLETED", { TRAIT: named("trait") }),
  is_mio_assigned_to_task: fact("TRIGGER_MIO_IS_ASSIGNED", "TRIGGER_MIO_NOT_IS_ASSIGNED"),
  is_mio_available: fact("TRIGGER_MIO_IS_AVAILABLE", "TRIGGER_MIO_IS_NOT_AVAILABLE"),
  is_mio_visible: fact("TRIGGER_MIO_IS_VISIBLE", "TRIGGER_MIO_IS_NOT_VISIBLE"),
  ...Object.fromEntries(["policy", "policy_active", "research_category", "equipment_type"].map((kind) => [`has_mio_${kind}`, plain("TRIGGER_MIO_HAS", kind.toUpperCase(), { NAME: named() })])),
};

// ---- How much ----

type Sign = "<" | "<=" | ">" | ">=" | "=" | "!=";
const OPPOSITE: Record<Sign, Sign> = { "<": ">=", "<=": ">", ">": "<=", ">=": "<", "=": "!=", "!=": "=" };
const COMPARED: Partial<Record<Sign, string>> = { ">": "TRIGGER_MORE_THAN", "<": "TRIGGER_LESS_THAN", ">=": "TRIGGER_AT_LEAST", "<=": "TRIGGER_AT_MOST" };

interface Comparison {
  sign: Sign;
  size: number;
}

/** `>0.5`, already turned around inside a NOT. */
function compared(value: Value | undefined, here: Here, words: Words): Comparison | null {
  const [, sign = "=", word = ""] = /^([<>]=?)?(.+)$/.exec(asText(value) ?? "") ?? [];
  const size = words.memory.number(word, here.scope, here.prev);
  return size === undefined ? null : { sign: here.not ? OPPOSITE[sign as Sign] : (sign as Sign), size };
}

/** What a pair of sentences says exactly: more or less than a number, at
 * least or at most, or at least and less than. */
type Bounds = "more/less" | "least/most" | "least/less";

interface Amount {
  /** Where the comparison stands when it isn't `key > 5`. */
  field?: string;
  places?: Places;
  bounds?: Bounds;
  /** Counted in whole ones: more than 4 is at least 5. */
  whole?: boolean;
  /** It can be less than nothing, such as an opinion. */
  signed?: boolean;
  scale?: number;
}

/** So that "at least" and "more than" stay true with the number they get. */
function fitted({ sign, size }: Comparison, bounds: Bounds, whole: boolean): { over: boolean; size: number } | null {
  if (sign === "=" || sign === "!=") {
    // None, or any at all.
    if (!whole || size !== 0) return null;
    return fitted({ sign: sign === "=" ? "<" : ">", size: sign === "=" ? 1 : 0 }, bounds, whole);
  }
  const over = sign.startsWith(">");
  const includes = over ? bounds !== "more/less" : bounds === "least/most";
  if (!whole || includes === sign.endsWith("=")) return { over, size };
  if (includes) return { over, size: over ? Math.floor(size) + 1 : Math.ceil(size) - 1 };
  return { over, size: over ? Math.ceil(size) - 1 : Math.floor(size) + 1 };
}

/** `size > 5 size < 9`: each its own condition. */
function each(value: Block, field: string, here: Here, words: Words, key: string): TipLine[] {
  const parts = new Block();
  for (const one of value.all(field)) {
    const part = new Block();
    for (const [name, other] of value.entries()) if (name !== field) part.push(name, other);
    part.push(field, one);
    parts.push(key, part);
  }
  return words.list(parts, false, here);
}

/** The game has one sentence for more and one for less. */
const amount = (over: string, under: string, place: string, { field, places = {}, bounds = "more/less", whole = false, signed = false, scale = 1 }: Amount = {}): Kind =>
  (value, here, words, key) => {
    if (field && value instanceof Block && value.all(field).length > 1) return each(value, field, here, words, key);
    const comparison = compared(field ? part(value, [field]) : value, here, words);
    const fillings = fill(places, value, here, words);
    const said = comparison && fitted(comparison, bounds, whole);
    // Fewer than none: nothing to say that makes sense.
    if (!said || !fillings || (whole && !signed && said.size < 0)) return null;
    const line = sentenceOf(said.over ? over : under, { ...fillings, [place]: said.size * scale }, here, words);
    return line ? toLines(line, here.depth) : null;
  };

const LEAST_MOST = { bounds: "least/most", whole: true } as const;
const counted = (name: string, place = "NUMBER"): Kind => amount(`TRIGGER_${name}_MORE_THAN`, `TRIGGER_${name}_LESS_THAN`, place, { whole: true });
const atLeast = (name: string, place = "AMOUNT", more: Amount = {}): Kind =>
  amount(`TRIGGER_${name}_AT_LEAST`, `TRIGGER_${name}_AT_MOST`, place, { ...LEAST_MOST, ...more });

/** "More than 50% Stability". `unit`: a share of one, a number out of a
 * hundred, or neither. */
const measured = (type: string, unit: "share" | "percent" | "number" = "number", { field, places = {}, scale = 1 }: Amount = {}): Kind =>
  (value, here, words, key) => {
    if (field && value instanceof Block && value.all(field).length > 1) return each(value, field, here, words, key);
    const comparison = compared(field ? part(value, [field]) : value, here, words);
    const fillings = fill(places, value, here, words);
    const name = fillings && sentenceOf(type, fillings, here, words);
    if (!comparison || !name) return null;
    const { sign } = comparison;
    const size = comparison.size * scale;
    const word = COMPARED[sign] ? words.tip.line(COMPARED[sign]!)?.text : sign === "=" ? "Exactly" : "Not exactly";
    const shown = unit === "share" ? formatNumber(size, "%") : unit === "percent" ? formatNumber(size, "%%") : formatNumber(size);
    return words.say("TRIGGER_HAS_COMPARISON_AMOUNT_TYPE", { COMPARISON: word, AMOUNT: shown, TYPE: name.text }, here);
  };

/** Of one kind when the block names one, or of any. */
const ofType = (name: string, places: Places, fields: readonly string[]): Kind => {
  const [any, one] = [atLeast(name, "AMOUNT", { field: "size" }), atLeast(`${name}_OF_TYPE`, "AMOUNT", { field: "size", places })];
  return (value, here, words, key) => (part(value instanceof Block ? value : new Block(), fields) === undefined ? any : one)(value, here, words, key);
};

/** Divisions, ships and planes go by the name of their kind or their type. */
const UNIT_FIELDS = ["unit", "type", "archetype"] as const;
const unitName = either(...UNIT_FIELDS.map((field) => named(field)));

/** Divisions in a state or ships in its ports, of one kind or of any. */
const standing = (things: "DIVISIONS" | "SHIPS", place: string): Kind => (value, here, words, key) => {
  const oneKind = value instanceof Block && part(value, UNIT_FIELDS) !== undefined;
  const what = oneKind ? `${things}_OF_TYPE` : things;
  const places: Places = { [place]: state("state"), ...(oneKind && { TYPE: unitName }) };
  return amount(`TRIGGER_AT_LEAST_${what}_IN_STATE`, `TRIGGER_AT_MOST_${what}_IN_STATE`, "AMOUNT", { ...LEAST_MOST, field: "size", places })(value, here, words, key);
};

/** Compared in percent with another country, or with all we fight. */
const ratio = (name: string, against?: string): Kind =>
  amount(`TRIGGER_${name}_MORE_THAN`, `TRIGGER_${name}_LESS_THAN`, "VALUE", { field: "ratio", places: against ? { [against]: COUNTRY } : {} });

const AMOUNTS: Record<string, Kind> = {
  has_stability: measured("STABILITY_TRIGGER", "share"),
  has_war_support: measured("WAR_SUPPORT_TRIGGER", "share"),
  has_political_power: amount("TRIGGER_HAS_POLITICAL_POWER_MORE_THAN", "TRIGGER_HAS_POLITICAL_POWER_LESS_THAN", "NUMBER"),
  command_power: measured("TRIGGER_COMMAND_POWER"),
  has_army_experience: measured("ARMY_EXPERIENCE"),
  has_navy_experience: measured("NAVY_EXPERIENCE"),
  has_air_experience: measured("AIR_EXPERIENCE"),
  threat: amount("TRIGGER_MORE_THAN_X_THREAT", "TRIGGER_LESS_THAN_X_THREAT", "THREAT"),
  has_added_tension_amount: amount("TRIGGER_MORE_THAN_X_THREAT_ADDED", "TRIGGER_LESS_THAN_X_THREAT_ADDED", "THREAT", { scale: 0.01 }),
  surrender_progress: amount("TRIGGER_MORE_THAN_X_SURRENDER_PROGRESS", "TRIGGER_LESS_THAN_X_SURRENDER_PROGRESS", "PERCENTAGE"),
  has_legitimacy: measured("TRIGGER_LEGITIMACY", "percent"),
  compliance: measured("TRIGGER_COMPLIANCE", "percent"),
  resistance: measured("TRIGGER_RESISTANCE", "percent"),
  resistance_target: measured("TRIGGER_RESISTANCE_TARGET", "percent"),
  core_compliance: measured("TRIGGER_CORE_COMPLIANCE", "percent", { field: "value", places: { OCCUPPIED: country("occupied_country_tag") } }),
  core_resistance: measured("TRIGGER_CORE_RESISTANCE", "percent", { field: "value", places: { OCCUPPIED: country("occupied_country_tag") } }),
  num_of_factories: counted("NUM_OF_TOTAL_FACTORIES"),
  num_of_controlled_factories: counted("NUM_OF_TOTAL_CONTROLLED_FACTORIES"),
  num_of_owned_factories: counted("NUM_OF_TOTAL_OWNED_FACTORIES"),
  num_of_civilian_factories: counted("NUM_OF_CIVILIAN_FACTORIES"),
  num_of_military_factories: counted("NUM_OF_MILITARY_FACTORIES"),
  num_of_naval_factories: counted("NUM_OF_NAVAL_FACTORIES"),
  num_of_available_civilian_factories: counted("NUM_OF_AVAILABLE_CIVILIAN_FACTORIES"),
  num_of_available_military_factories: counted("NUM_OF_AVAILABLE_MILITARY_FACTORIES"),
  num_of_available_naval_factories: counted("NUM_OF_AVAILABLE_NAVAL_FACTORIES"),
  num_of_civilian_factories_available_for_projects: counted("NUM_OF_CIVILIAN_FACTORIES_FOR_TRIGGERS"),
  num_of_controlled_states: counted("NUM_OF_CONTROLLED_STATES"),
  num_of_supply_nodes: counted("NUM_OF_TOTAL_SUPPLYNODES"),
  num_of_nukes: counted("NUM_OF_NUKES"),
  num_subjects: amount("TRIGGER_MORE_THAN_X_SUBJECTS", "TRIGGER_LESS_THAN_X_SUBJECTS", "COUNT", { whole: true }),
  num_occupied_states: amount("TRIGGER_MORE_THAN_X_OCCUPIED_STATES", "TRIGGER_LESS_THAN_X_OCCUPIED_STATES", "COUNT", { whole: true }),
  num_faction_members: amount("TRIGGER_FACTION_HAS_AT_LEAST_MEMBERS", "TRIGGER_FACTION_HAS_LESS_MEMBERS", "AMOUNT", { bounds: "least/less", whole: true }),
  num_tech_sharing_groups: counted("HAS_TECH_GROUPS", "AMOUNT"),
  num_divisions: measured("TRIGGER_DIVISIONS"),
  num_researched_technologies: measured("researched technologies"),
  amount_research_slots: measured("TRIGGER_RESEARCH_SLOTS_PLURAL"),
  original_research_slots: amount("TRIGGER_MORE_THAN_ORIGINAL_RESEARCH_SLOTS", "TRIGGER_LESS_THAN_ORIGINAL_RESEARCH_SLOTS", "VALUE", { whole: true }),
  agency_upgrade_number: measured("TRIGGER_AGENCY_UPGRADE_NUMBER"),
  fuel_ratio: measured("fuel in stock", "share"),
  faction_influence_ratio: measured("faction influence", "share"),
  faction_manifest_fulfillment: amount("FACTION_MANIFEST_FULFILLMENT_MORE_THAN", "FACTION_MANIFEST_FULFILLMENT_LESS_THAN", "VALUE"),
  has_manpower: counted("HAS_MANPOWER"),
  casualties: amount("CASUALTIES_GREATER_THEN", "CASUALTIES_LESS_THEN", "VALUE", { whole: true }),
  casualties_k: amount("CASUALTIES_GREATER_THEN", "CASUALTIES_LESS_THEN", "VALUE", { scale: 1000 }),
  casualties_inflicted_by: measured("TRIGGER_CASUALTIES_INFLICTED_BY", "number", { field: "thousands", scale: 1000, places: { OPPONENT: country("opponent") } }),
  has_army_size: ofType("HAS_ARMY_SIZE", { TYPE: unitName }, UNIT_FIELDS),
  has_army_manpower: ofType("HAS_ARMY_MANPOWER", { TYPE: unitName }, UNIT_FIELDS),
  has_navy_size: ofType("HAS_NAVY_SIZE", { TYPE: unitName }, UNIT_FIELDS),
  has_deployed_air_force_size: ofType("HAS_DEPLOYED_AIR_FORCE_SIZE", { TYPE: unitName }, UNIT_FIELDS),
  divisions_in_state: standing("DIVISIONS", "STATE"),
  ships_in_state_ports: standing("SHIPS", "AREA"),
  divisions_in_border_state: amount("TRIGGER_AT_LEAST_DIVISIONS_IN_STATE_AGAINST", "TRIGGER_AT_MOST_DIVISIONS_IN_STATE_AGAINST", "AMOUNT", {
    ...LEAST_MOST, field: "size", places: { STATE: state("state"), STATE_2: state("border_state") },
  }),
  // Which states these are the game doesn't say either.
  num_divisions_in_states: amount("TRIGGER_MORE_THAN_NUM_DIVISIONS_IN_STATES", "TRIGGER_LESS_THAN_NUM_DIVISIONS_IN_STATES", "NUM", { field: "count", whole: true }),
  longest_war_length: amount("TRIGGER_MORE_THAN_X_WAR_LENGTH", "TRIGGER_LESS_THAN_X_WAR_LENGTH", "MONTHS", { whole: true }),
  days_since_capitulated: measured("TRIGGER_NUM_DAYS_SINCE_COUNTRY_CAPITULATED"),
  energy_ratio: measured("TRIGGER_ENERGY_RATIO", "share"),
  land_doctrine_level: atLeast("HAS_LAND_DOCTRINE_LEVEL", "VALUE"),
  has_volunteers_amount_from: amount("TRIGGER_HAS_VOLUNTEERS_MORE_THAN", "TRIGGER_HAS_VOLUNTEERS_LESS_THAN", "VALUE", {
    field: "count", places: { COUNTRY2: COUNTRY }, bounds: "least/less", whole: true,
  }),
  war_length_with: amount("TRIGGER_HAS_WAR_LENGTH_WITH_MORE_THAN", "TRIGGER_HAS_WAR_LENGTH_WITH_LESS_THAN", "VALUE", {
    field: "months", places: { COUNTRY2: COUNTRY }, bounds: "least/less", whole: true,
  }),
  has_opinion: atLeast("HAS_OPINION", "VALUE", { field: "value", places: { COUNTRY }, signed: true }),
  strength_ratio: ratio("STRENGTH_RATIO", "COUNTRY2"),
  fighting_army_strength_ratio: ratio("FIGHTING_ARMY_STRENGTH_RATIO", "COUNTRY2"),
  naval_strength_ratio: measured("TRIGGER_COMPARE_NAVIES", "share", { field: "ratio", places: { NAME: COUNTRY } }),
  alliance_strength_ratio: ratio("ALLIANCE_STRENGTH_RATIO"),
  alliance_naval_strength_ratio: ratio("ALLIANCE_NAVAL_STRENGTH_RATIO"),
  enemies_strength_ratio: ratio("ENEMIES_STRENGTH_RATIO"),
  enemies_naval_strength_ratio: ratio("ENEMIES_NAVAL_STRENGTH_RATIO"),
  ic_ratio: ratio("IC_RATIO", "COUNTRY"),
  has_mio_size: measured("TRIGGER_MIO_CURRENT_SIZE"),
  has_mio_number_of_completed_traits: measured("TRIGGER_MIO_CURRENT_NUMBER_OF_COMPLETED_TRAITS"),
  skill: amount("TRIGGER_SKILL_LEVEL_MORE_THAN", "TRIGGER_SKILL_LEVEL_LESS_THAN", "VALUE", { whole: true }),
  ...Object.fromEntries(
    ["attack", "defense", "planning", "logistics", "maneuvering", "coordination"].map((skill) => [`${skill}_skill_level`, measured(`${skill} skill`)]),
  ),
  has_scientist_level: measured("levels in $SPECIALIZATION|H$", "number", { field: "level", places: { SPECIALIZATION: named("specialization") } }),
  unit_strength: measured("TRIGGER_UNIT_STRENGTH", "share"),
  unit_organization: measured("TRIGGER_UNIT_ORGANIZATION", "share"),
  non_damaged_building_level: amount("TRIGGER_AT_LEAST_X_BUILDINGS", "TRIGGER_AT_MOST_X_BUILDINGS", "AMOUNT", {
    ...LEAST_MOST, field: "level", places: { BUILDING: (value, _here, words) => `undamaged ${buildingName(asText(part(value, ["building"])) ?? "", words)}` },
  }),
  state_population: amount("TRIGGER_MORE_THAN_X_POPULATION", "TRIGGER_LESS_THAN_X_POPULATION", "POPULATION"),
  state_population_k: amount("TRIGGER_MORE_THAN_X_POPULATION", "TRIGGER_LESS_THAN_X_POPULATION", "POPULATION", { scale: 1000 }),
  any_war_score: atLeast("HAS_ANY_WAR_SCORE", "VALUE", { whole: false }),
  network_strength: (value, here, words, key) => {
    const [target, place] = value instanceof Block ? [value.get("target"), value.get("state")] : [];
    const type = target && place ? "TRIGGER_NETWORK_STRENGTH_IN_STATE_CONTROLLED_BY" : place ? "TRIGGER_NETWORK_STRENGTH_IN_STATE" : "TRIGGER_NETWORK_STRENGTH";
    const places: Places = { ...(target && { COUNTRY: country("target") }), ...(place && { STATE: state("state") }) };
    return measured(type, "percent", { field: "value", places })(value, here, words, key);
  },
  network_national_coverage: measured("TRIGGER_NETWORK_NATIONAL_COVERAGE", "percent", { field: "value", places: { COUNTRY } }),
  compare_autonomy_progress_ratio: amount("TRIGGER_AUTONOMY_STATE_RATIO_GREATER_THAN", "TRIGGER_AUTONOMY_STATE_RATIO_LESS_THAN", "VALUE"),
  focus_progress: (value, here, words, key) => {
    const places: Places = { FOCUS: named("focus") };
    const progress = compared(part(value, ["progress"]), here, words);
    // "Less than 0%" is what the game's sentence would come to.
    if (progress?.sign === "<=" && progress.size === 0) return fact("Has not begun $FOCUS|H$", null, places)(value, { ...here, not: false }, words, key);
    return amount("TRIGGER_HAS_PROGRESSED_FOCUS", "TRIGGER_HAS_NOT_PROGRESSED_FOCUS", "PROGRESS", { field: "progress", places })(value, here, words, key);
  },
  has_resources_in_country: amount("TRIGGER_AT_LEAST_RESOURCES_IN_COUNTRY", "TRIGGER_AT_MOST_RESOURCES_IN_COUNTRY", "AMOUNT", {
    ...LEAST_MOST, field: "amount", places: { RESOURCE: resource, COUNTRY: thisCountry },
  }),
  has_resources_amount: amount("TRIGGER_AT_LEAST_RESOURCES_IN_STATE", "TRIGGER_AT_MOST_RESOURCES_IN_STATE", "AMOUNT", {
    ...LEAST_MOST, field: "amount", places: { RESOURCE: resource, STATE: either(state("state"), thisState) },
  }),
  has_resources_in_collection: measured("$RESOURCE|H$ in $COLLECTION$", "number", {
    field: "amount", places: { RESOURCE: resource, COLLECTION: (value, here, words) => collectionName(part(value, ["collection"]), here, words) ?? undefined },
  }),
  // The one comparison that counts the number itself in, whatever its sign.
  collection_size: (value, here, words, key) => {
    if (!(value instanceof Block) || value.all("value").length > 1) return null;
    const inclusive = new Block();
    for (const [name, part] of value.entries()) inclusive.push(name, name === "value" ? (asText(part) ?? "").replace(/^([<>])(?!=)/, "$1=") : part);
    const name: Get = (block) => collectionName(part(block, ["input", "collection"]), here, words) ?? undefined;
    return measured("in $COLLECTION|H$", "number", { field: "value", places: { COLLECTION: name } })(inclusive, here, words, key);
  },
  amount_taken_ideas: (value, here, words, key) => {
    const groups = ["categories", "slots"].flatMap((field) => listOf((value instanceof Block && value.get(field)) || new Block()));
    const type = groups.length === 0 ? "TRIGGER_IDEAS_SELECTED" : "TRIGGER_IDEAS_SELECTED_IN_CAT_GROUP";
    const names = groups.map((group) => words.tip.nameFor(group)).join(", ");
    return measured(type, "number", { field: "amount", places: { CAT_GROUP: () => names } })(value, here, words, key);
  },
};

/** A building in the state, or a resource. */
const thingCount = (kind: "BUILDINGS" | "RESOURCES", place: string, name: string): Kind =>
  amount(`TRIGGER_AT_LEAST_X_${kind}`, `TRIGGER_AT_MOST_X_${kind}`, "AMOUNT", { ...LEAST_MOST, places: { [place]: () => name } });

const buildingName = (id: string, words: Words): string => words.tip.nameFor(id, `${id}_plural`);

/** How popular an ideology is: `fascism > 0.3`. */
const popularity = (name: string): Kind =>
  amount("TRIGGER_MORE_THAN_X_SUPPORT_FOR_PARTY", "TRIGGER_LESS_THAN_X_SUPPORT_FOR_PARTY", "PERCENTAGE", { places: { PARTY: () => name } });

// ---- Everything that needs more than a sentence ----

/** `>1936.1.1` as players write it. */
function dateText(text: string, words: Words): string | undefined {
  const [, year, month, day] = /^(\d+)\.(\d+)\.(\d+)/.exec(text) ?? [];
  const name = MONTHS[Number(month) - 1];
  return name && `${Number(day)} ${words.tip.line(name)?.text ?? name}, ${year}`;
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const dated = (after: string, before: string, same?: string): Kind => (value, here, words) => {
  const [, sign = "=", text] = /^([<>]=?)?(.+)$/.exec(asText(value) ?? "") ?? [];
  const date = text && dateText(text, words);
  if (!date) return null;
  const turned = here.not ? OPPOSITE[sign as Sign] : (sign as Sign);
  const key = turned.startsWith(">") ? after : turned.startsWith("<") ? before : turned === "=" ? same : undefined;
  return key === undefined ? null : words.say(key, { DATE: date }, here);
};

/** A text of the mod's own takes the place of what is inside. */
const customTooltip: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const say = (key: Value | undefined, ending?: string) => (key === undefined ? undefined : words.tip.bound(key, here.scope, here.prev, ending));
  const yes = say(value.get("tooltip"));
  // Without its line, or with one that only counts days nobody knows, the
  // conditions themselves are the better answer.
  if (!yes || (!yes.sure && ONLY_COUNTS.test(yes.text.replace(/§./g, "")))) return words.list(value, false, here, TOOLTIP_KEYS);
  if (!here.not) return toLines(yes, here.depth, true);
  const no = say(value.get("not_tooltip")) ?? say(value.get("tooltip"), "_NOT");
  // "No member is at war" around conditions that say who may not be: the mod
  // wrote what must be the case, and not its opposite.
  if (!no && NEGATIVE_TEXT.test(yes.text) && !hasNegation(value)) return toLines(yes, here.depth, true);
  return words.either(yes, no, here);
};
const TOOLTIP_KEYS: ReadonlySet<string> = new Set(["tooltip", "not_tooltip"]);
const ONLY_COUNTS = /^current\b[^.:\n]*(:\s*\??)?$/i;
const NEGATIVE_TEXT = /\b(not|no|never|none|without|cannot)\b|n't\b/i;
const hasNegation = (block: Block): boolean =>
  [...block.entries()].some(([key, value]) => /^not$/i.test(key ?? "") || (value instanceof Block ? hasNegation(value) : /^(no$|<)/.test(asText(value) ?? "")));

/** Flags are the mod's own notes. Many have a line saying what they stand
 * for; of the others only the name can tell, when it is made of words. */
const flag: Kind = (value, here, words) => {
  const block = value instanceof Block ? value : null;
  const id = block ? block.text("flag") : asText(value);
  if (!id) return null;
  const [name, whom] = id.split("@", 2);
  const said = words.tip.line(id, {}, here.scope, here.prev) ?? words.tip.line(name, {}, here.scope, here.prev);
  const guessed = said ? null : readable(name);
  if (!said && guessed === null) {
    // One the focus itself sets only keeps it from picking a state twice.
    const picked = (not: string) => ({ text: `Was ${not}picked before`, sure: true });
    return words.memory.marked.has(id) ? words.either(picked(""), picked("not "), here) : null;
  }
  const who = whom && words.tip.scopeName(words.scopeOf(whom, here));
  const main = said?.text ?? `Marked as ${paint(guessed!, "Y")}`;
  const more = block ? flagLimits(block, here, words) : [];
  if (more === null) return null;
  const text = [who && !said ? `${main} (${who})` : main, ...more].join(" ").trim();
  return text === "" ? [] : words.either({ text, sure: said?.sure ?? true }, undefined, here);
};

/** When a flag was set, and to what. */
function flagLimits(block: Block, here: Here, words: Words): string[] | null {
  const found: string[] = [];
  const add = (line: TipLine[] | null) => (line ? found.push(...line.map(({ text }) => text)) : null);
  const straight = { ...here, not: false };
  for (const [key, value] of block.entries()) {
    const kind = key?.toLowerCase();
    if (kind === "flag" || kind === undefined) continue;
    const said =
      kind === "days" ? amount("TRIGGER_FLAG_SET_MORE_THAN_DAYS", "TRIGGER_FLAG_SET_LESS_THAN_DAYS", "DAYS")(value, straight, words, kind)
      : kind === "date" ? dated("TRIGGER_FLAG_SET_DATE_AFTER", "TRIGGER_FLAG_SET_DATE_BEFORE")(value, straight, words, kind)
      : kind === "value" ? flagValue(value, straight, words, kind)
      : null;
    if (add(said) === null) return null;
  }
  return found;
}
const flagValue: Kind = (value, here, words, key) =>
  compared(value, here, words)?.sign === "="
    ? words.say("TRIGGER_FLAG_SET_VALUE_EQUALS", { VALUE: compared(value, here, words)!.size }, here)
    : amount("TRIGGER_FLAG_SET_VALUE_MORE_THAN", "TRIGGER_FLAG_SET_VALUE_LESS_THAN", "VALUE", { whole: true })(value, here, words, key);

/** National spirits, laws and advisors each have a sentence of their own. */
const hasIdea: Kind = (value, here, words) => {
  const id = asText(value) ?? "";
  const { tip, look } = words;
  const idea = tip.world.defs.ideas.get(id);
  const advisor = look.advisors.get(id);
  const name = idea ? tip.nameFor(id, idea.block.text("name") ?? id) : advisor ? tip.nameFor(id, look.characters.get(advisor.character.toLowerCase())?.text("name") ?? id) : tip.has(id) ? tip.nameFor(id) : undefined;
  if (name === undefined) return null;
  const category = (idea?.category ?? advisor?.role.text("slot") ?? "").toUpperCase();
  const kind = tip.has(`TRIGGER_HAS_IDEA_${category}`) ? category : "FALLBACK";
  return plain("TRIGGER_HAS", `IDEA_${kind}`, { IDEA: () => name })(value, here, words, "has_idea");
};

const hasGovernment: Kind = (value, here, words, key) => {
  const known = ideology(value, here, words) !== undefined;
  return (known ? plain("TRIGGER_HAS", "IDEOLOGY2", { IDEOLOGY: ideology }) : about("Has the same government as $COUNTRY|H$", "Does not have the same government as $COUNTRY|H$"))(value, here, words, key);
};

const hasLeader: Kind = (value, here, words, key) =>
  (value instanceof Block && value.text("ruling_only") === "no"
    ? plain("TRIGGER_HAS", "COUNTRY_LEADER", { NAME: person("character", "name"), COUNTRY: thisCountry })
    : plain("TRIGGER_HAS", "RULING_COUNTRY_LEADER", { NAME: person("character", "name") }))(value, here, words, key);

/** One of any type, or of the type the script asks for. */
const wargoal = (start: string): Kind => (value, here, words, key) =>
  (value instanceof Block && value.get("type") !== undefined
    ? plain("TRIGGER_HAS", `${start}WARGOAL_OF_TYPE_AGAINST`, { COUNTRY, TYPE: named("type") })
    : plain("TRIGGER_HAS", `${start}WARGOAL_AGAINST`, { COUNTRY }))(value, here, words, key);

const hasGameRule: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const { names } = words.look;
  const [rule, option] = [value.text("rule") ?? "", value.text("option") ?? ""];
  const fillings = { RULE: words.tip.nameFor(rule, names.get(rule) ?? rule), OPTION: words.tip.nameFor(option, names.get(`${rule}.${option}`) ?? option) };
  return words.either(words.tip.line("TRIGGER_HAS_GAME_RULE", fillings), words.tip.line("TRIGGER_HAS_GAME_RULE_NOT", fillings), here);
};

/** What a country is called for now; few of these names are in the files. */
const cosmeticTag: Kind = (value, here, words) => {
  const tag = asText(value) ?? "";
  const party = words.tip.countryAt(here.scope)?.rulingParty;
  // Of a country nobody can name, only a name that is the same under every ideology.
  const names = new Set([...words.tip.world.defs.ideologies.keys()].flatMap((ideology) => words.tip.line(`${tag}_${ideology}`)?.text ?? []));
  const name = words.tip.line(tag)?.text ?? words.tip.line(`${tag}_${party}`)?.text ?? (names.size === 1 ? [...names][0] : undefined);
  return name ? words.either({ text: `Is known as ${paint(name, "Y")}`, sure: true }, { text: `Is not known as ${paint(name, "Y")}`, sure: true }, here) : null;
};

/** `has_equipment = { infantry_equipment > 1000 }`, one or several. */
const hasEquipment: Kind = (value, here, words, key) => {
  if (!(value instanceof Block) || value.size === 0 || value.keys.includes(null)) return null;
  if (value.size > 1) return apart(value, key, here, words);
  return amount("TRIGGER_AT_LEAST_HAS_EQUIPMENT", "TRIGGER_AT_MOST_HAS_EQUIPMENT", "AMOUNT", {
    ...LEAST_MOST, places: { TYPE: () => equipmentName(value.keys[0]!, words) },
  })(value.values[0], here, words, key);
};

/** `key = { a > 1 b > 2 }` as two conditions, both of which count. */
function apart(block: Block, key: string, here: Here, words: Words): TipLine[] {
  const parts = new Block();
  for (const [name, value] of block.entries()) {
    const one = new Block();
    one.push(name, value);
    parts.push(key, one);
  }
  return words.list(parts, false, here);
}

const freeSlots: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const comparison = compared(value.get("size"), here, words);
  // Room for at least so many more, or not even for that.
  const said = comparison && fitted(comparison, "least/less", true);
  const building = value.text("building");
  if (!said || !building) return null;
  const key = said.over ? "TRIGGER_HAS_OPEN_BUILDING_SLOTS" : "TRIGGER_DOESNOT_HAVE_OPEN_BUILDING_SLOTS";
  return words.say(key, { TARGET: said.size, TYPE: buildingName(building, words) }, here);
};

/** Forts and ports belong to a province of the state. */
const provinceLevel: Kind = (value, here, words, key) => {
  const where = value instanceof Block ? value.block("province") : undefined;
  const building = value instanceof Block ? value.text("building") : undefined;
  if (!(value instanceof Block) || !where || !building) return null;
  const line = thingCount("BUILDINGS", "BUILDING", buildingName(building, words))(value.get("level") ?? "", here, words, key);
  if (line?.length !== 1) return null;
  const limits = ["border", "coastal", "victory_point", "naval_base"].filter((limit) => where.text(`limit_to_${limit}`) === "yes").map((limit) => limit.replace("_", " "));
  const ids = where.all("id").map((id) => asText(id) ?? "");
  const places = ids.map((id) => words.tip.line(`VICTORY_POINTS_${id}`)?.text);
  const named = ids.length === 0 ? "" : places.every(Boolean) ? ` (${places.join(", ")})` : ` (of ${ids.length})`;
  // Not in any of them is the same as not so in all of them, and the other way around.
  const [which, noun] = (where.text("all_provinces") === "yes") !== (here.not ?? false) ? ["All", "provinces"] : ["Any", "province"];
  return words.plain(`${[which, ...limits, noun].join(" ")}${named}: ${line[0].text}`, here);
};

const controlsProvince: Kind = (value, here, words) => {
  const id = asText(value) ?? "";
  if (!/^\d+$/.test(id)) return null;
  const place = words.look.stateOfProvince.get(Number(id));
  const name = words.tip.line(`VICTORY_POINTS_${id}`)?.text ?? (place === undefined ? id : `${id} (${words.tip.stateName(place)})`);
  return fact("TRIGGER_CONTROLS_PROVINCE", "TRIGGER_NOT_CONTROLS_PROVINCE", { PROVINCE: () => name })(id, here, words, "controls_province");
};

/** Sides of a power balance are the two directions of one number. */
const balance = (kind: string): Kind => (value, here, words, key) => {
  if (!(value instanceof Block)) return null;
  if (value.all("value").length > 1) return each(value, "value", here, words, key);
  const comparison = compared(value.get("value"), here, words);
  const id = value.text("id") ?? "";
  if (!comparison || /=$/.test(comparison.sign) && comparison.sign.length === 1) return null;
  const over = comparison.sign.startsWith(">");
  const right = comparison.size > 0 || (comparison.size === 0 && over);
  const side = words.look.powerBalances.get(id)?.text(right ? "right_side" : "left_side");
  if (!side) return null;
  const further = right === over ? "MORE" : "LESS";
  const fillings = { POWER_BALANCE: words.tip.nameFor(id), PERCENT: Math.abs(comparison.size), SIDE: words.tip.nameFor(side) };
  return words.say(`TRIGGER_POWER_BALANCE_${kind}_${further}_THAN`, fillings, here);
};

const balanceRange: Kind = (value, here, words) => {
  const [, sign, range] = /^([<>])?=?(.+)$/.exec(asText(part(value, ["range"])) ?? "") ?? [];
  if (!range || !(value instanceof Block)) return null;
  const fillings = { POWER_BALANCE: words.tip.nameFor(value.text("id") ?? ""), RANGE: words.tip.nameFor(range) };
  const where = sign === "<" ? "BELOW" : sign === ">" ? "ABOVE" : "IN";
  const say = (not: string) => words.tip.line(`TRIGGER_POWER_BALANCE_${not}${where}_RANGE`, fillings);
  return words.either(say(""), say("NOT_"), here);
};

const autonomyLevel: Kind = (value, here, words) => {
  const [, sign = "=", id = ""] = /^([<>])?=?(.+)$/.exec(asText(value) ?? "") ?? [];
  const name = { NAME: words.tip.nameFor(id) };
  const say = (key: string) => words.tip.line(key, name);
  if (sign === "=") return words.either(say("TRIGGER_HAS_AUTONOMY_STATE"), say("TRIGGER_HAS_NOT_AUTONOMY_STATE"), here);
  return words.either(say(`TRIGGER_AUTONOMY_STATE_${sign === ">" ? "GREATER" : "LESS"}_THAN`), undefined, here);
};

/** A title with a list below it that is not simply all or one of them. */
const countOf: Kind = (value, here, words) => {
  const asked = value instanceof Block ? compared(value.get("amount"), here, words) : null;
  if (!asked || !(value instanceof Block)) return null;
  const lines = [...value.entries()].flatMap(([key, part]) => (key === null || key === "amount" ? [] : asOne(key, part, deeper(here), words)));
  // "amount > 3" is at least four of them.
  const count = asked.sign === ">" || asked.sign === "<=" ? asked.size + 1 : asked.size;
  const title = /^[<!]/.test(asked.sign)
    ? `Fewer than ${paint(String(count), "Y")} of the following must be true`
    : words.tip.line("TRIGGER_COUNT_TRIGGERS", { AMOUNT: count })?.text;
  return title ? [{ depth: here.depth, text: `${title}:` }, ...lines] : null;
};

/** Where conditions are counted, `AND = { … }` and `OR = { … }` are one of
 * them each and always need their title. */
function asOne(key: string, value: Value, here: Here, words: Words): TipLine[] {
  const lines = words.condition(key, value, here);
  return lines.filter(({ depth }) => depth === here.depth).length > 1 ? words.condition(key, value, { ...here, any: true }) : lines;
}

const ownsAnyOf: Kind = (value, here, words) => {
  const states = listOf(value).map((id) => words.scopeOf(id, here));
  const title = words.tip.line(here.not ? "TRIGGER_NOT_OWNS_ANY_STATE_OF" : "TRIGGER_OWNS_ANY_STATE_OF")?.text;
  if (!title || states.length === 0 || states.some((scope) => scope.kind !== "state" || scope.id === null)) return null;
  return [{ depth: here.depth, text: title }, ...states.map((scope) => ({ depth: here.depth + 1, text: paint(words.tip.scopeName(scope)!, "H") }))];
};

/** Older scripts know generals by a number. Of one nobody has, the number is
 * all there is, and the game says no more either. */
const byNumber = (yes: string, no: string, place: string, bare: string): Kind => (value, here, words, key) => {
  const who = words.look.oldIds.get(asText(value) ?? "")?.character;
  const name = who && person()(who, here, words);
  return (name ? fact(yes, no, { [place]: () => name }) : fact(bare, null, { ID: (id) => asText(id) }))(value, here, words, key);
};

/** The name of a variable or list without whose it is; null when it isn't
 * made of words. */
const variableName = (id: string): string | null => readable(id.replace(/^(global|ROOT|THIS|PREV|[A-Z][A-Z0-9]{2})\./i, ""));

const hasVariable: Kind = (value, here, words) => {
  const name = variableName(asText(value) ?? "");
  const line = (rest: string) => ({ text: `${paint(name ?? "", "Y")} ${rest}`, sure: true });
  return name === null ? null : words.either(line("is set"), line("is not set"), here);
};

/** `{ array = GER.friends value = THIS }` and `{ GER.friends = THIS }` */
const inList: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const list = value.text("array");
  const [array, item] = list === undefined ? [value.keys[0] ?? "", asText(value.values[0]) ?? ""] : [list, value.text("value") ?? "THIS"];
  const [name, owner] = [variableName(array), /^(ROOT|PREV|[A-Z][A-Z0-9]{2})\./.exec(array)?.[1]];
  // A bare number can be anything, not only a state.
  const who = /^this$/i.test(item) ? "" : /^\d/.test(item) ? undefined : (words.tip.scopeName(words.scopeOf(item, here)) ?? undefined);
  const whose = owner === undefined ? "" : words.tip.scopeName(words.scopeOf(owner, here));
  if (name === null || who === undefined || whose === null) return null;
  const line = (is: string) => ({ text: `${who ? `${paint(who, "Y")} ${is.toLowerCase()}` : is} in the list ${paint(name, "Y")}${whose && ` of ${paint(whose, "H")}`}`, sure: true });
  return words.either(line("Is"), line("Is not"), here);
};

/** What the variable is compared with stands in the mod's own text; without
 * one its name has to do. */
const variable: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [name, comparison] = readComparison(value);
  const [, sign = "=", word = ""] = /^(!=|[<>]=?)?(.+)$/.exec(comparison) ?? [];
  const tooltip = value.get("tooltip");
  const amountOf = (text: string) => {
    const amount = text === "" ? undefined : words.memory.number(text, here.scope, here.prev);
    return asNumber(text) === undefined && words.tip.isDoubtful(amount) ? undefined : amount;
  };
  if (tooltip !== undefined) {
    const fillings = { LEFT: amountOf(name), RIGHT: amountOf(word) };
    const key = asText(tooltip) ?? "";
    const say = (ending: string) => words.tip.line(key + ending, fillings, here.scope, here.prev) ?? (tooltip instanceof Block ? words.tip.bound(tooltip, here.scope, here.prev, ending) : undefined);
    return words.either(say(""), say("_NOT"), here);
  }
  const plainVariable = variableName(name);
  const size = amountOf(word);
  const against = size === undefined ? readable(word.replace(/^(global|ROOT|THIS)\./i, "")) : formatNumber(size);
  if (plainVariable === null || !against) return null;
  const turned = here.not ? OPPOSITE[sign as Sign] : (sign as Sign);
  const compares = { ">": "is more than", "<": "is less than", ">=": "is at least", "<=": "is at most", "=": "is", "!=": "is not" }[turned];
  return words.plain(`${paint(plainVariable, "Y")} ${compares} ${paint(against, "Y")}`, here);
};

/** `{ x > 5 }`, `{ x = 5 compare = greater_than }` and `{ var = x value = 5
 * compare = greater_than }`. */
function readComparison(block: Block): [name: string, comparison: string] {
  const name = block.text("var");
  const sign = SIGN_OF[block.text("compare") ?? ""] ?? "";
  if (name === undefined) {
    const at = block.keys.findIndex((key) => key !== null && key !== "tooltip" && key !== "compare");
    return [block.keys[at] ?? "", sign + (asText(block.values[at]) ?? "")];
  }
  return [name, sign + (block.text("value") ?? "")];
}
const SIGN_OF: Record<string, string> = {
  less_than: "<", less_than_or_equals: "<=", greater_than: ">", greater_than_or_equals: ">=", not_equals: "!=",
};

/** Several kinds of intelligence compared with another country at once. */
const intel = (title: string, key: string): Kind => (value, here, words) => {
  const target = COUNTRY(value, here, words);
  if (!(value instanceof Block) || target === undefined || here.not) return null;
  const lines = [...value.entries()].map(([kind, part]) => {
    if (kind === null || kind === "target") return [];
    const comparison = compared(part, here, words);
    const sign = comparison && { ">": "GREATER_THAN", "<": "LESS_THAN", ">=": "GREATER_OR_EQUAL_TO", "<=": "LESS_OR_EQUAL_TO", "=": "EQUAL", "!=": "DIFFERENT_THAN" }[comparison.sign];
    return sign ? words.say(`${key}_WITH_${sign}`, { INTEL_KIND: plainName(kind), VALUE: comparison!.size }, deeper(here)) : null;
  });
  const head = words.say(title, { TARGET: target }, here);
  return head && lines.every((line) => line !== null) ? [...head, ...lines.flatMap((line) => line!)] : null;
};

const silent: Kind = () => [];

const SPECIAL: Record<string, Kind> = {
  and: (value, here, words) => (value instanceof Block ? words.list(value, false, here) : null),
  or: (value, here, words) => (value instanceof Block ? words.list(value, true, here) : null),
  // Not (A or B): none of them may be true.
  not: (value, here, words) => (value instanceof Block ? words.list(value, true, flipped(here)) : null),
  custom_trigger_tooltip: customTooltip,
  custom_override_tooltip: customTooltip,
  // Nobody sees it, but it may work out numbers that later ones use.
  hidden_trigger: (value, here, words) => {
    if (value instanceof Block) words.list(value, false, { ...here, not: false });
    return [];
  },
  log: silent,
  count_triggers: countOf,
  date: dated("TRIGGER_DATE_AFTER", "TRIGGER_DATE_BEFORE"),
  has_start_date: dated("TRIGGER_START_DATE_GREATER_THAN", "TRIGGER_START_DATE_LESS_THAN", "TRIGGER_START_DATE_EQUALS"),
  has_country_flag: flag,
  has_global_flag: flag,
  has_state_flag: flag,
  has_character_flag: flag,
  has_unit_leader_flag: flag,
  has_idea: hasIdea,
  has_government: hasGovernment,
  has_country_leader: hasLeader,
  has_wargoal_against: wargoal(""),
  has_war_with_wargoal_against: wargoal("WAR_WITH_"),
  has_game_rule: hasGameRule,
  has_cosmetic_tag: cosmeticTag,
  has_equipment: hasEquipment,
  free_building_slots: freeSlots,
  any_province_building_level: provinceLevel,
  controls_province: controlsProvince,
  power_balance_value: balance("VALUE"),
  power_balance_daily_change: balance("DAILY"),
  power_balance_weekly_change: balance("WEEKLY"),
  is_power_balance_in_range: balanceRange,
  compare_autonomy_state: autonomyLevel,
  owns_any_state_of: ownsAnyOf,
  check_variable: variable,
  has_variable: hasVariable,
  is_in_array: inList,
  has_unit_leader: byNumber("TRIGGER_HAS_CHARACTER", "TRIGGER_NOT_HAS_CHARACTER", "NAME", "TRIGGER_HAS_UNIT_LEADER"),
  has_id: byNumber("TRIGGER_IS_CHARACTER", "TRIGGER_NOT_IS_CHARACTER", "INPUTNAME", "TRIGGER_HAS_ID"),
  compare_intel_with: intel("TRIGGER_COMPARE_INTEL_WITH", "TRIGGER_COMPARE_INTEL"),
  intel_level_over: intel("TRIGGER_INTEL_LEVEL_OVER", "TRIGGER_COMPARE_INTEL_PCT"),
};

export const CONDITION_KINDS: Record<string, Kind> = { ...FACTS, ...AMOUNTS, ...SPECIAL };

/** Ideologies, buildings and resources are conditions by their own name. */
function byName(key: string, words: Words): Kind | undefined {
  const { ideologies } = words.tip.world.defs;
  if (ideologies.has(key)) return popularity(ideologies.get(key)!.name);
  if (words.look.buildings.has(key)) return thingCount("BUILDINGS", "BUILDING", buildingName(key, words));
  const found = resourceName(key, words);
  return found === undefined ? undefined : thingCount("RESOURCES", "RESOURCE", found);
}

/** The lines for one condition. Undefined: no kind we know; null: known, but
 * this one can't be put into words. */
export function wordsForCondition(key: string, value: Value, here: Here, words: Words): ReturnType<Kind> | undefined {
  const kind = key.toLowerCase();
  // Numbers a condition works out first. Nobody sees them, later ones use them.
  if (/temp_(variable|array)|^find_(highest|lowest)_in_array$|_scored_countr/.test(kind)) {
    if (Object.hasOwn(SCRIPT_EFFECTS, kind)) SCRIPT_EFFECTS[kind](value, { ...here, not: false }, words, key);
    return [];
  }
  const write = Object.hasOwn(CONDITION_KINDS, kind) ? CONDITION_KINDS[kind] : byName(key, words);
  return write?.(value, here, words, key);
}

// ---- The same in every game ----

const MAX_OPENED = 6;

/** Conditions with the same answer in every game this country is in; null for
 * all others. The page leaves out what can't be otherwise. */
export function settled(key: string, value: Value, here: Here, words: Words, depth = 0): Answer {
  const { save, defs } = words.tip.world;
  const text = asText(value) ?? "";
  const { scope } = here;
  // Not "their overlord" and the like: that can be someone else tomorrow.
  const fixed = "label" in scope && scope.label !== undefined ? null : scope;
  const isRoot = fixed?.kind === "country" && fixed.tag === words.tip.root.tag;
  switch (key.toLowerCase()) {
    case "always": return text !== "no";
    case "has_dlc": return true;
    case "is_debug":
    case "is_tutorial":
      return text === "no";
    case "is_ai": return isRoot ? text === "no" : null;
    case "exists": return isRoot ? text !== "no" : null;
    case "tag":
    case "original_tag":
      return fixed?.kind === "country" && fixed.tag !== null && /^[A-Z][A-Z0-9]{2}$/.test(text) ? words.holds(only(key, text), here) : null;
    case "state": return fixed?.kind === "state" && fixed.id !== null && /^\d+$/.test(text) ? fixed.id === Number(text) : null;
    // Rules are chosen before a game starts, so only a real game has them.
    case "has_game_rule": return save.format === "files" ? null : words.holds(only(key, value), here);
  }
  if (depth >= MAX_OPENED) return null;
  const inside = (block: Block, any: boolean, at = here): Answer => {
    const answers = [...block.entries()].map(([name, part]) => (name === null || /^(if|else|else_if)$/i.test(name) ? null : settled(name, part, at, words, depth + 1)));
    if (answers.includes(any)) return any;
    return answers.includes(null) ? null : !any;
  };
  if (value instanceof Block) {
    switch (key.toLowerCase()) {
      case "and":
      case "hidden_trigger": return inside(value, false);
      case "or": return inside(value, true);
      case "not": return opposite(inside(value, true));
    }
    // `ROOT = { is_ai = no }`
    return /^(ROOT|[A-Z][A-Z0-9]{2})$/.test(key) ? inside(value, false, { ...here, scope: words.scopeOf(key, here), prev: here.scope, outer: here }) : null;
  }
  const scripted = defs.scriptedTriggers.get(key);
  if (!scripted || Object.hasOwn(CONDITION_KINDS, key.toLowerCase()) || words.tip.has(key)) return null;
  const answer = inside(scripted, false);
  return text === "no" ? opposite(answer) : answer;
}

const opposite = (answer: Answer): Answer => (answer === null ? null : !answer);

function only(key: string, value: Value): Block {
  const block = new Block();
  block.push(key, value);
  return block;
}
