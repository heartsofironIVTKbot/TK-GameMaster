// Effects on states and provinces: buildings, railways, resources, who owns
// what, victory points, compliance and resistance.
import { asNumber, asText, Block, type Value } from "./block.ts";
import {
  country, countryName, each, named, nameOf, number, numberOf, part, sentence, state, stateName, thisCountry, thisState, upOrDown, yesOrNo,
} from "./effectParts.ts";
import { giftLines, giftsOf, inside, withList } from "./ideaWords.ts";
import { formatNumber, paint, type TipLine } from "./tooltip.ts";
import type { Here, Kind, Words } from "./words.ts";

// ---- Buildings.

/** `tags = dam_building`: every building of a kind. */
const buildingName = (value: Block, here: Here, words: Words): string | undefined => nameOf(part(value, ["type", "building", "tags"]), here, words);

/** "Add 1 Dockyard." Without `instant_build` it has to be built first. */
const addBuilding: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const level = value.get("level") === undefined ? 1 : numberOf(value.get("level"), words, here);
  const building = buildingName(value, here, words);
  if (level === undefined || !building) return null;
  if (level === 0) return [];
  const key = `EFFECT_ADD_BUILDING_CONSTRUCTION${value.text("instant_build") === "yes" ? "_INSTANT" : ""}${value.get("province") === undefined ? "" : "_PROVINCE"}`;
  return words.say(key, { NUMBER: level, BUILDING: building }, here);
};

/** Where it stands: a state or province the script names, or the state we are
 * with. Null: the script names one nobody can tell. */
function buildingPlace(value: Block, here: Here, words: Words): string | null | undefined {
  if (value.get("state") !== undefined) return stateName(value.get("state"), here, words) ?? null;
  if (value.get("province") !== undefined) return provinceName(value.get("province"), here, words) ?? null;
  return here.scope.kind === "state" ? stateName("THIS", here, words) : undefined;
}

const setBuilding: Kind = (value, here, words) => {
  const building = value instanceof Block ? buildingName(value, here, words) : undefined;
  const level = numberOf(part(value, ["level"]), words, here);
  return building && level !== undefined ? words.say("EFFECT_SET_BUILDING_CONSTRUCTION", { BUILDING: building, NUMBER: level }, here) : null;
};

const removeBuilding: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const building = buildingName(value, here, words);
  const level = value.get("level") === undefined ? 1 : numberOf(value.get("level"), words, here);
  const place = buildingPlace(value, here, words) ?? undefined;
  return building && level !== undefined && place ? words.say("EFFECT_REMOVE_BUILDING", { NUMBER: level, BUILDING: building, LOCATION: place }, here) : null;
};

const damageBuilding: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [building, place] = [buildingName(value, here, words), buildingPlace(value, here, words)];
  const damage = numberOf(part(value, ["damage", "amount", "level"]), words, here);
  if (!building || damage === undefined || place === null) return null;
  const lines = words.say("EFFECT_DAMAGE_BUILDING", { BUILDING: building, AMOUNT: damage }, here);
  // The game's sentence doesn't say where.
  const named = value.get("state") ?? value.get("province");
  if (lines?.[0] && named !== undefined) lines[0].text = lines[0].text.replace(/\.?$/, ` (${place}).`);
  return lines;
};

/** `{ land_facility = 1 }`: the game picks where in the state it stands. */
const newFacility: Kind = (value, here, words) => {
  const place = thisState(value, here, words);
  if (!(value instanceof Block) || !place) return null;
  return [...value.entries()].flatMap(([building, written]) => {
    if (building === null) return [];
    const level = numberOf(written, words, here);
    const name = `${nameOf(building, here, words)}${level === 1 ? "" : ` (level ${level})`}`;
    const line = level === undefined ? null : words.say("CONSTRUCT_BUILDING_IN_STATE", { BUILDING: name, STATE: place }, here);
    return line ?? [{ depth: here.depth, text: building, unsure: true as const }];
  });
};

