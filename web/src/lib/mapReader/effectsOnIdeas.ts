// Effects that give or take national spirits, laws, advisors, modifiers of
// every kind, opinions, and what happens to a country's people.
import { asText, Block, type Value } from "./block.ts";
import { countryName, each, number, numberOf, part, sentence, thisCountry, timeSpan, type Get } from "./effectParts.ts";
import {
  difference, giftLines, giftsOf, ideaGifts, inside, traitGifts, traitName, traitsOf, withList, type Gift,
} from "./ideaWords.ts";
import { versionsOf } from "./lookups.ts";
import { listOf, paint, type Fillings, type TipLine } from "./tooltip.ts";
import type { Here, Kind, Words } from "./words.ts";

// ---- National spirits, laws and advisors: all three are "ideas".

const ideaName = (id: string, words: Words): string => words.tip.nameFor(id, words.tip.world.defs.ideas.get(id)?.block.text("name") ?? id);

export const personName = (token: string, words: Words): string => {
  const character = words.look.characters.get(token.toLowerCase());
  const name = character && versionsOf(character).map((version) => version.text("name")).find((text) => text !== undefined);
  return words.tip.nameFor(token, name ?? token);
};

/** The game doesn't mention more room for command power with an advisor. */
const advisorLines = (role: Block, here: Here, words: Words): TipLine[] =>
  giftLines(ideaGifts(role, words, here).filter(({ name }) => name !== "command_cap_increase"), words, here);

/** "Gains National Spirit X, which grants:" with what it grants below. */
function gainIdea(id: string, here: Here, words: Words): TipLine[] | null {
  const { ideas, spiritCategories } = words.tip.world.defs;
  const advisor = words.look.advisors.get(id);
  if (advisor) return withList("EFFECT_ASSIGN_ADVISOR", "DESC", { NAME: personName(advisor.character, words) }, advisorLines(advisor.role, inside(here), words), here, words);
  const idea = ideas.get(id);
  if (!idea) return null;
  const lines = giftLines(ideaGifts(idea.block, words, here), words, inside(here));
  // Hidden ones have no place in the country's window, and mostly no name.
  if (idea.category === "hidden_ideas" && (lines.length === 0 || !words.tip.has(idea.block.text("name") ?? id))) return [];
  const law = `EFFECT_CHANGE_LAW_${idea.category}`;
  const usual = spiritCategories.has(idea.category) ? "EFFECT_ADD_IDEA_NATIONAL_SPIRIT_TOOLTIP_DETAILED" : "EFFECT_ADD_IDEA_DETAILED";
  const key = words.tip.has(law) ? law : usual;
  return withList(key, "DESC", { NAME: ideaName(id, words) }, lines, here, words);
}

function loseIdea(id: string, here: Here, words: Words): TipLine[] | null {
  const { ideas, spiritCategories } = words.tip.world.defs;
  const advisor = words.look.advisors.get(id);
  if (advisor) return withList("EFFECT_DEACTIVATE_ADVISOR", "DESC", { NAME: personName(advisor.character, words) }, advisorLines(advisor.role, inside(here), words), here, words);
  const idea = ideas.get(id);
  if (idea?.category === "hidden_ideas" && !words.tip.has(idea.block.text("name") ?? id)) return [];
  const spirit = !idea || spiritCategories.has(idea.category);
  return words.say(spirit ? "EFFECT_REMOVE_IDEA_NATIONAL_SPIRIT" : "EFFECT_REMOVE_IDEA", { NAME: spirit ? ideaName(id, words) : paint(ideaName(id, words), "Y") }, here);
}

/** An idea as its id, or in a variable that holds the id. */
function ideaId(value: Value | undefined, here: Here, words: Words): string | undefined {
  const text = asText(value);
  if (text === undefined) return undefined;
  const { ideas } = words.tip.world.defs;
  if (ideas.has(text)) return ideas.named(text);
  if (words.look.advisors.has(text)) return words.look.advisors.named(text);
  const known = /^(var|token):|^[^:]*$/i.test(text) ? words.memory.read(text, here.scope, here.prev) : undefined;
  return typeof known === "string" ? known : text;
}

const eachIdea = (one: (id: string, here: Here, words: Words) => TipLine[] | null): Kind =>
  each((id, here, words) => one(ideaId(id, here, words) ?? id, here, words));

