// What an idea, a trait or a dynamic modifier gives, listed the way the game
// lists it: the country's own modifiers, then those against one country, then
// research, equipment and rules. When one idea takes the place of another only
// the difference counts.
import { asNumber, asText, Block, type Value } from "./block.ts";
import { asTitle, countryName } from "./effectParts.ts";
import { effectValues } from "./effects.ts";
import { canBeYes, openModifier } from "./modifierWords.ts";
import { formatNumber, paint, toLines, type Fillings, type TipLine } from "./tooltip.ts";
import type { Here, Words } from "./words.ts";

/** One thing an idea gives. */
export interface Gift {
  /** What it belongs to when that needs a line of its own: a country, a kind
   * of equipment. Null for the country's own modifiers. */
  heading: string | null;
  kind: "modifier" | "research" | "stat" | "rule" | "text";
  /** The modifier, stat, technology, rule or localisation key. */
  name: string;
  /** 1 or 0 for a rule. */
  value: number;
}

/** Equipment stats whose line in the game's text files has another name. */
const STAT_NAMES: Record<string, string> = {
  armor_value: "COMMON_ARMOR", ap_attack: "COMMON_PIERCING", max_organisation: "COMMON_MAX_ORG", naval_speed: "NAVY_MAXIMUM_SPEED",
  naval_range: "NAVY_RANGE", strategic_attack: "AIR_BOMBING", default_morale: "ARMY_DEFAULT_MORALE", suppression: "ARMY_SUPRESSION",
  // These three are about fighting in some terrain.
  attack: "ADJUSTER_ATTACK", defence: "ADJUSTER_DEFENCE", movement: "ADJUSTER_MOVEMENT",
};
/** Of these, less is better. */
const COSTLY_STATS = /cost|consumption|weight|visibility|manpower|^combat_width$|penalty|_need_|_enemy_/;

/** The number a line of a mod file stands for; null when it hangs on a
 * variable the reader can't work out. */
function numbersOf(block: Block, words: Words, here: Here): [string, number | null][] {
  const country = words.memory.withChanges(words.tip.countryAt(here.scope) ?? words.tip.root);
  const source = block.block("modifier") ?? block;
  return effectValues(block, country.variables).map(([key, value]) => {
    const written = source.get(key);
    if (value !== 0 || asNumber(written) !== undefined) return [key, value];
    const name = asText(written) ?? "";
    if (name === "yes" && canBeYes(key)) return [key, 1];
    const known = words.memory.number(name, here.scope, here.prev);
    if (known !== undefined) return [key, known];
    return [key, words.memory.isUnclear(oneLine(key, name)) ? null : 0];
  });
}

function oneLine(key: string, value: Value): Block {
  const block = new Block();
  block.push(key, value);
  return block;
}

/** Everything a block of an idea, trait or dynamic modifier file gives. */
export function giftsOf(block: Block, words: Words, here: Here): Gift[] {
  const gifts: Gift[] = [];
  const modifiers = (from: Block, heading: string | null) => {
    for (const [name, value] of numbersOf(from, words, here)) gifts.push({ heading, kind: "modifier", name, value: value ?? NaN });
  };
  modifiers(block, null);
  const own = block.block("modifier");
  for (const part of own ? [own, block] : [block]) {
    for (const key of part.all("custom_modifier_tooltip")) gifts.push({ heading: null, kind: "text", name: asText(key) ?? "", value: 1 });
  }
  for (const target of block.blocks("targeted_modifier")) {
    const rest = new Block();
    for (const [key, value] of target.entries()) if (key !== "tag") rest.push(key, value);
    modifiers(rest, countryName(target.get("tag"), here, words) ?? "A country chosen during the game");
  }
  for (const [name, value] of block.block("research_bonus")?.entries() ?? []) {
    if (name !== null) gifts.push({ heading: null, kind: "research", name, value: words.memory.number(value, here.scope, here.prev) ?? NaN });
  }
  for (const [type, stats] of block.block("equipment_bonus")?.entries() ?? []) {
    if (type === null || !(stats instanceof Block)) continue;
    for (const [name, value] of stats.entries()) {
      const number = words.memory.number(value, here.scope, here.prev);
      if (name !== null && name !== "instant") gifts.push({ heading: equipmentName(type, words), kind: "stat", name, value: number ?? NaN });
    }
  }
  for (const [name, value] of block.block("rule")?.entries() ?? []) {
    const text = asText(value);
    if (name !== null && (text === "yes" || text === "no")) gifts.push({ heading: null, kind: "rule", name, value: text === "yes" ? 1 : 0 });
  }
  return gifts;
}