const buildingSlots = upOrDown(
  "EFFECT_ADD_EXTRA_STATE_SHARED_BUILDING_SLOTS", "EFFECT_REMOVE_EXTRA_STATE_SHARED_BUILDING_SLOTS", "COUNT", number("level", "amount"),
);

/** The game's sentence ends in a picture of the resource; here it is named too. */
const buildingOutput: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [building, amount, resource] = [buildingName(value, here, words), numberOf(value.get("amount"), words, here), resourceName(value.text("resource"), words)];
  const lines = building && amount !== undefined && resource ? words.say("EFFECT_MODIFY_BUILDING_RESOURCES", { BUILDING: building, AMOUNT: amount, FRAME: words.look.resourceFrames.get(value.text("resource") ?? "") || "" }, here) : null;
  if (lines?.[0]) lines[0].text = `${lines[0].text.replace(/[\s.]+$/, "")} ${resource}.`;
  return lines;
};

// ---- Railways and provinces.

/** A province is called after its town, or after the state it lies in. */
function provinceName(value: Value | undefined, here: Here, words: Words): string | undefined {
  const id = numberOf(value, words, here);
  if (id === undefined) return undefined;
  const home = words.look.stateOfProvince.get(id);
  return words.tip.line(`VICTORY_POINTS_${id}`)?.text || (home === undefined ? undefined : words.tip.stateName(home));
}

const railway: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const level = value.get("level") === undefined ? 1 : numberOf(value.get("level"), words, here);
  const path = value.block("path")?.items() ?? [];
  const province = (id: Value | undefined) => provinceName(id, here, words);
  const from = province(value.get("start_province") ?? path[0]) ?? stateName(value.get("start_state"), here, words);
  const to = province(value.get("target_province") ?? path.at(-1)) ?? stateName(value.get("target_state"), here, words);
  if (level === undefined || !from || !to) return null;
  return from === to
    ? words.say("EFFECT_BUILD_RAILWAY_IN_STATE", { LEVEL: level, STATE: from }, here)
    : words.say("EFFECT_BUILD_RAILWAY", { LEVEL: level, FROM: from, TO: to }, here);
};

const supplyNode: Kind = (value, here, words) => {
  const place = provinceName(part(value, ["province"]), here, words);
  return place ? words.plain(`Build a supply hub in ${paint(place, "Y")}.`, here) : null;
};

const victoryPoints = (set: boolean): Kind => (value, here, words) => {
  const [points, id] = [numberOf(part(value, ["value"]), words, here), part(value, ["province"])];
  const home = words.look.stateOfProvince.get(asNumber(id) ?? -1);
  const place = provinceName(id, here, words) ?? (home === undefined ? undefined : words.tip.stateName(home));
  if (points === undefined || !place) return null;
  if (set) return words.say("EFFECT_SET_VP", { VALUE: points, PROVINCE: place }, here);
  return words.say(points < 0 ? "EFFECT_SUBTRACT_VP" : "EFFECT_ADD_VP", { VALUE: Math.abs(points), PROVINCE: place }, here);
};

const provinceRename: Kind = (value, here, words) => {
  const [old, name] = [provinceName(part(value, ["id"]), here, words), value instanceof Block ? value.text("name") : undefined];
  return old && name ? words.say("EFFECT_SET_PROVINCE_NAME", { OLDNAME: old, NAME: words.tip.nameFor(name, name) }, here) : null;
};

// ---- Resources.

const resourceName = (id: string | undefined, words: Words): string | undefined =>
  id && (words.tip.world.defs.resources.get(id) ?? words.tip.nameFor(id, `PRODUCTION_MATERIALS_${id.toUpperCase()}`, id));

const addResource: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [amount, name] = [numberOf(value.get("amount"), words, here), resourceName(value.text("type") ?? value.text("resource"), words)];
  if (amount === undefined || !name) return null;
  if (amount === 0) return [];
  const [days, place] = [value.get("days") && numberOf(value.get("days"), words, here), value.get("state") ? stateName(value.get("state"), here, words) : thisState(value, here, words)];
  const hide = value.text("show_state_in_tooltip") === "no" || place === undefined;
  const key = `EFFECT_${amount < 0 ? "REMOVE" : "ADD"}${days === undefined ? "" : "_TEMPORARY"}_RESOURCE${hide ? "_NO_STATE" : ""}`;
  return words.say(key, { RESOURCE: `${formatNumber(Math.abs(amount))} ${name}`, STATE: place, DAYS: days as number | undefined }, here);
};