const showIdea = eachIdea((id, here, words) => {
  const idea = words.tip.world.defs.ideas.get(id)?.block;
  const advisor = words.look.advisors.get(id);
  if (!idea && !advisor) return null;
  const lines = idea ? giftLines(ideaGifts(idea, words, here), words, inside(here)) : advisorLines(advisor!.role, inside(here), words);
  return withList("EFFECT_SHOW_IDEA_TOOLTIP_DETAILED", "DESC", { NAME: advisor ? personName(advisor.character, words) : ideaName(id, words) }, lines, here, words);
});

/** "Modify X by" with only what changes, or "Replace X with Y". */
const swapIdeas: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [out, into] = ["remove_idea", "add_idea"].map((key) => ideaId(value.get(key), here, words));
  const { ideas } = words.tip.world.defs;
  const [before, after] = [out, into].map((id) => ideas.get(id ?? "")?.block);
  if (out === undefined || into === undefined || !after) return null;
  const [oldName, newName] = [ideaName(out, words), ideaName(into, words)];
  const ending = durationEnding(value, here, words, oldName === newName);
  if (!ending) return null;
  const changes = difference(before ? ideaGifts(before, words, here) : [], ideaGifts(after, words, here));
  const key = `EFFECT_SWAP_IDEAS_${oldName === newName ? "MODIFY" : "REPLACE"}`;
  return changed(key, ending, { REMOVE: oldName, ADD: newName }, changes, here, words);
};

/** A swap can also set, clear or lengthen how long the idea lasts. */
function durationEnding(value: Block, here: Here, words: Words, same: boolean): { ending: string; days?: number } | null {
  const days = (key: string) => (value.get(key) === undefined ? undefined : numberOf(value.get(key), words, here));
  const [set, more] = [days("days") ?? days("duration"), days("add_days")];
  if (value.get("days") !== undefined && set === undefined) return null;
  if (set !== undefined) return set < 0 ? { ending: same ? "_AND_REMOVE_DURATION" : "_AND_CLEAR_DURATION" } : { ending: "_AND_SET_DURATION", days: set };
  return more === undefined ? { ending: "" } : null;
}

/** A title, and below it the difference between old and new. */
function changed(
  key: string, { ending, days }: { ending: string; days?: number }, names: Fillings, changes: readonly Gift[], here: Here, words: Words,
): TipLine[] | null {
  const title = words.say(key + ending, { ...names, DAYS: days }, here);
  if (!title) return null;
  const lines = giftLines(changes, words, inside(here));
  if (lines.length > 0) return [...title, ...lines];
  // Nothing a player would see changes: then "Effective change:" and "by" lead nowhere.
  const [first] = title;
  return [{ ...first, text: first.text.replace(/ by$/, "").replace(/:$/, "").replace(/\.?$/, ".") }];
}

const timedIdea: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const id = ideaId(value.get("idea"), here, words);
  const idea = words.tip.world.defs.ideas.get(id ?? "");
  if (!id || !idea) return null;
  const span = timeSpan(value, here, words);
  if (!span) return span === undefined ? gainIdea(id, here, words) : null;
  const lines = giftLines(ideaGifts(idea.block, words, here), words, inside(here));
  if (idea.category === "hidden_ideas" && !words.tip.has(idea.block.text("name") ?? id)) return [];
  return withList("EFFECT_ADD_TIMED_IDEA", "DESC", { IDEA: ideaName(id, words), TIME_DESC: span.text }, lines, here, words);
};

/** The game's own sentence ends in a date, which nobody knows beforehand. */
const lengthenIdea: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [span, id] = [timeSpan(value, here, words), ideaId(value.get("idea"), here, words)];
  if (!span || !id) return null;
  return words.plain(`${span.days < 0 ? "Decrease" : "Increase"} duration of '${paint(ideaName(id, words), "H")}' by ${span.text}.`, here);
};

// ---- Modifiers that aren't ideas.