/** What a company's trait gives the equipment it designs, its production and
 * the company itself. */
export function companyGifts(trait: Block, words: Words, here: Here): Gift[] {
  return (["equipment_bonus", "production_bonus", "organization_modifier"] as const).flatMap((part) =>
    [...(trait.block(part)?.entries() ?? [])].flatMap(([name, value]): Gift[] =>
      name === null || value instanceof Block
        ? []
        : [{ heading: null, kind: part === "organization_modifier" ? "modifier" : "stat", name, value: words.memory.number(value, here.scope, here.prev) ?? NaN }]));
}

/** What changes when `before` makes way for `after`. */
export function difference(before: readonly Gift[], after: readonly Gift[]): Gift[] {
  const idOf = ({ heading, kind, name }: Gift) => `${heading} ${kind} ${name}`;
  const old = new Map(before.map((gift) => [idOf(gift), gift]));
  const changes = after.flatMap((gift) => {
    const was = old.get(idOf(gift));
    old.delete(idOf(gift));
    if (!was) return [gift];
    if (gift.kind === "rule") return was.value === gift.value ? [] : [gift];
    return gift.kind === "text" ? [] : [{ ...gift, value: gift.value - was.value }];
  });
  // What only the old one had goes away. Its own sentences don't say so.
  for (const gift of old.values()) {
    if (gift.kind === "rule") changes.push({ ...gift, value: 1 - gift.value });
    else if (gift.kind !== "text") changes.push({ ...gift, value: -gift.value });
  }
  return changes;
}

export function giftLines(gifts: readonly Gift[], words: Words, here: Here): TipLine[] {
  const lines: TipLine[] = [];
  const headings = [...new Set(gifts.map((gift) => gift.heading))];
  for (const heading of headings) {
    const depth = heading === null ? here.depth : here.depth + 1;
    const own = gifts.filter((gift) => gift.heading === heading).flatMap((gift) => giftLine(gift, words, { ...here, depth }));
    if (heading !== null && own.length > 0) lines.push({ depth: here.depth, text: `${paint(heading, "Y")}:` });
    lines.push(...own);
  }
  return lines;
}

function giftLine({ kind, name, value }: Gift, words: Words, here: Here): TipLine[] {
  const { tip } = words;
  if (Number.isNaN(value)) return [{ depth: here.depth, text: openModifier(name, words.tip), unsure: true }];
  const line = (text: string): TipLine[] => [{ depth: here.depth, text }];
  switch (kind) {
    case "text": {
      const said = tip.line(name, {}, here.scope, here.prev);
      return said ? toLines(said, here.depth, true) : [];
    }
    case "modifier": return tip.modifierLines([[name, value]], here.depth);
    case "rule": return line(ruleText(name, value === 1, words));
    case "research": return value === 0 ? [] : line(`${tip.nameFor(name)} research speed: ${formatNumber(value, "+=%")}`);
    case "stat": return value === 0 ? [] : line(`${statName(name, words)}: ${formatNumber(value, COSTLY_STATS.test(name) ? "-=%" : "+=%")}`);
  }
}

