// Conditions that look at another country, state or person, or at a group of
// them, and the title above what must be true there.
import { asText, Block, type Value } from "./block.ts";
import { plainName } from "./definitions.ts";
import { listOf, paint, type Scope } from "./tooltip.ts";
import type { Here, Step, Words } from "./words.ts";

/** Keys of such a block that steer it and are not conditions. */
const STEERING: ReadonlySet<string> = new Set([
  "tooltip", "count", "target", "original_tag_to_check", "array", "value", "index", "collection", "display_individual_scopes",
  "include_invisible",
]);
/** Only `any_state_in` says with these where to look. In every other group
 * `region = 130` is a condition like any other. */
const STEERING_STATE_IN: ReadonlySet<string> = new Set([...STEERING, "region", "strategic_region", "continent", "ai_area"]);

const COUNTRY: Scope = { kind: "country", tag: null };
const STATE: Scope = { kind: "state", id: null };
const PERSON: Scope = { kind: "character", name: null };
const OTHER: Scope = { kind: "other" };

/** One of a group, and the title for any and for all of them: the game's
 * sentence, or our own where it has none. */
type Group = [scope: Scope, any: string, all: string];

const usual = (scope: Scope, name: string): Group => [scope, `TRIGGER_ANY_${name}_STARTS`, `TRIGGER_ALL_${name}_STARTS`];

const GROUPS: Record<string, Group> = {
  country: usual(COUNTRY, "COUNTRY"),
  other_country: usual(COUNTRY, "OTHER_COUNTRY"),
  neighbor_country: usual(COUNTRY, "NEIGHBOR_COUNTRY"),
  home_area_neighbor_country: [COUNTRY, "TRIGGER_ANY_HOME_AREA_NEIGHBOR_COUNTRY_STARTS", "All neighbor countries in the home area"],
  allied_country: usual(COUNTRY, "ALLIED_COUNTRY"),
  enemy_country: usual(COUNTRY, "ENEMY_COUNTRY"),
  occupied_country: usual(COUNTRY, "OCCUPIED_COUNTRY"),
  subject_country: [COUNTRY, "TRIGGER_ANY_SUBJECT_COUNTRY_STARTS", "TRIGGER_ALL_SUBJECT_COUNTRIES_STARTS"],
  guaranteed_country: [COUNTRY, "TRIGGER_ANY_GUARANTEED_COUNTRY", "TRIGGER_ALL_GUARANTEED_COUNTRIES"],
  possible_country: [COUNTRY, "Any country, existing or not", "All countries, existing or not"],
  faction_member: [COUNTRY, "Any faction member", "All faction members"],
  country_with_core: [COUNTRY, "TRIGGER_ANY_COUNTRY_WITH_CORE_STARTS", "All countries with state core"],
  claimant: [COUNTRY, "Any country with claim on the state", "All countries with claim on the state"],
  state: usual(STATE, "STATE"),
  owned_state: usual(STATE, "OWNED_STATE"),
  controlled_state: usual(STATE, "CONTROLLED_STATE"),
  core_state: usual(STATE, "CORE_STATE"),
  neighbor_state: usual(STATE, "NEIGHBOR_STATE"),
  claimed_state: [STATE, "Any claimed state", "All claimed states"],
  character: usual(PERSON, "CHARACTER"),
  unit_leader: usual(PERSON, "UNIT_LEADER"),
  army_leader: usual(PERSON, "ARMY_LEADER"),
  navy_leader: usual(PERSON, "NAVY_LEADER"),
  operative_leader: usual(PERSON, "OPERATIVE_LEADER"),
  scientist: [PERSON, "TRIGGER_SCIENTIST_ANY_STARTS", "TRIGGER_SCIENTIST_ALL_STARTS"],
  active_scientist: usual(PERSON, "ACTIVE_SCIENTIST"),
  military_industrial_organization: [OTHER, "TRIGGER_MIO_ANY_ORGANIZATION_STARTS", "TRIGGER_MIO_ALL_ORGANIZATION_STARTS"],
  purchase_contract: [OTHER, "TRIGGER_IM_CONTRACT_ANY_STARTS", "TRIGGER_IM_CONTRACT_ALL_STARTS"],
  country_division: [OTHER, "TRIGGER_ANY_ARMY_STARTS", "All Divisions"],
  army: [OTHER, "TRIGGER_ANY_ARMY_STARTS", "All Divisions"],
  state_division: [OTHER, "TRIGGER_ANY_STATE_ARMY_STARTS", "All State Divisions"],
  state_army: [OTHER, "TRIGGER_ANY_STATE_ARMY_STARTS", "All State Divisions"],
};