/** `{ modifier = x days = 5 scope = GER }`, and the short form `= x`. */
const dynamicModifier = (key: string): Kind => (value, here, words) => {
  const id = asText(part(value, ["modifier", "id"]));
  const block = words.tip.world.defs.dynamicModifiers.get(id ?? "");
  if (!id || !block) return null;
  const days = value instanceof Block ? value.get("days") : undefined;
  const length = days === undefined ? undefined : numberOf(days, words, here);
  if (days !== undefined && length === undefined) return null;
  const about = value instanceof Block && value.text("scope") ? { ...here, scope: words.scopeOf(value.text("scope")!, here) } : here;
  const lines = giftLines(giftsOf(block, words, about), words, inside(here));
  const name = words.tip.nameFor(id, block.text("name") ?? id);
  return withList(length === undefined ? key : `${key}_WITH_DAYS`, "DESC", { NAME: name, NUM: length }, lines, here, words);
};

const relationModifier = (key: string): Kind => (value, here, words) => {
  const id = asText(part(value, ["modifier"]));
  const target = value instanceof Block ? countryName(value.get("target"), here, words) : undefined;
  const block = words.look.modifiers.get(id ?? "");
  if (!id || !block || !target) return null;
  const lines = giftLines(giftsOf(block, words, here), words, inside(here));
  return withList(key, "DESC", { NAME: words.tip.nameFor(id), TARGET: target }, lines, here, words);
};

/** `add_state_modifier = { modifier = { … } }` */
const stateModifier: Kind = (value, here, words) => {
  const block = value instanceof Block ? (value.block("modifier") ?? value) : words.look.modifiers.get(asText(value) ?? "");
  if (!block) return null;
  return withList("EFFECT_ADD_STATE_MODIFIER", "MODIFIERS", {}, giftLines(giftsOf(block, words, here), words, inside(here)), here, words);
};

// ---- Opinions.

/** `key` with the opinion in it; `trade` for modifiers that change trade. */
const opinion = (key: string, trade: string, sign = 1): Kind => (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const id = nameless(value.text("modifier"), here, words);
  const block = words.look.opinionModifiers.get(id ?? "");
  const target = countryName(value.get("target"), here, words);
  if (!id || !block || !target) return null;
  const amount = (numberOf(block.get("value"), words, here) ?? 0) * sign;
  const text = `§${amount < 0 ? "R" : amount > 0 ? "G" : "Y"}${amount > 0 ? "+" : ""}${amount}§!`;
  return words.say(block.text("trade") === "yes" ? trade : key, { NAME: words.tip.nameFor(id), TARGET: target, TRUST: text }, here);
};

/** An id as it is, or out of a variable. */
function nameless(text: string | undefined, here: Here, words: Words): string | undefined {
  if (text === undefined || !/^var:/i.test(text)) return text;
  const known = words.memory.read(text, here.scope, here.prev);
  return typeof known === "string" ? known : undefined;
}

// ---- Leaders, generals and their traits.

/** Who is spoken of: the named character, or the one we are with. */
const person: Get = (value, here, words) => {
  const token = value instanceof Block ? (value.text("character") ?? value.text("Character")) : asText(value);
  if (token) {
    const scope = words.scopeOf(token, here);
    return scope.kind === "character" ? (scope.name ?? "That person") : personName(token, words);
  }
  return here.scope.kind === "character" ? (here.scope.name ?? "That person") : undefined;
};

/** For `key = yes` it is about whoever we are with. */
const whoever = (value: Value, here: Here, words: Words) => person(asText(value) === "yes" ? "" : value, here, words);

/** The leader of the party in power, or of the party asked for. */
function leaderName(ideology: string | undefined, here: Here, words: Words): string {
  if (here.scope.kind === "character") return here.scope.name ?? "That person";
  const at = words.tip.countryAt(here.scope);
  const wanted = ideology ? (words.look.ideologyOf.get(ideology) ?? ideology) : at?.rulingParty;
  const leader = at?.parties.find((party) => party.key === wanted)?.leader;
  const name = leader && (leader.name ? words.tip.nameFor(leader.name) : leader.token ? personName(leader.token, words) : undefined);
  if (name) return name;
  return ideology ? `The leader of the ${paint(ideologyName(ideology, words) ?? "", "Y")} party` : "The country's leader";
}

const traitLines = (trait: string, here: Here, words: Words): TipLine[] => giftLines(traitGifts(trait, words, here), words, inside(here));

