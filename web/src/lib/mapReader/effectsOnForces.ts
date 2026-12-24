// Effects on what a country has and knows: technologies, doctrines, equipment,
// divisions, designers, projects, spies, and its balance of power.
import { asText, Block, type Value } from "./block.ts";
import {
  country, countryName, fill, named, nameOf, number, numberOf, own, part, sentence, thisCountry, thisState, upOrDown, type Get,
} from "./effectParts.ts";
import { companyGifts, equipmentName, giftLines, giftsOf, inside, unitLines, withList } from "./ideaWords.ts";
import { formatNumber, paint, type Fillings, type Scope } from "./tooltip.ts";
import type { Here, Kind, Words } from "./words.ts";

const words1 = (count: number, one: string, more: string) => (count === 1 ? one : more);

// ---- Research.

/** Everything a bonus counts for: `category = x category = y technology = z`. */
const bonusFor = (value: Block, here: Here, words: Words): string =>
  [...value.all("category"), ...value.all("technology"), ...value.all("folder")]
    .flatMap((entry) => (entry instanceof Block ? entry.items() : [entry]))
    .map((entry) => nameOf(entry, here, words))
    .filter(Boolean)
    .join(", ");

/** "2x " in front of a bonus that can be used twice. */
const times = (uses: number, words: Words): string => `${words.tip.line("EFFECT_TECH_BONUS_USES", { USES: uses })?.text ?? `${uses}x`} `;

const techBonus: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const read = (key: string) => (value.get(key) === undefined ? 0 : numberOf(value.get(key), words, here));
  const [bonus, ahead, uses] = [read("bonus"), read("ahead_reduction"), value.get("uses") === undefined ? 1 : read("uses")];
  // Without a category the name says what it is for, and else it is for everything.
  const list = bonusFor(value, here, words) || nameOf(value.get("name"), here, words) || "all technologies";
  if (bonus === undefined || ahead === undefined || uses === undefined || (bonus === 0 && ahead === 0)) return null;
  if (bonus !== 0 && ahead !== 0) return words.say("EFFECT_ADD_TECH_BONUS", { AHEAD: ahead, BONUS: bonus, USES: uses, LIST: list }, here);
  const key = bonus !== 0 ? "EFFECT_ADD_TECH_BONUS_BONUS_ONLY" : "EFFECT_ADD_TECH_BONUS_AHEAD_ONLY";
  return words.say(key, { USES: times(uses, words), BONUS: bonus, AHEAD: ahead, LIST: list }, here);
};

const cheaperDoctrine: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const reduction = numberOf(value.get("cost_reduction"), words, here);
  const uses = value.get("uses") === undefined ? 1 : numberOf(value.get("uses"), words, here);
  const list = bonusFor(value, here, words) || "all doctrines";
  if (reduction === undefined || uses === undefined) return null;
  return words.say("EFFECT_ADD_DOCTRINE_COST_REDUCTION", { USES: times(uses, words), REDUCTION: reduction, LIST: list }, here);
};

/** `{ some_tech = 1 other_tech = 1 popup = no }` */
const setTechnology: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  return [...value.entries()].flatMap(([id, level]) => {
    if (id === null || /^popup$/i.test(id)) return [];
    const gone = numberOf(level, words, here) === 0;
    return words.say(gone ? "EFFECT_REMOVE_TECHNOLOGY" : "EFFECT_GIVE_TECHNOLOGY", { NAME: nameOf(id, here, words) }, here) ?? [];
  });
};

// ---- Doctrines. A gain of mastery can be for some tracks only.

const TRACK_FILTERS: readonly [string, string, string][] = [
  // key in the script, sentence when it is the only one, sentence among several
  ["folder", "TRACK_EFFECT_ONLY_FOLDER", "TRACK_EFFECT_CONDITION_FOLDER"],
  ["grand_doctrine", "TRACK_EFFECT_ONLY_GRAND_DOCTRINE", "TRACK_EFFECT_CONDITION_GRAND_DOCTRINE"],
  ["sub_doctrine", "TRACK_EFFECT_ONLY_SUBDOCTRINE", "TRACK_EFFECT_CONDITION_SUBDOCTRINE"],
  ["track", "TRACK_EFFECT_ONLY_TRACK", "TRACK_EFFECT_CONDITION_TRACK_TYPE"],
];