const resourceRights: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const receiver = countryName(value.get("receiver"), here, words);
  const place = value.get("state") === undefined ? thisState(value, here, words) : stateName(value.get("state"), here, words);
  if (!receiver || !place) return null;
  const only = (value.block("resources")?.items() ?? []).map((id) => resourceName(asText(id), words)).filter(Boolean).join(", ");
  const names = { RECEIVER: receiver, STATE: place, RESOURCES: only };
  return words.say(only ? "EFFECT_GIVE_SPECIFIC_RESOURCE_RIGHTS" : "EFFECT_GIVE_RESOURCE_RIGHTS", names, here);
};

const importResource: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [amount, name] = [numberOf(value.get("amount"), words, here), resourceName(value.text("resource"), words)];
  const exporter = countryName(value.get("exporter"), here, words);
  const importer = thisCountry(value, here, words);
  if (amount === undefined || !name || !exporter || !importer) return null;
  return words.say("EFFECT_CREATE_IMPORT", { RESOURCE: `${amount} ${name}`, IMPORTER: importer, EXPORTER: exporter }, here);
};

// ---- Owners, cores and claims.

/** `add_state_core = 69`, or a list of states. */
const forStates = (key: string): Kind => each((id, here, words) => {
  const name = stateName(id, here, words);
  return name ? words.say(key, { STATE: name }, here) : null;
});

const forCountries = (key: string): Kind => each((tag, here, words) => {
  const name = countryName(tag, here, words);
  return name ? words.say(key, { COUNTRY: name }, here) : null;
});

/** `42 = { add_contested_owner = GER }` and `GER = { add_contested_owner = 42 }`
 * are the same. */
const contested = (becomes: string): Kind => each((id, here, words) => {
  const inState = here.scope.kind === "state";
  const place = stateName(inState ? "THIS" : id, here, words);
  const who = countryName(inState ? id : "THIS", here, words);
  return place && who ? words.plain(`${place} ${becomes} a contested state of ${who}`, here) : null;
});

// ---- Compliance and resistance, which count from 0 to 100.

const share = (value: number, good: boolean, color?: string): string =>
  color ? paint(formatNumber(value, "%%"), color) : formatNumber(value, `${good ? "+" : "-"}=%%`);

const occupation = (key: string, good: boolean, color?: string): Kind => (value, here, words) => {
  const amount = numberOf(value, words, here);
  return amount === undefined ? null : words.say(key, { VALUE: share(amount, good, color) }, here);
};

const resistanceTarget: Kind = (value, here, words) => {
  const amount = numberOf(part(value, ["amount", "value"]), words, here);
  if (amount === undefined) return null;
  const about = value instanceof Block ? value : new Block();
  const [occupied, occupier] = ["occupied", "occupier"].map((key) => (about.get(key) === undefined ? undefined : countryName(about.get(key), here, words)));
  const key = `EFFECT_ADD_RESISTANCE_TARGET${occupied || occupier ? "_WITH" : ""}${occupied ? "_FROM" : ""}${occupied && occupier ? "_AND" : ""}${occupier ? "_TARGET" : ""}`;
  const lines = words.say(key, { VALUE: share(amount, false), OCCUPIED: occupied, OCCUPIER: occupier }, here);
  const why = words.tip.bound(about.get("tooltip"), here.scope, here.prev);
  if (lines?.[0] && why?.text) lines[0].text += ` (${why.text})`;
  return lines;
};

const startResistance: Kind = (value, here, words) => {
  const rebels = asText(value) === "yes" ? undefined : countryName(value, here, words);
  return rebels ? words.say("EFFECT_INIT_RESISTANCE_BY_COUNTRY", { COUNTRY: rebels }, here) : words.say("EFFECT_INIT_RESISTANCE", {}, here);
};