/** One of the "X gains trait Y" sentences; what the trait gives goes below. */
const leaderTrait = (key: string): Kind => (value, here, words) => {
  const trait = asText(part(value, ["trait"]));
  if (!trait) return null;
  const ideology = value instanceof Block ? value.text("ideology") : undefined;
  const lines = words.say(key, { LEADER: leaderName(ideology, here, words), TRAIT: paint(traitName(trait, words), "Y") }, here);
  return lines && [...lines, ...traitLines(trait, here, words)];
};

const characterTrait = (key: string): Kind => (value, here, words) => {
  const trait = asText(part(value, ["trait"]));
  if (!trait) return null;
  const token = value instanceof Block ? value.text("character") : undefined;
  const name = token ? person(value, here, words) : leaderName(value instanceof Block ? value.text("ideology") : undefined, here, words);
  return withList(key, "TRAITMODIFIER", { NAME: name, TRAITNAME: traitName(trait, words) }, traitLines(trait, here, words), here, words);
};

const unitLeaderTrait = (key: string): Kind => (value, here, words) => {
  const trait = asText(part(value, ["trait"]));
  if (!trait) return null;
  const days = value instanceof Block ? numberOf(value.get("days"), words, here) : undefined;
  const fillings = { TRAITNAME: traitName(trait, words), NUMDAYS: days };
  return withList(days === undefined ? key : `${key}_WITH_DURATION`, "TRAITMODIFIER", fillings, traitLines(trait, here, words), here, words);
};

const swapRulerTraits: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [out, into] = [value.text("remove"), value.text("add")];
  if (!out || !into) return null;
  const names = { LEADER: leaderName(value.text("ideology"), here, words), REMOVE: traitName(out, words), ADD: traitName(into, words) };
  const changes = difference(traitGifts(out, words, here), traitGifts(into, words, here));
  return changed(`EFFECT_SWAP_RULER_TRAITS_${names.REMOVE === names.ADD ? "MODIFY" : "REPLACE"}`, { ending: "" }, names, changes, here, words);
};

/** One of these, and nobody knows which. */
const randomTrait: Kind = (value, here, words) => {
  const traits = listOf(value).map((trait) => paint(traitName(trait, words), "Y"));
  if (traits.length === 0) return null;
  return words.plain(`Gains ${traits.length === 1 ? "the trait" : "one of these traits"}: ${traits.join(", ")}.`, here);
};

const ideologyName = (id: string | undefined, words: Words): string | undefined =>
  id && words.tip.nameFor(id, id, words.look.ideologyOf.get(id) ?? id);

/** "X becomes leader for the Y party", with their traits. */
const leaderRole: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const role = value.block("country_leader") ?? value;
  const name = person(value, here, words) ?? "Someone";
  const ideology = ideologyName(role.text("ideology"), words);
  const promoted = value.text("promote_leader") === "yes" || value.text("promote_character") === "yes" || !value.block("country_leader");
  return ideology ? words.say(`EFFECT_ADD_COUNTRY_LEADER_ROLE${promoted ? "_PROMOTE" : ""}`, { NAME: name, IDEOLOGY: ideology }, here) : null;
};

/** The old way to bring in a leader: everything about them in one block. */
const newLeader: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [name, ideology] = [value.text("name"), ideologyName(value.text("ideology"), words)];
  if (!ideology) return null;
  return words.say("EFFECT_ADD_COUNTRY_LEADER_ROLE_PROMOTE", { NAME: name ? words.tip.nameFor(name, name) : "Someone new", IDEOLOGY: ideology }, here);
};

/** `= token` or `{ character = token ideology = x }`. With `= yes` or only an
 * ideology it is about whoever we are with. */
const promote: Kind = (value, here, words) => {
  const who = asText(part(value, ["character"]));
  const { ideologies } = words.tip.world.defs;
  const present = who === undefined || who === "yes" || ideologies.has(who) || words.look.ideologyOf.has(who);
  const name = person(present ? "" : value, here, words);
  return words.say("EFFECT_PROMOTE_CHARACTER", { NAME: name === undefined ? "Another member of the party" : paint(String(name), "H") }, here);
};

/** A new general, admiral or agent, given a name in the script. */
const newcomer = (key: string): Kind => (value, here, words) => {
  const name = value instanceof Block ? value.text("name") : undefined;
  return words.say(key, { NAME: name ? words.tip.nameFor(name, name) : "Someone new" }, here);
};