/** Doctrines name themselves in their own file: `name = TRACK_INFANTRY`. */
const doctrineName = (value: Value | undefined, words: Words): string => {
  const id = asText(value) ?? "";
  return words.tip.nameFor(id, words.look.names.get(id) ?? words.look.names.get(id.toLowerCase()) ?? id);
};

const mastery = (key: string, places: Readonly<Record<string, Get>>): Kind => (value, here, words) => {
  const fillings = fill(places, value, here, words);
  const gain = fillings && words.tip.line(key, fillings)?.text;
  if (!gain || !(value instanceof Block)) return null;
  const filters = TRACK_FILTERS.filter(([filter]) => value.get(filter) !== undefined);
  const named = (index: number): Fillings => ({ TRACK_EFFECT_DESC: gain, NAME: doctrineName(value.get(filters[index][0]), words) });
  const track = numberOf(value.get("index"), words, here);
  if (filters.length === 0 && track === undefined) return words.say("TRACK_EFFECT_ALL_TRACKS", { TRACK_EFFECT_DESC: gain }, here);
  if (filters.length === 1 && track === undefined) return words.say(filters[0][1], named(0), here);
  const title = words.say("TRACK_EFFECT_COMPLEX_HEADER", { TRACK_EFFECT_DESC: gain }, here);
  const deeper = inside(here);
  const conditions = filters.flatMap(([, , sentence], index) => words.say(sentence, named(index), deeper) ?? []);
  if (track !== undefined) conditions.push(...(words.say("TRACK_EFFECT_CONDITION_TRACK_INDEX", { INDEX: track }, deeper) ?? []));
  return title && [...title, ...conditions];
};

const doctrine = (key: string): Kind => (value, here, words) =>
  words.say(key, { NAME: doctrineName(part(value, ["doctrine", "id", "sub_doctrine", "grand_doctrine"]), words) }, here);

/** "Gain breakthrough points:" and below it for which kind of project. */
const breakthrough = (kind: "POINTS" | "PROGRESS"): Kind => (value, here, words) => {
  const [special, gain] = [value instanceof Block ? value.text("specialization") : undefined, numberOf(part(value, ["value", "amount"]), words, here)];
  if (!special || gain === undefined) return null;
  const name = special === "all" ? "All specializations" : nameOf(special, here, words);
  const title = words.say(`ADD_BREAKTHROUGH_${kind}_EFFECT_DESC`, {}, here);
  const line = words.say(`ADD_BREAKTHROUGH_${kind}_EFFECT_SPECIALIZATION`, { SPECIALIZATION: name, AMOUNT: gain }, inside(here));
  return title && line && [...title, ...line];
};

/** A bonus for something they know and we don't yet. */
const stolenTechnology: Kind = (value, here, words) =>
  words.say(`EFFECT_STEAL_RANDOM_TECH${value instanceof Block && value.text("instant") === "yes" ? "_INSTANT" : ""}`, {}, here);

// ---- Equipment.

const equipment = (value: Block, words: Words): string | undefined => {
  const type = value.text("type") ?? value.text("equipment");
  return value.text("variant_name") ?? value.text("version_name") ?? (type && equipmentName(type, words));
};

const stockpile: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [amount, name] = [numberOf(value.get("amount"), words, here), equipment(value, words)];
  if (amount === undefined || !name) return null;
  const maker = value.text("producer") === undefined ? undefined : words.scopeOf(value.text("producer")!, here);
  const foreign = maker?.kind === "country" && maker.tag !== null && maker.tag !== words.tip.root.tag;
  const producer = foreign ? (words.tip.nameOf(maker.tag!, "adjective") ?? words.tip.countryName(maker.tag!)) : undefined;
  const key = `EFFECT_${amount < 0 ? "REMOVE_EQUIPMENT_FROM" : "ADD_EQUIPMENT_TO"}_STOCKPILE${producer ? "_FOREIGN_PRODUCER" : ""}`;
  return words.say(key, { AMOUNT: Math.abs(amount), EQUIPMENT: name, PRODUCER: producer }, here);
};