/** Resistance that a script starts or ends whatever the people there think. */
const forcedResistance: Kind = (value, here, words) => {
  const place = thisState(value, here, words);
  const over = value instanceof Block && value.text("clear") === "yes";
  return place ? words.say(`EFFECT_FORCE_ADD_RESISTANCE${over ? "_CLEAR" : ""}`, { STATE: place }, here) : null;
};

/** `= GER` or `{ occupier = GER occupied = FRA }`, and `clear = yes` to undo it. */
const noResistance: Kind = (value, here, words) => {
  const place = thisState(value, here, words);
  const [holder, people] = ["occupier", "occupied"].map((field) => (value instanceof Block && value.get(field) === undefined ? "" : country(field)(value, here, words)));
  if (!place || holder === undefined || people === undefined) return null;
  const who = value instanceof Block && people ? ` of ${paint(String(people), "H")}` : "";
  const during = holder ? ` while ${paint(String(holder), "H")} occupies it` : "";
  const over = value instanceof Block && value.text("clear") === "yes";
  return words.plain(`Resistance${who} in ${paint(String(place), "H")} is ${over ? "possible again" : "impossible"}${during}.`, here);
};

/** Where `teleport_armies` sends them: one place, one of several, or home. */
function destination(value: Block, here: Here, words: Words): string | undefined {
  const [place, province] = [value.get("to_state"), value.get("to_province")];
  if (/^capital$/i.test(asText(place) ?? "")) return "the capital";
  if (place === undefined && province === undefined) return value.get("to_state_array") === undefined ? "their capital" : "other states";
  const name = place === undefined ? provinceName(province, here, words) : stateName(place, here, words);
  return name && paint(name, "H");
}

const moveArmies: Kind = (value, here, words) => {
  const [from, to] = [thisState(value, here, words), value instanceof Block ? destination(value, here, words) : undefined];
  if (!(value instanceof Block) || !from || !to) return null;
  // The limit asks about whoever an army belongs to.
  const owner: Here = { ...inside(here), scope: { kind: "country", tag: null, label: "their owner" }, prev: here.scope, outer: here };
  const asked = value.block("limit") ? words.conditions(value.block("limit")!, owner) : [];
  const moves = `Armies in ${paint(String(from), "H")} are moved to ${to}`;
  return asked.length > 0 ? [{ depth: here.depth, text: `${moves}, if for their owner:` }, ...asked] : words.plain(`${moves}.`, here);
};

/** Modifiers of the ground itself, such as a fortress or a mountain pass. */
const provinceModifier = (key: string): Kind => (value, here, words) => {
  const ids = value instanceof Block ? value.block("static_modifiers")?.items().map((id) => asText(id) ?? "") : undefined;
  if (!ids?.length) return null;
  const lines = ids.flatMap((id): TipLine[] => {
    const block = words.look.modifiers.get(id);
    const title = { depth: here.depth + 1, text: paint(words.tip.nameFor(id), "H") };
    return block ? [title, ...giftLines(giftsOf(block, words, here), words, inside(inside(here)))] : [{ ...title, unsure: true }];
  });
  return withList(key, "MODIFIERLIST", {}, lines, here, words);
};

/** People: a country's manpower, or those who live in a state. */
const people: Kind = (value, here, words): TipLine[] | null => {
  const amount = numberOf(value, words, here);
  if (amount === undefined) return null;
  return words.say(here.scope.kind === "state" ? "EFFECT_MANPOWER_ADD_STATE" : "EFFECT_MANPOWER_ADD_COUNTRY", { VAL: amount }, here);
};

