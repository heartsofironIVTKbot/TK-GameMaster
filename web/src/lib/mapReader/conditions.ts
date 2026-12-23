// Answers the game's "is this true for this country?" conditions, as far as
// a map needs them. Used for texts that pick their wording and for the
// opening moves mods make on day one.
import { asNumber, asText, Block, type Value } from "./block.ts";
import type { Definitions } from "./definitions.ts";
import type { SaveCountry, SaveData } from "./saveData.ts";

export interface World {
  save: SaveData;
  defs: Definitions;
  /** State → continent; only known when reading the mod's map files. */
  continentOf?: ReadonlyMap<number, string>;
}

/** true / false, or null when the reader cannot know. */
export type Answer = boolean | null;

const not = (answer: Answer): Answer => (answer === null ? null : !answer);

function every(answers: Answer[]): Answer {
  if (answers.includes(false)) return false;
  return answers.includes(null) ? null : true;
}

function some(answers: Answer[]): Answer {
  if (answers.includes(true)) return true;
  return answers.includes(null) ? null : false;
}

export function holds(trigger: Block, country: SaveCountry, world: World, depth = 0): Answer {
  return every([...trigger.entries()].map(([key, value]) => (key === null ? null : check(key, value, country, world, depth))));
}

function check(key: string, value: Value, country: SaveCountry, world: World, depth: number): Answer {
  const text = asText(value) ?? "";
  const yes = (fact: boolean) => fact === (text !== "no");
  const inside = value instanceof Block ? value : null;
  switch (key.toLowerCase()) {
    case "and":
    case "root":
    case "this":
    case "hidden_trigger":
      return inside && holds(inside, country, world, depth);
    case "or":
      return inside && some([...inside.entries()].map(([k, v]) => (k === null ? null : check(k, v, country, world, depth))));
    case "not":
      return not(inside && some([...inside.entries()].map(([k, v]) => (k === null ? null : check(k, v, country, world, depth)))));
    case "always":
      return text === "yes";
    case "tag":
      return country.tag === text;
    case "original_tag":
      return country.originalTag === text;
    case "has_government":
      return country.rulingParty === text;
    case "has_cosmetic_tag":
      return country.cosmeticTag === text;
    case "has_country_flag":
      return inside ? country.flags.has(inside.text("flag") ?? "") : country.flags.has(text);
    case "has_idea":
      return country.ideas.includes(text);
    case "has_dynamic_modifier":
      return inside && country.dynamicModifiers.some((entry) => entry.key === inside.text("modifier"));
    case "has_dlc":
      return true;
    case "has_completed_focus":
      return country.focuses.has(text);
    case "is_subject":
      return yes(country.overlord !== null);
    case "is_subject_of":
      return country.overlord === text;
    case "has_autonomy_state":
      return country.autonomy === text;
    case "has_war":
      return yes(country.attacking || country.defending);
    case "is_in_faction":
      return yes(world.save.factions.some((faction) => faction.members.includes(country.tag)));
    case "has_country_leader": {
      const leader = country.parties.find((party) => party.key === country.rulingParty)?.leader;
      if (!inside || !leader) return null;
      const wanted = inside.text("character") ?? inside.text("name");
      return wanted === leader.token || wanted === leader.name;
    }
    case "exists":
    case "country_exists":
      return key === "exists" ? yes(true) : world.save.countries.has(text);
    case "has_game_rule": {
      if (!inside) return null;
      const rule = inside.text("rule") ?? "";
      // A rule missing from the save was left on its default.
      const option = world.save.gameRules[rule] ?? world.defs.defaultRules.get(rule);
      return option === undefined ? null : option === inside.text("option");
    }
    case "check_variable":
      return inside && checkVariable(inside, country);
    case "date":
    case "has_start_date":
      return compareDates(world.save.date, text);
    case "is_ai":
      return yes(country.tag !== world.save.player);
    case "is_dynamic_country":
      return yes(country.tag !== country.originalTag);
    case "capital_scope":
      return inside && inside.keys.length === 1 && inside.keys[0] === "is_on_continent"
        ? check("is_on_continent", inside.values[0], country, world, depth)
        : null;
    case "is_on_continent": {
      const continent = world.continentOf?.get(country.capital ?? -1);
      return continent === undefined ? null : continent === text;
    }
    case "owns_state":
      return world.save.states.some((state) => state.id === Number(text) && state.owner === country.tag);
    case "is_puppet":
      return yes(country.overlord !== null && world.defs.puppetTypes.get(country.autonomy ?? "")?.isPuppet !== false);
  }
  if (inside && /^[A-Z][A-Z0-9]{2}$/.test(key)) {
    const other = world.save.countries.get(key);
    return other ? holds(inside, other, world, depth) : false;
  }
  const scripted = world.defs.scriptedTriggers.get(key);
  if (scripted && !inside && depth < 6) {
    const answer = holds(scripted, country, world, depth + 1);
    return text === "no" ? not(answer) : answer;
  }
  return null;
}

/** `>1936.1.1` style comparisons. */
function compareDates(now: string | null, test: string): Answer {
  const parts = /^([<>]?)=?(\d+)\.(\d+)\.(\d+)/.exec(test);
  const today = /^(\d+)\.(\d+)\.(\d+)/.exec(now ?? "");
  if (!parts || !today) return null;
  const left = Number(today[1]) * 10000 + Number(today[2]) * 100 + Number(today[3]);
  const right = Number(parts[2]) * 10000 + Number(parts[3]) * 100 + Number(parts[4]);
  if (parts[1] === "<") return left < right;
  if (parts[1] === ">") return left > right;
  return left === right;
}

function checkVariable(test: Block, country: SaveCountry): Answer {
  const read = (word: string | undefined) =>
    word === undefined ? undefined : (asNumber(word) ?? country.variables[word.toLowerCase()] ?? country.variables[word] ?? 0);
  const [first, raw] = [...test.entries()][0] ?? [];
  if (!first || raw === undefined) return null;
  if (first === "var") {
    const left = read(test.text("var"));
    const right = read(test.text("value"));
    if (left === undefined || right === undefined) return null;
    switch (test.text("compare")) {
      case "less_than": return left < right;
      case "less_than_or_equals": return left <= right;
      case "greater_than": return left > right;
      case "greater_than_or_equals": return left >= right;
      case "not_equals": return left !== right;
      default: return left === right;
    }
  }
  const comparison = /^([<>]=?)?(.+)$/.exec(asText(raw) ?? "");
  const left = read(first);
  const right = read(comparison?.[2]);
  if (!comparison || left === undefined || right === undefined) return null;
  if (comparison[1] === "<") return left < right;
  if (comparison[1] === ">") return left > right;
  return Math.abs(left - right) < 1e-6;
}