const sendEquipment: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [amount, name, target] = [numberOf(value.get("amount"), words, here), equipment(value, words), countryName(value.get("target"), here, words)];
  if (amount === undefined || !name || !target) return null;
  const key = value.text("old_prioritised") === "yes" ? "EFFECT_SEND_EQUIPMENT_OLD" : "EFFECT_SEND_EQUIPMENT_NO_SORT";
  return words.say(key, { AMOUNT: amount, EQUIPMENT_NAME: name, COUNTRY: target }, here);
};

const newVariant: Kind = (value, here, words) => {
  if (!(value instanceof Block) || !value.text("type")) return null;
  const type = equipmentName(value.text("type")!, words);
  const name = value.text("name");
  const shown = name ? (words.tip.line(name)?.text ?? name) : undefined;
  return words.say(`EFFECT_CREATE_EQUIPMENT_VARIANT_LEGACY${shown ? "" : "_NO_NAME"}`, { NAME: shown, TYPE: type }, here);
};

const equipmentOf = (value: Value): string | Block | undefined => {
  const inner = value instanceof Block ? value.get("equipment") : undefined;
  return inner instanceof Block ? inner : (asText(inner) ?? undefined);
};

const itsEquipment: Get = (value, _here, words) => {
  const inner = equipmentOf(value);
  return inner instanceof Block ? equipment(inner, words) : inner && equipmentName(inner, words);
};

const productionLine: Kind = (value, here, words) => {
  const [name, count] = [itsEquipment(value, here, words), numberOf(part(value, ["amount"]), words, here)];
  if (!name) return null;
  const lines = words.say("EFFECT_ADD_EQUIPMENT_PRODUCTION", { EQUIPMENT: name }, here);
  if (lines?.[0] && count !== undefined && value instanceof Block && value.get("amount") !== undefined) {
    lines[0].text = lines[0].text.replace(/\.?$/, ` (${paint(String(count), "Y")} to be built).`);
  }
  return lines;
};

/** `{ name = X bonus = { some_equipment = { build_cost_ic = -0.25 } } }` */
const equipmentBonus: Kind = (value, here, words) => {
  const bonus = value instanceof Block ? value.block("bonus") : undefined;
  if (!bonus) return null;
  const idea = new Block();
  idea.push("equipment_bonus", bonus);
  return giftLines(giftsOf(idea, words, here), words, here);
};

/** The trait's own name comes first, and of each the one for this country. */
const itsTrait: Get = (value, _here, words) => {
  const id = value instanceof Block ? value.text("trait") : asText(value);
  if (!id) return undefined;
  const { tip, look } = words;
  const names = [look.companyTraits.get(id)?.text("name"), id].flatMap((name) => (name ? [`${tip.root.tag}_${name}`, name] : []));
  return tip.nameFor(id, ...names.filter((name) => tip.has(name)));
};

/** "Unlock Trait X (Reliability: +5%)" */
const companyTrait: Kind = (value, here, words, key) => {
  const said = sentence("EFFECT_MIO_UNLOCK_TRAIT", { TRAIT: itsTrait })(value, here, words, key);
  const [id, shown] = value instanceof Block ? [value.text("trait"), value.text("show_modifiers") !== "no"] : [asText(value), true];
  const trait = words.look.companyTraits.get(id ?? "");
  if (said?.length !== 1 || !trait || !shown) return said;
  const given = giftLines(companyGifts(trait, words, here), words, here).filter((line) => !line.unsure).map(({ text }) => text);
  return given.length > 0 ? [{ ...said[0], text: `${said[0].text} (${given.join(", ")})` }] : said;
};