/** The game's own arrays that hold one of the groups above. */
const ARRAYS: Record<string, string> = {
  "global.countries": "country", "global.states": "state", allies: "allied_country", enemies: "enemy_country", neighbors: "neighbor_country",
  subjects: "subject_country", faction_members: "faction_member", owned_states: "owned_state", controlled_states: "controlled_state",
  core_states: "core_state",
};
const MAJORS: Group = [COUNTRY, "Any major country", "All major countries"];

const sayName = (key: string, words: Words): string => words.tip.line(key)?.text ?? key;

/** `{ GER SOV }`, `GER`, or a list the mod wrote down: `constant:group.name`,
 * which some write `constant:group:name`. */
const targetsOf = (value: Value | undefined, words: Words): string[] =>
  listOf(value ?? "").flatMap((word) =>
    /^constant:/i.test(word) ? (words.look.constants.get(word.slice(9).replaceAll(":", ".")) ?? word).split(" ") : [word]);

/** The names of those, or null when one of them isn't known. */
function namesOf(value: Value | undefined, here: Here, words: Words): string | null {
  const names = targetsOf(value, words).map((word) => words.tip.scopeName(words.scopeOf(word, here)));
  return names.length > 0 && names.every((name) => name !== null) ? names.map((name) => paint(name!, "Y")).join(", ") : null;
}

/** Groups that say themselves who belongs to them. Undefined: not one of these. */
function namedGroup(kind: string, block: Block, here: Here, words: Words): Group | null | undefined {
  const say = (scope: Scope, name: string | null, place: string, any: string, all: string): Group | null => {
    const title = (key: string) => words.tip.line(key, { [place]: name ?? "" })?.text ?? key.replace("{}", name ?? "");
    return name === null && !hasOwnTitle(block, here, words) ? null : [scope, title(any), title(all)];
  };
  switch (kind) {
    case "state_of": return say(STATE, namesOf(block.get("target"), here, words), "STATES", "TRIGGER_ANY_STATES_OF_STARTS", "All of ({})");
    case "country_of":
    case "other_country_of":
      return say(COUNTRY, namesOf(block.get("target"), here, words), "COUNTRIES", "TRIGGER_ANY_COUNTRY_OF_STARTS", "TRIGGER_ALL_COUNTRY_OF_STARTS");
    case "country_with_original_tag":
      // Without one it is about the country spoken of.
      return sameTag(namesOf(block.get("original_tag_to_check") ?? "THIS", here, words));
    case "country_with_original_tag_of":
    case "other_country_with_original_tag_of":
      return sameTag(namesOf(block.get("target"), here, words));
    case "state_in": {
      const region = block.text("strategic_region") ?? block.text("region");
      const name = words.tip.line(region ? `STRATEGICREGION_${region}` : block.text("continent"))?.text;
      return say(STATE, name ?? null, "NAME", "TRIGGER_ANY_STATE_IN_STARTS", "All states in {}");
    }
    case "of_scopes": return arrayGroup(block, here, words);
    case "collection_element": return collectionGroup(block, here, words);
  }
  return undefined;

  function sameTag(name: string | null): Group | null {
    return say(COUNTRY, name, "COUNTRY", "TRIGGER_ANY_COUNTRY_WITH_ORIGINAL_TAG", "TRIGGER_ALL_COUNTRY_WITH_ORIGINAL_TAG");
  }
}

/** The mod has written a title itself. */
const hasOwnTitle = (block: Block, here: Here, words: Words): boolean => words.tip.bound(block.get("tooltip"), here.scope, here.prev) !== undefined;