const role = (key: string): Kind => (value, here, words) => {
  const name = person(value instanceof Block ? value : "", here, words);
  return name === undefined ? null : words.say(key, { NAME: name, CHARACTER: name }, here);
};

/** What the game calls the job of an advisor. */
const slotName = (slot: string | undefined, words: Words): string => (slot ? words.tip.nameFor(slot, `${slot}_ADVISOR_NAME`, slot) : "advisor");

const advisorRole: Kind = (value, here, words) => {
  const advisor = value instanceof Block ? value.block("advisor") : undefined;
  const name = person(value, here, words);
  if (!advisor || name === undefined) return null;
  const hired = (value as Block).text("activate") === "yes";
  const lines = advisorLines(advisor, inside(here), words);
  const key = "EFFECT_ADD_ADVISOR_ROLE";
  const said = withList(key, "DESC", { NAME: name, TYPE: slotName(advisor.text("slot"), words) }, lines, here, words);
  if (said && hired) said[0].text = said[0].text.replace(/( with the effect)?[:.]$/, (ending) => ` and is directly hired${ending}`);
  return said;
};

const lostAdvisorRole: Kind = (value, here, words) => {
  const name = person(value, here, words);
  const slot = value instanceof Block ? value.text("slot") : undefined;
  return name === undefined ? null : words.say("EFFECT_REMOVE_ADVISOR_ROLE", { NAME: name, TYPE: slotName(slot, words) }, here);
};

const lostLeaderRole: Kind = (value, here, words) => {
  const name = person(value, here, words) ?? leaderName(undefined, here, words);
  const ideology = value instanceof Block ? ideologyName(value.text("ideology"), words) : undefined;
  return ideology ? words.say("EFFECT_REMOVE_COUNTRY_LEADER_ROLE", { NAME: name, IDEOLOGY: ideology }, here) : null;
};

/** "X (Theorist) now cannot be fired" */
const firing: Kind = (value, here, words) => {
  const name = person(value, here, words);
  if (!(value instanceof Block) || name === undefined) return null;
  const slot = value.text("slot");
  const key = value.text("value") === "no" ? "EFFECT_SET_CANNOT_BE_FIRED" : "EFFECT_SET_CAN_BE_FIRED";
  return words.say(key, { CHARACTER: name, SLOT: slot ? ` (${slotName(slot, words)}) ` : " " }, here);
};

/** `activate_advisor = x` is the same as adding that advisor's idea. */
const hire = each(gainIdea);
const dismiss = each(loseIdea);

const COMMANDS = [["field_marshal", "EFFECT_CREATE_FM_LEADER"], ["corps_commander", "EFFECT_CREATE_CC_LEADER"], ["navy_leader", "EFFECT_CREATE_NAVY_LEADER"]] as const;
/** "X becomes a General.", for everyone in the script's list. */
const newCommanders: Kind = each((token, here, words) => {
  const character = words.look.characters.get(token.toLowerCase());
  const [, key] = COMMANDS.find(([role]) => character && versionsOf(character).some((version) => version.block(role))) ?? [];
  const name = personName(token, words);
  return (key && words.say(key, { NAME: name, CHARACTER: name }, here)) || [{ depth: here.depth, text: paint(name, "Y") }];
});

const skill = (key: string): Kind => sentence(key, { NUM: number() });

/** Everyone in the script's list gets a line. */
const recruit: Kind = each((token, here, words) => words.say("EFFECT_RECRUIT_CHARACTER", { NAME: personName(token, words) }, here));

/** Older scripts know generals by a number: `remove_unit_leader = 3128`. */
const lostCommander: Kind = (value, here, words) => {
  const who = words.look.oldIds.get(asText(value) ?? "");
  const kind = who && { corps_commander: "CC", field_marshal: "FM", navy_leader: "NAVY" }[who.role];
  return kind ? words.say(`EFFECT_REMOVE_${kind}_LEADER`, { NAME: personName(who.character, words) }, here) : null;
};