const designDiscount: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [cost, uses] = [numberOf(value.get("cost_factor") ?? value.get("cost"), words, here), numberOf(value.get("uses") ?? 1, words, here)];
  const types = [...value.all("equipment"), ...value.all("type")].flatMap((entry) => (entry instanceof Block ? entry.items() : [entry]));
  const names = types.map((type) => equipmentName(asText(type) ?? "", words)).join(", ") || nameOf(value.get("name"), here, words);
  if (cost === undefined || uses === undefined || !names) return null;
  return words.say("EFFECT_ADD_DESIGN_TEMPLATE_BONUS", { DISCOUNT: Math.abs(cost), USES: uses, NAME: names }, here);
};

// ---- Divisions, ships and pilots.

/** "German", or the country's name when it has no word for that. */
const adjective = (owner: Scope, words: Words): string | undefined =>
  owner.kind === "country" && owner.tag ? (words.tip.nameOf(owner.tag, "adjective") ?? words.tip.countryName(owner.tag)) : undefined;

const createUnit: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const name = adjective(words.scopeOf(value.text("owner") ?? "ROOT", here), words) ?? countryName(value.get("owner"), here, words);
  const count = value.get("count") === undefined ? 1 : numberOf(value.get("count"), words, here);
  const place = thisState(value, here, words);
  if (!name || count === undefined) return null;
  const key = `EFFECT_CREATE_UNIT${place ? "_LOCATION" : ""}${count === 1 ? "" : "_WITH_COUNT"}`;
  const lines = words.say(key, { OWNER: name, COUNT: count, STATE: place }, here);
  if (lines?.[0] && count !== 1) lines[0].text = lines[0].text.replace(/\bunit\b/, "units");
  return lines;
};

const template = (key: string): Kind => (value, here, words) => {
  const name = asText(part(value, ["division_template", "template_name", "name"]));
  return name ? words.say(key, { NAME: name, TEMPLATE_NAME: name, COUNTRY: thisCountry(value, here, words) }, here) : null;
};

const deleteTemplate = (whole: string, only: string): Kind => (value, here, words) =>
  template(value instanceof Block && value.text("disband") === "yes" ? whole : only)(value, here, words, "");

const createShip: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const type = value.text("equipment_variant") ?? (value.text("type") && equipmentName(value.text("type")!, words));
  const maker = value.get("creator") === undefined ? thisCountry(value, here, words) : countryName(value.get("creator"), here, words);
  const count = value.get("amount") === undefined ? 1 : numberOf(value.get("amount"), words, here);
  if (!type || !maker || count === undefined) return null;
  // The game's sentence is about one ship.
  const lines = words.say("EFFECT_CREATE_SHIP", { VARIANT: type, COUNTRY: maker }, here);
  if (lines?.[0] && count !== 1) lines[0].text += ` (${paint(`${count}x`, "H")})`;
  return lines;
};

/** `{ type = battleship target = GRE prefer_name = "USS Utah" }` */
const giveShip: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [type, target, ship] = [nameOf(value.get("type"), here, words), countryName(value.get("target"), here, words), value.text("prefer_name")];
  if (!type || !target) return null;
  return words.plain(`Hands over one ${paint(type, "Y")}${ship ? ` (${paint(ship, "Y")} if possible)` : ""} to ${paint(target, "H")}.`, here);
};

/** In its capital, unless the script says where. */
const railwayGun: Kind = (value, here, words) => {
  const owner = adjective(here.scope, words);
  const place = value instanceof Block ? value.get("location") : undefined;
  const home = place === undefined ? undefined : words.look.stateOfProvince.get(numberOf(place, words, here) ?? -1);
  if (!owner || (place !== undefined && home === undefined)) return null;
  return words.say(`EFFECT_CREATE_RAILWAY_GUN${home === undefined ? "" : "_LOCATION"}`, { OWNER: owner, STATE: home === undefined ? undefined : words.tip.stateName(home) }, here);
};