/** What an array of the mod holds: its name says it, if that can be read. */
function arrayGroup(block: Block, here: Here, words: Words): Group | null {
  const array = block.text("array") ?? "";
  const plain = array.replace(/^(ROOT|THIS)\./i, "");
  if (/^(global\.)?majors$/i.test(plain)) return MAJORS;
  if (Object.hasOwn(ARRAYS, plain)) return GROUPS[ARRAYS[plain]];
  const name = readable(plain.replace(/^global\./i, "").replace(/^[A-Z][A-Z0-9]{2}\./, ""));
  if (name === null && !hasOwnTitle(block, here, words)) return null;
  const known = words.memory.list(array)?.[0];
  const scope = typeof known === "object" ? known : typeof known === "number" ? STATE : guess(block);
  const list = paint(name ?? "", "Y");
  return [scope.kind === "state" ? STATE : COUNTRY, `Any in the list ${list}`, `All in the list ${list}`];
}

function collectionGroup(block: Block, here: Here, words: Words): Group | null {
  const name = collectionName(block.get("collection"), here, words);
  if (name === null && !hasOwnTitle(block, here, words)) return null;
  const title = (key: string) => words.tip.line(key, { COLLECTION: name ?? "" })?.text ?? name ?? "";
  return [guess(block), title("TRIGGER_ANY_COLLECTION_ELEMENT_STARTS"), title("TRIGGER_ALL_COLLECTION_ELEMENTS_STARTS")];
}