/** `= new_name` for the person we are with, or `{ character = x name = y }`. */
const rename: Kind = (value, here, words) => {
  const [who, name] = [person(value instanceof Block ? value : "", here, words), asText(part(value, ["name"]))];
  if (who === undefined || !name) return null;
  // Either a line of the text files or the name itself.
  const shown = words.tip.line(name)?.text || (name.includes("_") ? words.tip.nameFor(name) : name);
  return words.plain(`${paint(String(who), "H")} is now called ${paint(shown, "H")}.`, here);
};

const retire: Kind = (value, here, words) => {
  const name = whoever(value, here, words);
  const home = words.tip.scopeName(here.scope.kind === "country" ? here.scope : words.tip.rootScope);
  return name === undefined || home === null ? null : words.say("EFFECT_RETIRE_CHARACTER", { NAME: name, COUNTRY: home }, here);
};

/** `retire_ideology_leader = fascism` */
const aboutPartyLeader = (key: string): Kind => (value, here, words) => {
  const ideology = asText(part(value, ["ideology"]));
  return ideology ? words.say(key, { NAME: leaderName(ideology, here, words) }, here) : null;
};

/** `retire_country_leader = yes` is about whoever leads now. */
const aboutLeader = (key: string): Kind => (value, here, words) =>
  words.say(key, { NAME: leaderName(value instanceof Block ? value.text("ideology") : undefined, here, words) }, here);

const newScientist: Kind = (value, here, words) => {
  const traits = value instanceof Block ? traitsOf(value) : [];
  const names = traits.map((trait) => paint(traitName(trait, words), "G")).join(", ");
  return words.say("EFFECT_GENERATE_SCIENTIST_CHARACTER", { TRAITS: names }, here);
};

const partyLeaderIdeology: Kind = (value, here, words) => {
  const ideology = ideologyName(asText(value), words);
  return ideology ? words.plain(`${paint(leaderName(undefined, here, words), "Y")} now follows ${paint(ideology, "Y")}.`, here) : null;
};

const setNationality: Kind = (value, here, words) => {
  const target = countryName(part(value, ["target_country", "target"]), here, words);
  const name = person(value instanceof Block ? value : "", here, words) ?? "Someone";
  return target ? words.plain(`${paint(String(name), "H")} joins ${paint(target, "Y")}.`, here) : null;
};