const lockTemplates: Kind = (value, here, words) => {
  const locked = (value instanceof Block ? value.text("is_locked") : asText(value)) !== "no";
  return words.say(`EFFECT_${locked ? "DISABLE" : "ENABLE"}_ALL_TEMPLATE_EDITING`, {}, here);
};

const unitBonus: Kind = (value, here, words) =>
  value instanceof Block
    ? [...value.entries()].flatMap(([unit, stats]) => (unit !== null && stats instanceof Block ? unitLines(words.tip.nameFor(unit), stats, words, here) : []))
    : null;

/** A division has no name the script knows; its commander has. */
const historyEntry: Kind = (value, here, words) => {
  if (here.scope.kind !== "other" && here.scope.kind !== "character") return null;
  return words.say("EFFECT_ADD_HISTORY_ENTRY_UNIT_EFFECT", { UNIT: words.tip.scopeName(here.scope) ?? "The division" }, here);
};

const destroyShips: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const type = nameOf(value.get("type"), here, words) ?? "ship";
  const all = value.text("count") === "all";
  const count = all ? undefined : numberOf(value.get("count"), words, here);
  if (!all && count === undefined) return null;
  return words.say(count === 1 ? "EFFECT_DESTROY_SHIP" : "EFFECT_DESTROY_SHIPS", { COUNT: all ? "All" : count, TYPE: type }, here);
};

const ace: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [name, surname, callsign] = ["name", "surname", "callsign"].map((key) => value.text(key)?.trim() ?? "");
  const text = words.say("EFFECT_ADD_ACE", { NAME: name, SURNAME: surname, CALLSIGN: callsign }, here);
  if (text?.[0] && !callsign) text[0].text = text[0].text.replace(/ ''/, "");
  return text;
};

/** So many points, or a share of how well the other side is protected. */
const decryption: Kind = (value, here, words, key) =>
  (value instanceof Block && value.get("ratio") !== undefined
    ? sentence("EFFECT_ADD_DECRYPTION_RATIO", { COUNTRY: country("target"), RATIO: number("ratio") })
    : sentence("EFFECT_ADD_DECRYPTION", { COUNTRY: country("target"), AMOUNT: number("amount") }))(value, here, words, key);

// ---- Military industrial organizations, projects and scientists.

const mioSize: Kind = (value, here, words) => {
  const size = numberOf(value, words, here);
  return size === undefined ? null : words.say(words1(Math.abs(size), "EFFECT_MIO_ADD_SIZE_SINGULAR", "EFFECT_MIO_ADD_SIZE_PLURAL"), { VAL: size }, here);
};

const amount = (key: string): Kind => sentence(key, { VAL: number() });

const scientist = (key: string, place: string, field: string): Kind => (value, here, words) => {
  const [special, gain] = [nameOf(part(value, ["specialization"]), here, words), numberOf(part(value, [field]), words, here)];
  if (!special || gain === undefined) return null;
  const lines = words.say(key, { [place]: gain, SPECIALIZATION: special }, here);
  const who = words.tip.scopeName(here.scope);
  // The game's sentence starts with "gains", after the name.
  if (lines?.[0]) lines[0].text = here.scope.kind === "character" && who ? `${paint(who, "H")} ${lines[0].text}` : lines[0].text.replace(/^g/, "G");
  return lines;
};

// ---- Balance of power.

/** The sides of a balance: the first is where numbers below 0 lead. */
function sides(id: string, here: Here, words: Words): [string, string] | undefined {
  const bop = words.look.powerBalances.get(id);
  const [left, right] = [bop?.text("left_side"), bop?.text("right_side")];
  return left && right ? [nameOf(left, here, words)!, nameOf(right, here, words)!] : undefined;
}