/** `collection:some_id`, `game:all_majors`, or put together on the spot. */
export function collectionName(value: Value | undefined, here: Here, words: Words): string | null {
  const { tip, look } = words;
  const say = (key: string | undefined): string | null => {
    const raw = key === undefined ? undefined : tip.world.defs.loc.raw(key);
    return raw === undefined ? null : tip.fill(raw.replace(/\[Country\./gi, "[THIS."), {}, here.scope, here.prev).text;
  };
  if (value instanceof Block) {
    const steps = value.block("operators");
    // More than one step narrows it down in a way its name doesn't tell.
    return say(value.text("name")) ?? (steps?.size === 1 && steps.keys[0] === null ? say(`COLLECTION_OP_${asText(steps.values[0])?.toUpperCase()}`) : null);
  }
  const [, from, id] = /^(\w+):(.+)$/.exec(asText(value) ?? "") ?? [];
  if (from === "game") return say(`COLLECTION_${id.toUpperCase()}`) ?? (id === "all_majors" ? "major country" : null);
  return say(look.names.get(id ?? asText(value) ?? ""));
}

/** An id that is clearly made of words: `saved_the_king`, not `x_tmp2`. */
export function readable(id: string): string | null {
  const parts = id.replace(/^[A-Z][A-Z0-9]{2}_/, "").split("_").filter(Boolean);
  return parts.length > 0 && parts.some((part) => /^[A-Za-z]{4,}$/.test(part)) && parts.every((part) => /^([A-Za-z]{2,}|a|\d{4})$/.test(part))
    ? plainName(id.replace(/^[A-Z][A-Z0-9]{2}_/, ""))
    : null;
}

/** Of someone nobody can name, the conditions tell whether it is a state. */
function guess(block: Block): Scope {
  const about = /^(is_(fully_|owned_and_)?(owned|controlled|core|claimed|coastal|capital|demilitarized|on_continent)\w*|state|region|compliance|resistance|impassable|has_state_\w+|infrastructure|free_building_slots)$/i;
  const inside = (part: Block): boolean => [...part.entries()].some(([key, value]) =>
    key !== null && (about.test(key) || (/^(or|and|not)$/i.test(key) && value instanceof Block && inside(value))));
  return inside(block) ? STATE : COUNTRY;
}

function groupStep(isAny: boolean, [scope, any, all]: Group, block: Block, skip: ReadonlySet<string>, here: Here, words: Words): Step | null {
  const { tip } = words;
  const not = here.not ?? false;
  const step = (title: string, more?: Partial<Step>): Step => ({ scope, title: `${title.trim().replace(/[.:\s]+$/, "")}:`, skip, ...more });
  const own = tip.bound(block.get("tooltip"), here.scope, here.prev);
  if (own) {
    // The mod's own title stands above the conditions as they are written.
    const opposite = not ? tip.bound(block.get("tooltip"), here.scope, here.prev, "_NOT") : undefined;
    return step(not && !opposite ? `Not: ${own.text}` : (opposite ?? own).text, { not: false });
  }
  const asked = isAny ? (block.text("count") ?? "1") : "1";
  const count = /^[<>]/.test(asked) ? undefined : words.memory.number(asked, here.scope, here.prev);
  // How many it must be can't be read: "any" would be wrong.
  if (count === undefined) return null;
  if (count > 1) {
    // "All countries", but "All of (A, B, C)" without the "all of".
    const everyone = sayName(all, words).replace(/^All of /, "").replace(/^All /, "all ");
    return step(`${not ? "Fewer than" : "At least"} ${paint(String(count), "Y")} of ${everyone}`, { not: false });
  }
  // Not one of them fits: all of them do not.
  return step(sayName(isAny !== not ? any : all, words));
}

/** Whoever it is at the time; naming today's owner would be wrong tomorrow. */
const TITLES: Record<string, string> = {
  owner: "TRIGGER_OWNER", controller: "TRIGGER_CONTROLLER", overlord: "TRIGGER_OVERLORD", occupied: "TRIGGER_OCCUPIED",
  faction_leader: "TRIGGER_FACTION_LEADER", capital: "TRIGGER_CAPITAL", capital_scope: "TRIGGER_CAPITAL",
};

/** Scopes whose name leaves out what they are, for a title of their own. */
const MADE_UP = /^(event_target|var):/i;

const samePlace = (a: Scope, b: Scope): boolean =>
  (a.kind === "country" && b.kind === "country" && a.tag !== null && a.tag === b.tag) ||
  (a.kind === "state" && b.kind === "state" && a.id !== null && a.id === b.id);

export function conditionScope(key: string, block: Block, here: Here, words: Words): Step | null {
  const [, which, kind] = /^(any|all)_(.+?)s?$/.exec(key.toLowerCase()) ?? [];
  if (kind) {
    // `any_of_scopes`, `all_collection_elements`: only some end in an s.
    const full = kind === "of_scope" ? "of_scopes" : kind;
    const group = namedGroup(full, block, here, words) ?? (Object.hasOwn(GROUPS, full) ? GROUPS[full] : null);
    if (group) return groupStep(which === "any", group, block, full === "state_in" ? STEERING_STATE_IN : STEERING, here, words);
  }
  // `var:608.owner` is the same as `608.owner`.
  const place = key.replace(/^var:(?=\w+\.(owner|controller|overlord|capital|faction_leader)$)/i, "");
  const scope = words.scopeOf(place, here);
  if (/^this$/i.test(key) || samePlace(scope, here.scope)) return { scope, title: null };
  const [, from, last] = /^(?:(.+)\.)?(\w+)$/.exec(place.toLowerCase()) ?? [];
  if (last !== undefined && Object.hasOwn(TITLES, last)) {
    const whose = from === undefined ? null : words.tip.scopeName(words.scopeOf(place.slice(0, from.length), here));
    const title = sayName(TITLES[last], words);
    return { scope, title: `${paint(whose === null ? title : `${title} (${whose})`, "Y")}:` };
  }
  const name = words.tip.scopeName(scope);
  if (scope.kind === "other") return unknownScope(key, block, words);
  return { scope, title: `${paint(name ?? (scope.kind === "character" ? "That person" : `That ${scope.kind}`), "Y")}:` };
}

/** An organization or project, or a target only the running game knows. */
function unknownScope(key: string, block: Block, words: Words): Step | null {
  const thing = key.replace(/^(mio|sp):/i, "");
  if (thing !== key) return { scope: OTHER, title: `${paint(words.tip.nameFor(thing, words.look.names.get(thing) ?? thing), "Y")}:` };
  if (!MADE_UP.test(key)) return null;
  const name = readable(key.replace(MADE_UP, "").replace(/^(global|[A-Z][A-Z0-9]{2})\./, ""));
  return name === null ? null : { scope: guess(block), title: `${paint(name, "Y")} (chosen during the game):` };
}