export const IDEA_EFFECTS: Record<string, Kind> = {
  add_ideas: eachIdea(gainIdea),
  remove_ideas: eachIdea(loseIdea),
  add_idea: eachIdea(gainIdea),
  remove_idea: eachIdea(loseIdea),
  swap_ideas: swapIdeas,
  show_ideas_tooltip: showIdea,
  add_timed_idea: timedIdea,
  modify_timed_idea: lengthenIdea,
  remove_ideas_with_trait: sentence("EFFECT_REMOVE_IDEAS_WITH_TRAIT", { TRAIT: (value, _here, words) => traitName(asText(value) ?? "", words), COUNTRY: thisCountry }),

  add_dynamic_modifier: dynamicModifier("EFFECT_ADD_DYMAMIC_MODIFIER"),
  remove_dynamic_modifier: dynamicModifier("EFFECT_REMOVE_DYMAMIC_MODIFIER"),
  add_relation_modifier: relationModifier("EFFECT_ADD_RELATION_MODIFIER"),
  remove_relation_modifier: relationModifier("EFFECT_REMOVE_RELATION_MODIFIER"),
  add_state_modifier: stateModifier,

  add_opinion_modifier: opinion("EFFECT_ADD_OPINION", "EFFECT_ADD_TRADE_OPINION"),
  reverse_add_opinion_modifier: opinion("EFFECT_REVERSE_ADD_OPINION", "EFFECT_REVERSE_ADD_TRADE_OPINION"),
  remove_opinion_modifier: opinion("EFFECT_REMOVE_OPINION", "EFFECT_REMOVE_TRADE_OPINION", -1),

  add_country_leader_trait: leaderTrait("EFFECT_ADD_COUNTRY_LEADER_TRAIT"),
  remove_country_leader_trait: leaderTrait("EFFECT_REMOVE_COUNTRY_LEADER_TRAIT"),
  swap_country_leader_traits: swapRulerTraits,
  swap_ruler_traits: swapRulerTraits,
  add_trait: characterTrait("EFFECT_ADD_TRAIT"),
  remove_trait: characterTrait("EFFECT_REMOVE_TRAIT"),
  add_unit_leader_trait: unitLeaderTrait("EFFECT_ADD_UNIT_LEADER_TRAIT"),
  remove_unit_leader_trait: unitLeaderTrait("EFFECT_REMOVE_UNIT_LEADER_TRAIT"),
  add_timed_unit_leader_trait: unitLeaderTrait("EFFECT_ADD_UNIT_LEADER_TRAIT"),
  replace_unit_leader_trait: sentence("EFFECT_REPLACE_UNIT_LEADER_TRAIT", {
    TRAITNAME: (value, _here, words) => traitName(asText(part(value, ["trait"])) ?? "", words),
    TRAITNAME2: (value, _here, words) => traitName(asText(part(value, ["replace"])) ?? "", words),
  }),
  add_max_trait: sentence("EFFECT_ADD_MAX_TRAIT", { NUM: number() }),
  add_random_trait: randomTrait,

  add_country_leader_role: leaderRole,
  remove_country_leader_role: lostLeaderRole,
  create_country_leader: newLeader,
  promote_character: promote,
  retire_country_leader: aboutLeader("EFFECT_RETIRE_COUNTRY_LEADER"),
  kill_country_leader: aboutLeader("EFFECT_KILL_COUNTRY_LEADER"),
  retire_ideology_leader: aboutPartyLeader("EFFECT_RETIRE_COUNTRY_LEADER"),
  kill_ideology_leader: aboutPartyLeader("EFFECT_KILL_COUNTRY_LEADER"),
  set_country_leader_ideology: partyLeaderIdeology,
  set_character_name: rename,
  // The game's documentation says there is no line for a new name; a new
  // picture or description speaks for itself.
  set_country_leader_name: () => [],
  set_country_leader_portrait: () => [],
  set_country_leader_description: () => [],
  set_portraits: () => [],

  recruit_character: recruit,
  generate_character: newcomer("EFFECT_RECRUIT_CHARACTER"),
  retire_character: retire,
  retire: retire,
  set_nationality: setNationality,
  create_field_marshal: newcomer("EFFECT_CREATE_FM_LEADER"),
  create_corps_commander: newcomer("EFFECT_CREATE_CC_LEADER"),
  create_navy_leader: newcomer("EFFECT_CREATE_NAVY_LEADER"),
  create_operative_leader: newcomer("EFFECT_CREATE_OPERATIVE_LEADER"),
  add_field_marshal_role: role("EFFECT_CREATE_FM_LEADER"),
  add_corps_commander_role: role("EFFECT_CREATE_CC_LEADER"),
  add_naval_commander_role: role("EFFECT_CREATE_NAVY_LEADER"),
  add_scientist_role: role("EFFECT_ADD_SCIENTIST_ROLE"),
  remove_scientist_role: role("EFFECT_REMOVE_SCIENTIST_ROLE"),
  generate_scientist_character: newScientist,
  promote_leader: sentence("EFFECT_PROMOTE_LEADER"),
  demote_leader: sentence("EFFECT_DEMOTE_LEADER"),
  remove_unit_leader_role: (value, here, words) => {
    const name = whoever(value, here, words);
    return name === undefined ? null : words.say("EFFECT_REMOVE_UNIT_LEADER_ROLE", { NAME: name, TYPE: "commander" }, here);
  },
  remove_unit_leader: lostCommander,
  show_unit_leaders_tooltip: newCommanders,
  gain_xp: sentence("EFFECT_GAIN_XP", { VALUE: number() }),
  add_skill_level: skill("ADD_SKILL_LEVEL"),
  add_attack: skill("ADD_ATTACK_SKILL"),
  add_defense: skill("ADD_DEFENSE_SKILL"),
  add_planning: skill("ADD_PLANNING_SKILL"),
  add_logistics: skill("ADD_LOGISTICS_SKILL"),
  add_maneuver: skill("ADD_MANEUVER_SKILL"),
  add_coordination: skill("ADD_COORDINATION_SKILL"),
  add_temporary_buff_to_units: sentence("EFFECT_ADD_BUFF_TO_UNITS"),

  activate_advisor: hire,
  deactivate_advisor: dismiss,
  add_advisor_role: advisorRole,
  remove_advisor_role: lostAdvisorRole,
  set_can_be_fired_in_advisor_role: firing,
};