const moveBalance: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [id, by] = [value.text("id"), numberOf(value.get("value"), words, here)];
  if (!id || by === undefined) return null;
  if (by === 0) return [];
  const side = nameOf(value.get("tooltip_side"), here, words) ?? sides(id, here, words)?.[by < 0 ? 0 : 1];
  if (!side) return null;
  const lines = words.say("EFFECT_ADD_POWER_BALANCE_VALUE", { POWER_BALANCE: nameOf(id, here, words), TREND: "", PERCENT: Math.abs(by), SIDE: side, PREDICTED_VALUE: 0, PREDICTED_SIDE: "" }, here);
  // Where it ends up depends on where it is by then.
  if (lines?.[0]) lines[0].text = lines[0].text.replace(/\s*\([^()]*\)\s*$/, "");
  return lines;
};

const startBalance: Kind = (value, here, words) => {
  if (!(value instanceof Block) || !value.text("id")) return null;
  const id = value.text("id")!;
  const own = sides(id, here, words);
  const [left, right] = [nameOf(value.get("left_side"), here, words) ?? own?.[0], nameOf(value.get("right_side"), here, words) ?? own?.[1]];
  const start = value.get("set_value") === undefined ? words.look.powerBalances.get(id)?.number("initial_value") ?? 0 : numberOf(value.get("set_value"), words, here);
  if (!left || !right || start === undefined) return null;
  const fillings = { POWER_BALANCE: nameOf(id, here, words), SIDE1: left, SIDE2: right, VALUE: Math.abs(start), TRENDING_SIDE: start < 0 ? left : right };
  const lines = words.say("EFFECT_ADD_POWER_BALANCE", fillings, here);
  // Right in the middle it leans to neither side.
  if (lines?.[0] && start === 0) lines[0].text = lines[0].text.replace(/(\.) [^.]*\.$/, "$1");
  return lines;
};

const balanceModifier = (key: string): Kind => (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [id, modifier] = [value.text("id"), value.text("modifier")];
  const block = words.look.modifiers.get(modifier ?? "") ?? words.tip.world.defs.dynamicModifiers.get(modifier ?? "");
  if (!id || !modifier || !block) return null;
  const lines = giftLines(giftsOf(block, words, here), words, inside(here));
  return withList(key, "DESC", { MODIFIER: nameOf(modifier, here, words), POWER_BALANCE: nameOf(id, here, words) }, lines, here, words);
};

const balance: Get = named("id");