/** `can_create_factions = yes` → "Can Create Factions: Yes" */
export function ruleText(rule: string, allowed: boolean, words: Words): string {
  return `${words.tip.nameFor(rule, rule.toUpperCase())}: ${allowed ? "§GYes§!" : "§RNo§!"}`;
}

function statKeys(stat: string): string[] {
  const upper = STAT_NAMES[stat] ?? stat.toUpperCase();
  return ["STAT_", "STAT_COMMON_", "STAT_ARMY_", "STAT_NAVY_", "STAT_AIR_", "MODIFIER_", "BONUS_"].map((start) => start + upper);
}

const statName = (stat: string, words: Words): string =>
  words.tip.nameFor(stat, ...statKeys(stat)).replace(/§./g, "").replace(/:\s*$/, "").trim();

/** How a change of a unit's stat looks. For some the game's text files say so:
 * STAT_ARMY_ENTRENCHMENT_MOD_VALUE: "$VALUE|=+2%$". */
function unitStatFormat(stat: string, words: Words): string {
  const keys = statKeys(stat).flatMap((key) => [`${key}_SUBUNIT_MOD_VALUE`, `${key}_MOD_VALUE`]);
  const own = keys.map((key) => words.tip.world.defs.loc.raw(key)).find((line) => line !== undefined);
  const format = /\$VALUE\|([^$]+)\$/.exec(own ?? "")?.[1];
  return format ?? `${COSTLY_STATS.test(stat) ? "-" : "+"}=${STATS_IN_POINTS.test(stat) ? "" : "%"}`;
}

/** Countries can have their own name for a kind of equipment. */
export const equipmentName = (type: string, words: Words): string => words.tip.nameFor(type, `${words.tip.root.tag}_${type}`, type);

/** The advisor behind an id, whichever way the mod writes advisors. */
export function traitsOf(block: Block): string[] {
  const traits = block.get("traits");
  if (!(traits instanceof Block)) return asText(traits) ? [asText(traits)!] : [];
  // `traits = { X Y }`; some write `traits = { X = yes }`.
  return [...traits.entries()].map(([key, value]) => key ?? asText(value) ?? "").filter(Boolean);
}

export const traitName = (trait: string, words: Words): string =>
  words.tip.nameFor(trait, words.look.unitTraits.get(trait)?.text("name") ?? words.tip.world.defs.traits.get(trait)?.text("name") ?? trait);

/** What a leader's, advisor's or general's trait gives. */
export function traitGifts(trait: string, words: Words, here: Here): Gift[] {
  const { traits } = words.tip.world.defs;
  const block = traits.get(trait) ?? words.look.unitTraits.get(trait);
  if (!block) return [];
  const gifts = giftsOf(block, words, here);
  // Traits of generals keep theirs in blocks of their own.
  for (const part of ["non_shared_modifier", "corps_commander_modifier", "field_marshal_modifier"]) {
    const more = block.block(part);
    if (more) gifts.push(...giftsOf(more, words, here));
  }
  return gifts;
}

/** Stats of a unit that change by points and not by percent, where no text file says how. */
const STATS_IN_POINTS = /^(combat_width|max_organisation|max_strength|supply_consumption|weight|training_time|manpower)$/;

/** Better stats of a kind of unit, in some terrain too, or for the units it
 * fights next to. */
export function unitLines(heading: string, block: Block, words: Words, here: Here): TipLine[] {
  const found = [...block.entries()].flatMap(([name, value]): TipLine[] => {
    if (name === null || value instanceof Block || NOT_STATS.has(name)) return [];
    const number = words.memory.number(value, here.scope, here.prev);
    if (number === undefined) return [{ depth: here.depth + 1, text: name, unsure: true }];
    return number === 0 ? [] : [{ depth: here.depth + 1, text: `${statName(name, words)}: ${formatNumber(number, unitStatFormat(name, words))}` }];
  });
  const lines = found.length > 0 ? [{ depth: here.depth, text: `${paint(heading, "Y")}:` }, ...found] : [];
  for (const [key, inner] of block.entries()) {
    if (key === null || !(inner instanceof Block)) continue;
    const others = key === "battalion_mult" ? inner.text("category") : undefined;
    lines.push(...unitLines(others ? `${words.tip.nameFor(others)} in the same division as ${heading}` : `${heading}, ${words.tip.nameFor(key)}`, inner, words, here));
  }
  return lines;
}
/** What else stands among the stats. */
const NOT_STATS: ReadonlySet<string> = new Set(["name", "category", "add"]);