export const LAND_EFFECTS: Record<string, Kind> = {
  add_building_construction: addBuilding,
  set_building_level: setBuilding,
  remove_building: removeBuilding,
  damage_building: damageBuilding,
  add_offsite_building: sentence("EFFECT_ADD_OFFSITE_BUILDING", { NUMBER: number("level"), BUILDING: named("type") }),
  construct_building_in_random_province: newFacility,
  add_extra_state_shared_building_slots: buildingSlots,
  modify_building_resources: buildingOutput,
  build_railway: railway,
  build_supply_node: supplyNode,
  create_supply_node: supplyNode,

  add_resource: addResource,
  give_resource_rights: resourceRights,
  remove_resource_rights: forStates("EFFECT_REMOVE_RESOURCE_RIGHTS"),
  create_import: importResource,
  add_manpower: people,

  set_state_category: sentence("EFFECT_SET_STATE_CATEGORY", { CATEGORY: named() }),
  set_state_name: sentence("EFFECT_SET_STATE_NAME", { NAME: named("name") }),
  reset_state_name: sentence("EFFECT_RESET_STATE_NAME"),
  set_province_name: provinceRename,
  reset_province_name: (value, here, words) => {
    const name = provinceName(part(value, ["id"]), here, words);
    return name ? words.say("EFFECT_RESET_PROVINCE_NAME", { NAME: name }, here) : null;
  },
  add_victory_points: victoryPoints(false),
  set_victory_points: victoryPoints(true),
  set_demilitarized_zone: yesOrNo(sentence("EFFECT_DEMILITARIZED_ZONE"), sentence("EFFECT_NOT_DEMILITARIZED_ZONE")),

  transfer_state: forStates("EFFECT_TRANSFER_STATE"),
  transfer_state_to: forCountries("EFFECT_TRANSFER_STATE_TO"),
  set_state_owner: forStates("EFFECT_SET_STATE_OWNER"),
  set_state_owner_to: forCountries("EFFECT_SET_STATE_OWNER_TO"),
  set_state_controller: forStates("EFFECT_SET_STATE_CONTROLLER"),
  set_state_controller_to: forCountries("EFFECT_SET_STATE_CONTROLLER_TO"),
  set_province_controller: (value, here, words) => {
    const name = provinceName(value, here, words);
    return name ? words.say("EFFECT_SET_PROVINCE_CONTROLLER", { STATE: name }, here) : null;
  },
  add_state_core: forStates("EFFECT_ADD_STATE_CORE"),
  remove_state_core: forStates("EFFECT_REMOVE_STATE_CORE"),
  add_state_claim: forStates("EFFECT_ADD_STATE_CLAIM"),
  remove_state_claim: forStates("EFFECT_REMOVE_STATE_CLAIM"),
  add_core_of: forCountries("EFFECT_ADD_CORE_OF"),
  remove_core_of: forCountries("EFFECT_REMOVE_CORE_OF"),
  add_claim_by: forCountries("EFFECT_ADD_CLAIM_BY"),
  remove_claim_by: forCountries("EFFECT_REMOVE_CLAIM_BY"),
  add_contested_owner: contested("becomes"),
  remove_contested_owner: contested("is no longer"),

  add_compliance: occupation("EFFECT_ADD_COMPLIANCE", true),
  set_compliance: occupation("EFFECT_SET_COMPLIANCE", true, "H"),
  add_resistance: occupation("EFFECT_ADD_RESISTANCE", false),
  set_resistance: occupation("EFFECT_SET_RESISTANCE", false, "H"),
  add_resistance_target: resistanceTarget,
  start_resistance: startResistance,
  stop_resistance: sentence("EFFECT_CANCEL_RESISTANCE"),
  cancel_resistance: sentence("EFFECT_CANCEL_RESISTANCE"),
  force_enable_resistance: forcedResistance,
  force_disable_resistance: noResistance,
  add_province_modifier: provinceModifier("EFFECT_ADD_PROVINCE_MODIFIER"),
  remove_province_modifier: provinceModifier("EFFECT_REMOVE_PROVINCE_MODIFIER"),
  teleport_armies: moveArmies,
  // "No tooltip is built", say the game's own notes.
  set_state_province_controller: () => [],
  set_garrison_strength: sentence("EFFECT_SET_GARRISON_STRENGTH", { VALUE: number() }),
  launch_nuke: sentence("EFFECT_LAUNCH_NUKE_ON", { STATE: state("state") }),
};