export const FORCE_EFFECTS: Record<string, Kind> = {
  add_tech_bonus: techBonus,
  add_doctrine_cost_reduction: cheaperDoctrine,
  set_technology: setTechnology,
  steal_random_tech_bonus: stolenTechnology,
  add_research_slot: upOrDown("EFFECT_ADD_RESEARCH_SLOT", "EFFECT_REMOVE_RESEARCH_SLOT", "COUNT", number()),
  set_research_slots: sentence("EFFECT_SET_RESEARCH_SLOTS", { COUNT: number() }),
  add_mastery: mastery("ADD_MASTERY_EFFECT", { AMOUNT: number("amount") }),
  add_daily_mastery: mastery("ADD_DAILY_MASTERY_EFFECT", { AMOUNT: number("amount"), DAYS: number("days") }),
  add_mastery_bonus: mastery("ADD_MASTERY_BONUS_EFFECT", { BONUS: number("bonus"), DAYS: number("days") }),
  set_grand_doctrine: doctrine("SET_GRAND_DOCTRINE_EFFECT"),
  set_sub_doctrine: doctrine("SET_SUB_DOCTRINE_EFFECT"),
  add_breakthrough_points: breakthrough("POINTS"),
  add_breakthrough_progress: breakthrough("PROGRESS"),

  army_experience: amount("EFFECT_ADD_ARMY_EXPERIENCE"),
  navy_experience: amount("EFFECT_ADD_NAVY_EXPERIENCE"),
  air_experience: amount("EFFECT_ADD_AIR_EXPERIENCE"),
  add_command_power: amount("EFFECT_ADD_COMMAND_POWER"),
  add_fuel: amount("POLITICS_ADD_FUEL"),
  set_fuel: amount("EFFECT_SET_FUEL"),
  set_fuel_ratio: amount("EFFECT_SET_FUEL_RATIO"),
  add_nuclear_bombs: amount("EFFECT_ADD_NUKE"),
  add_cic: amount("EFFECT_ADD_CIC"),
  modify_equipment_stockpile_fraction: amount("EFFECT_EQUIPMENT_FRACTION"),

  add_equipment_to_stockpile: stockpile,
  send_equipment: sendEquipment,
  set_equipment_fraction: own("All equipment in the stockpile is multiplied by {VAL}.", { VAL: (value, here, words) => {
    const factor = numberOf(value, words, here);
    return factor === undefined ? undefined : paint(formatNumber(factor), "Y");
  } }),
  send_equipment_fraction: sentence("EFFECT_SEND_EQUIPMENT_FRACTION", { FRACTION: number("value"), COUNTRY: country("target") }),
  create_equipment_variant: newVariant,
  add_equipment_production: productionLine,
  create_production_license: sentence("EFFECT_CREATE_LICENSE_PRODUCTION", { NAME: itsEquipment, TARGET: country("target") }),
  add_equipment_bonus: equipmentBonus,
  add_design_template_bonus: designDiscount,
  add_unit_bonus: unitBonus,
  unlock_subunit: sentence("UNLOCK_SUBUNIT_EFFECT", { NAME: named("subunit", "name") }),
  unlock_tactic: sentence("UNLOCK_TACTIC_EFFECT", { NAME: named("tactic", "name") }),

  create_unit: createUnit,
  division_template: own("New division template: {NAME}.", { NAME: (value) => paint(value instanceof Block ? (value.text("name") ?? "") : (asText(value) ?? ""), "Y") }),
  add_units_to_division_template: template("EFFECT_ADD_UNITS_TO_DIVISION_TEMPLATE"),
  delete_unit_template_and_units: deleteTemplate("EFFECT_DISBAND_UNIT_TEMPLATE_AND_UNITS", "EFFECT_DELETE_UNIT_TEMPLATE_AND_UNITS"),
  delete_units: deleteTemplate("EFFECT_DISBAND_UNITS", "EFFECT_DELETE_UNITS"),
  // "No tooltip is generated", say the game's own notes.
  delete_unit: () => [],
  change_division_template: sentence("CHANGE_DIV_TEMPLATE_EFFECT", { DIV: () => "The division", TEMPLATE: (value) => asText(part(value, ["division_template"])) }),
  set_division_template_cap: sentence("EFFECT_SET_TEMPLATE_DIVISION_CAP", { NAME: (value) => asText(part(value, ["division_template"])), CAP: number("division_cap") }),
  clear_division_template_cap: sentence("EFFECT_CLEAR_TEMPLATE_DIVISION_CAP", { NAME: (value) => asText(part(value, ["division_template"])) }),
  country_lock_all_division_template: lockTemplates,
  add_divisional_commander_xp: amount("ADD_DIVISIONAL_COMMANDER_XP"),
  add_history_entry: historyEntry,
  set_division_template_lock: (value, here, words, key) =>
    template(value instanceof Block && value.text("is_locked") === "no" ? "EFFECT_ENABLE_TEMPLATE_EDITTING" : "EFFECT_DISABLE_TEMPLATE_EDITTING")(value, here, words, key),
  load_oob: sentence("EFFECT_LOAD_OOB", { NAME: (value) => asText(part(value, ["name"])) }),
  set_oob: sentence("EFFECT_SET_OOB", { NAME: (value) => asText(value) }),
  create_ship: createShip,
  transfer_ship: giveShip,
  destroy_ships: destroyShips,
  create_railway_gun: railwayGun,
  add_mines: sentence("ADD_MINES_EFFECT", { NUM: number("amount"), REGION: (value, _here, words) => words.tip.line(`STRATEGICREGION_${asText(part(value, ["region"]))}`)?.text }),
  add_ace: ace,

  create_intelligence_agency: sentence("EFFECT_CREATE_INTELLIGENCE_AGENCY"),
  upgrade_intelligence_agency: sentence("EFFECT_UPGRADE_INTELLIGENCE_AGENCY", { UPGRADE: named() }),
  add_decryption: decryption,
  add_operation_token: own("Gains §Y{TOKEN}§! in §H{COUNTRY}§!.", { TOKEN: named("token"), COUNTRY: country("tag") }),

  add_mio_funds: amount("EFFECT_MIO_ADD_FUNDS"),
  set_mio_funds: amount("EFFECT_MIO_SET_FUNDS"),
  add_mio_size: mioSize,
  add_mio_task_capacity: amount("EFFECT_MIO_ADD_TASK_CAPACITY"),
  set_mio_task_capacity: amount("EFFECT_MIO_SET_TASK_CAPACITY"),
  add_mio_research_bonus: amount("EFFECT_MIO_ADD_RESEARCH_BONUS"),
  set_mio_research_bonus: amount("EFFECT_MIO_SET_RESEARCH_BONUS"),
  add_mio_design_team_assign_cost: amount("EFFECT_MIO_ADD_RESEARCH_ASSIGN_COST"),
  add_mio_design_team_change_cost: amount("EFFECT_MIO_ADD_DESIGN_CHANGE_ASSIGN_COST"),
  add_mio_industrial_manufacturer_assign_cost: amount("EFFECT_MIO_ADD_PRODUCTION_ASSIGN_COST"),
  add_mio_funds_gain_factor: amount("EFFECT_MIO_ADD_FUNDS_GAIN_FACTOR"),
  add_mio_size_up_requirement_factor: amount("EFFECT_MIO_ADD_SIZEUP_REQUIREMENT_FACTOR"),
  set_mio_name_key: sentence("EFFECT_MIO_SET_NAME_KEY", { NAME: named("name") }),
  set_mio_icon: sentence("EFFECT_MIO_SET_ICON"),
  complete_mio_trait: sentence("EFFECT_MIO_COMPLETE_TRAIT", { TRAIT: itsTrait }),
  unlock_mio_trait_tooltip: companyTrait,
  unlock_military_industrial_organization_tooltip: sentence("EFFECT_MIO_UNLOCK_MIO", { NAME: named("mio", "organization") }),
  show_mio_tooltip: sentence("EFFECT_SHOW_MIO_TOOLTIP_MIO_NAME", { NAME: named("mio", "organization") }),
  unlock_mio_policy_tooltip: sentence("EFFECT_MIO_UNLOCK_POLICY", { NAME: named("policy") }),

  complete_special_project: sentence("EFFECT_COMPLETE_SPECIAL_PROJECT", { PROJECT: named("project") }),
  add_project_progress_ratio: own("Special project progress: {VAL}.", { VAL: (value, here, words) => {
    const progress = numberOf(part(value, ["value"]), words, here);
    return progress === undefined ? undefined : formatNumber(progress, "=+%");
  } }),
  add_scientist_level: scientist("SCIENTIST_ADD_LEVEL_SPECIALIZATION_EFFECT", "LEVELS", "level"),
  add_scientist_xp: scientist("SCIENTIST_ADD_XP_SPECIALIZATION_EFFECT", "XP", "experience"),

  add_power_balance_value: moveBalance,
  set_power_balance: startBalance,
  remove_power_balance: sentence("EFFECT_REMOVE_POWER_BALANCE", { POWER_BALANCE: balance }),
  add_power_balance_side: sentence("EFFECT_ADD_POWER_BALANCE_SIDE", { POWER_BALANCE: balance, SIDE: named("side") }),
  remove_power_balance_side: sentence("EFFECT_REMOVE_POWER_BALANCE_SIDE", { POWER_BALANCE: balance, SIDE: named("side") }),
  add_power_balance_modifier: balanceModifier("EFFECT_ADD_POWER_BALANCE_MODIFIER"),
  remove_power_balance_modifier: balanceModifier("EFFECT_REMOVE_POWER_BALANCE_MODIFIER"),
  remove_all_power_balance_modifiers: sentence("EFFECT_REMOVE_ALL_POWER_BALANCE_MODIFIERS_EMPTY", { POWER_BALANCE: balance }),
};