/** What a technology gives: to the country, to kinds of units, and what it
 * makes available. */
export function techLines(technology: Block, words: Words, here: Here): TipLine[] {
  const { tip } = words;
  const own = new Block();
  const lines: TipLine[] = [];
  for (const [key, value] of technology.entries()) {
    if (key === null || NOT_GIVEN.has(key)) continue;
    if (!(value instanceof Block)) own.push(key, value);
    else if (/^enable_(equipments|subunits|equipment_modules|tactic|building)$/.test(key)) {
      const names = (key === "enable_building" ? [value.text("building")] : value.items().map((item) => asText(item)));
      const list = names.filter((name) => name !== undefined).map((name) => paint(tip.nameFor(name), "Y"));
      if (list.length > 0) lines.push({ depth: here.depth, text: `Unlocks: ${list.join(", ")}` });
    } else if (key === "on_research_complete") lines.push(...words.effects(value, here));
    else lines.push(...unitLines(tip.nameFor(key), value, words, here));
  }
  return [...tip.modifiersIn(own, here.depth), ...lines];
}

/** Parts of a technology that are about researching it. */
const NOT_GIVEN: ReadonlySet<string> = new Set([
  "research_cost", "start_year", "allow", "allow_branch", "path", "folder", "ai_will_do", "ai_research_weights", "categories", "sub_technologies", "xor", "XOR",
  "dependencies", "special_project_specialization", "show_equipment_icon", "show_effect_as_desc", "sub_tech_index", "xp_research_type", "xp_boost_cost",
  "xp_research_bonus", "xp_unlock_cost", "doctrine", "doctrine_name", "desc", "name", "is_special_project_tech", "force_use_small_tech_layout",
]);

/** An idea's own gifts and those of its traits. */
export function ideaGifts(idea: Block, words: Words, here: Here): Gift[] {
  return [...giftsOf(idea, words, here), ...traitsOf(idea).flatMap((trait) => traitGifts(trait, words, here))];
}

/** Stands where a sentence has a place for a whole list. */
const LIST = "\u0001";

/** One of the game's sentences with a list inside, such as "Gains National
 * Spirit X, which grants ($DESC$)." The list goes below it, a line each; with
 * nothing to list, the sentence ends before it. */
export function withList(key: string, place: string, fillings: Fillings, list: readonly TipLine[], here: Here, words: Words): TipLine[] | null {
  const said = words.tip.line(key, { ...fillings, [place]: LIST }, here.scope, here.prev);
  if (!said) return null;
  const [before, after = ""] = said.text.split(LIST);
  // "Gains X which grants (" and ") for 180 days."
  const [, start, joint = ""] = /^([\s\S]*?)(,?\s+(?:which|with the effect|that)\b[^\n]*?)?[\s:(-]*$/.exec(before) ?? [];
  const end = after.replace(/^[\s)]+/, "").replace(/[.\s)]+$/, "");
  const head = [start ?? before, end].filter(Boolean).join(" ").trim();
  const text = list.length > 0 ? asTitle(head + joint) : `${head.replace(/[.:]$/, "")}.`;
  return [...toLines({ text, sure: said.sure }, here.depth), ...list];
}

/** One step further in, for the lines of a list. */
export const inside = (here: Here): Here => ({ ...here, depth: here.depth + 1 });
