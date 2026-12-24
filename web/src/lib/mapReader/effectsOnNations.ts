// Effects on countries: politics, parties, rules, puppets, factions, war and
// peace, and what countries do for each other.
import { asText, Block, type Value } from "./block.ts";
import {
  asTitle, country, countryName, each, either, named, nameOf, number, numberOf, own, part, sentence, state, thisCountry, under, upOrDown, yesOrNo, type Get,
} from "./effectParts.ts";
import { ruleText } from "./ideaWords.ts";
import { LineIcons } from "./lineIcons.ts";
import { formatNumber, paint, type TipLine } from "./tooltip.ts";
import type { Here, Kind, Words } from "./words.ts";

// ---- Parties and politics.

/** An ideology by its id, or the one a country lives by (`ROOT`). */
function ideologyOf(value: Value | undefined, here: Here, words: Words): string | undefined {
  const text = asText(value);
  if (text === undefined || words.tip.world.defs.ideologies.has(text)) return text;
  const scope = words.scopeOf(text, here);
  if (scope.kind === "country") return words.tip.countryAt(scope)?.rulingParty ?? undefined;
  const known = words.memory.read(text, here.scope, here.prev);
  return typeof known === "string" ? known : words.look.ideologyOf.get(text);
}

const ideology = (...fields: string[]): Get => (value, here, words) => {
  const id = ideologyOf(part(value, fields), here, words);
  return id && words.tip.nameFor(id, id);
};
/** "Fascism" and not "Fascist". */
const ideologyNoun = (...fields: string[]): Get => (value, here, words) => {
  const id = ideologyOf(part(value, fields), here, words);
  return id && words.tip.nameFor(id, `${id}_noun`, id);
};

const politics: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const deeper: Here = { ...here, depth: here.depth + 1 };
  const lines: TipLine[] = [];
  const party = ideologyOf(value.get("ruling_party"), here, words);
  if (value.get("ruling_party") !== undefined) {
    const name = party && words.tip.partyName(here.scope, party);
    if (!name || !name.sure) return null;
    lines.push(...(words.say("EFFECT_SET_POLITICS_RULING_PARTY", { PARTY: name.text }, deeper) ?? []));
  }
  const elections = value.text("elections_allowed");
  if (elections) lines.push(...(words.say(elections === "yes" ? "EFFECT_SET_POLITICS_ELECTIONS" : "EFFECT_SET_POLITICS_NO_ELECTIONS", {}, deeper) ?? []));
  const months = numberOf(value.get("election_frequency"), words, here);
  if (months !== undefined && elections !== "no") {
    // The place is called MONTHS, the sentence speaks of years.
    lines.push(...(words.say("EFFECT_SET_POLITICS_ELECTION_FREQUENCY", { MONTHS: months / 12 }, deeper) ?? []));
  }
  return under(words.tip.line("EFFECT_SET_POLITICS")?.text ?? "Politics will change:", lines, here);
};

const popularities: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const lines = [...value.entries()].map(([party, share]): TipLine => {
    const amount = numberOf(share, words, here);
    const text = `${words.tip.nameFor(party ?? "", party ?? "")}: ${paint(formatNumber(amount ?? 0, "%%1"), "Y")}`;
    const line = { depth: here.depth + 1, text, ...(amount === undefined && { unsure: true as const }) };
    return LineIcons.put(line, words.icons.effect("add_popularity", share));
  });
  return under(words.tip.line("EFFECT_SET_POPULARITIES")?.text ?? "Party Popularities will change:", lines, here);
};

/** Only this one party's share is set; the others make room for it. */
const onePopularity: Kind = (value, here, words, key) => {
  const party = ideologyOf(part(value, ["ideology"]), here, words);
  if (!(value instanceof Block) || !party || value.get("popularity") === undefined) return null;
  const shares = new Block();
  shares.push(party, value.get("popularity")!);
  return popularities(shares, here, words, key);
};

const partyName: Kind = (value, here, words) => {
  const [party, name] = [ideology("ideology")(value, here, words), value instanceof Block ? (value.text("long_name") ?? value.text("name")) : undefined];
  return party && name ? words.say("POLITICS_PARTY_NAME_CHANGE", { IDEOLOGY: party, NAME: words.tip.nameFor(name, name) }, here) : null;
};

/** A new name often differs with the ideology in power. Of a country nobody
 * knows that of, only a name that is the same under each of them counts. */
const cosmetic: Kind = (value, here, words) => {
  const tag = asText(value);
  const name = thisCountry(value, here, words);
  if (!tag || !name) return null;
  const under = (ideology: string | null | undefined) => words.tip.line(`${tag}_${ideology}`)?.text || undefined;
  const all = new Set([...words.tip.world.defs.ideologies.keys()].map(under).filter(Boolean));
  const next = under(words.tip.countryAt(here.scope)?.rulingParty) ?? (words.tip.line(tag)?.text || undefined) ?? (all.size === 1 ? [...all][0] : undefined);
  return next ? words.say("EFFECT_SET_COSMETIC_TAG", { COUNTRY: name, COSMETIC_NAME: next }, here) : null;
};

/** `{ can_create_factions = yes … }` below one of the "Set the rule(s):" titles. */
const rules = (key: string, places: Record<string, Get> = {}): Kind => (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const fillings = Object.fromEntries(Object.entries(places).map(([place, get]) => [place, get(value, here, words)]));
  const title = words.say(key, fillings, here);
  const lines: TipLine[] = [];
  for (const [rule, allowed] of value.entries()) {
    const answer = asText(allowed);
    // `desc` and the names of countries aren't rules.
    if (rule !== null && (answer === "yes" || answer === "no")) lines.push({ depth: here.depth + 1, text: ruleText(rule, answer === "yes", words) });
  }
  if (!title || lines.length === 0) return null;
  return lines.length === 1 ? [{ ...title[0], text: `${title[0].text} ${lines[0].text}` }] : [...title, ...lines];
};

/** Everything else in the block happens to the country the rebels found. */
const civilWar: Kind = (value, here, words) => {
  const side = ideology("ideology")(value, here, words);
  const lines = side ? words.say("EFFECT_START_CIVIL_WAR", { IDEOLOGY: side }, here) : null;
  if (!lines || !(value instanceof Block)) return lines;
  const rebels: Here = { ...here, depth: here.depth + 1, scope: { kind: "country", tag: null, label: "the revolter" }, prev: here.scope, outer: here };
  const title = words.tip.line("CIVIL_WAR_COUNTRY_EFFECT_BEGIN")?.text ?? "Revolter Country";
  return [...lines, ...under(asTitle(title), words.effects(value, rebels, CIVIL_WAR_WORDS), here)];
};
/** What shapes the civil war itself. The game's sentence leaves it out. */
const CIVIL_WAR_WORDS: ReadonlySet<string> = new Set([
  "ideology", "ruling_party", "size", "army_ratio", "navy_ratio", "air_ratio", "states", "states_filter", "keep_all_characters", "keep_unit_leaders",
  "keep_unit_leaders_trigger", "keep_scientists_trigger", "keep_political_leader", "keep_political_party_members",
]);

// ---- Puppets and autonomy.

const autonomyId = (value: Block): string | undefined => value.text("autonomy_state") ?? value.text("autonomous_state");

const autonomy: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [target, level, master] = [countryName(value.get("target"), here, words), autonomyId(value), thisCountry(value, here, words)];
  if (!target || !level || !master) return null;
  if (level === "autonomy_free") return words.say("EFFECT_AUTONOMY_FREE", { COUNTRY: target }, here);
  return words.say("EFFECT_SET_AUTONOMY", { TARGET: target, AUTONOMY: words.tip.nameFor(level, level), COUNTRY: master }, here);
};

const releaseAs: Kind = (value, here, words) => {
  const [target, level] = [country("target")(value, here, words), value instanceof Block ? autonomyId(value) : undefined];
  return target && level ? words.say("EFFECT_RELEASE_AUTONOMY", { COUNTRY: target, NAME: words.tip.nameFor(level, level) }, here) : null;
};

/** With `localization = X` the points are for something the mod names. */
const autonomyPoints = (ratio: boolean): Kind => (value, here, words) => {
  const amount = numberOf(part(value, ["value"]), words, here);
  if (amount === undefined) return null;
  const reason = value instanceof Block && value.text("localization") ? words.tip.line(value.text("localization"), {}, here.scope, here.prev)?.text : undefined;
  const text = ratio
    ? `Autonomy progress: ${paint(formatNumber(amount, "=%"), "H")}`
    : words.tip.line("ADD_AUTONOMY_SCORE_DESC", { VALUE: amount })?.text.replace(/^(Add )/, "$1autonomy points: ") ?? "";
  return text ? words.plain(reason ? `${text} (${reason})` : text, here) : null;
};

// ---- Factions.

const factionName: Get = (value, here, words) => {
  const name = words.tip.factionOf(here.scope)?.name;
  return name && words.tip.nameFor(name, name);
};
const itsFaction: Get = either(factionName, () => "their faction");

const createFaction: Kind = (value, here, words) => {
  const template = asText(part(value, ["template"])) ?? "";
  const name = (value instanceof Block ? value.text("name") : undefined) ?? words.look.names.get(template) ?? template;
  return name ? words.say("EFFECT_CREATE_FACTION", { NAME: words.tip.nameFor(name, name) }, here) : null;
};

const joinOrLeave = (key: string): Kind => (value, here, words) => {
  const [who, faction] = [countryName(value, here, words), factionName(value, here, words)];
  if (!who) return null;
  return words.say(faction ? `${key}_NAME` : key, { COUNTRY: who, FACTION: faction }, here);
};

const leaveFaction: Kind = (value, here, words) => {
  const [who, faction] = [thisCountry(value, here, words), factionName(value, here, words)];
  return who ? words.say(faction ? "EFFECT_REMOVE_FROM_FACTION_NAME" : "EFFECT_REMOVE_FROM_FACTION", { COUNTRY: who, FACTION: faction }, here) : null;
};

/** Influence is written into its place as it should look: with its sign. */
const factionPoints = (key: string, place: string, format?: string): Kind => (value, here, words) => {
  const amount = numberOf(part(value, ["value", "score", "amount"]), words, here);
  const [who, faction] = [thisCountry(value, here, words), factionName(value, here, words)];
  if (amount === undefined || !who) return null;
  return words.say(faction ? key : `${key}_NO_FACTION`, { [place]: format ? formatNumber(amount, format) : amount, COUNTRY: who, FACTION: faction }, here);
};

/** `category = medium_term` */
const goalLength: Get = (value, _here, words) => {
  const id = asText(part(value, ["category"]));
  return id && words.tip.nameFor(id, id.toUpperCase());
};

// ---- War and peace.

const lostWargoal: Kind = (value, here, words) => {
  const [type, target] = [named("type")(value, here, words), country("target")(value, here, words)];
  if (!type || !target) return null;
  if (asText(part(value, ["type"])) === "all") return words.plain(`Remove all war goals on ${paint(String(target), "Y")}.`, here);
  return words.say("EFFECT_REMOVE_WARGOAL", { NAME: type, COUNTRY: target }, here);
};

const declareWar: Kind = (value, here, words) => {
  const [who, enemy] = [thisCountry(value, here, words), country("target")(value, here, words)];
  return who && enemy ? words.say("EFFECT_DECLARE_WAR", { NAME: who, COUNTRY: enemy }, here) : null;
};

/** `{ attacker = { state = 1 … } defender = { state = 2 … } }` */
const side = (which: string): Get => (value, here, words) => {
  const about = value instanceof Block ? value.block(which) : undefined;
  return about && state("state")(about, here, words);
};

const truce: Kind = (value, here, words) => {
  const [who, days] = [country("target")(value, here, words), numberOf(part(value, ["days"]), words, here)];
  return who && days !== undefined ? words.plain(`Enter Truce with ${paint(String(who), "H")} for ${paint(String(days), "H")} days.`, here) : null;
};

const relation: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [kind, who] = [nameOf(value.get("relation"), here, words), countryName(value.get("country"), here, words)];
  return kind && who ? words.say(value.text("active") === "no" ? "EFFECT_CANCEL_RELATION" : "EFFECT_ENACT_RELATION", { NAME: kind, WHO: who }, here) : null;
};

// ---- What countries do for or to each other.

/** Several kinds of intel in one block, a line each. */
const intel: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [who, target] = [thisCountry(value, here, words), countryName(value.get("target"), here, words)];
  if (!who || !target) return null;
  const kinds: [string, string][] = [["civilian_intel", "civilian"], ["army_intel", "army"], ["navy_intel", "navy"], ["airforce_intel", "air force"]];
  const found = kinds.flatMap(([key, name]) => {
    const amount = value.get(key) === undefined ? undefined : numberOf(value.get(key), words, here);
    return amount === undefined ? [] : [`${name} ${paint(formatNumber(amount, "%%1"), "Y")}`];
  });
  return found.length > 0 ? words.plain(`${paint(String(who), "H")} gains intel over ${paint(target, "H")}: ${found.join(", ")}`, here) : null;
};

const subsidy: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [who, cic] = [thisCountry(value, here, words), numberOf(value.get("cic"), words, here)];
  const type = nameOf(value.get("equipment_type"), here, words);
  if (!who || cic === undefined || !type) return null;
  const sellers = (value.block("seller_tags")?.items() ?? []).map((tag) => countryName(tag, here, words)).filter(Boolean).join(", ");
  // A trigger of the mod picks them: its name says which.
  const trigger = value.text("seller_trigger");
  const others = trigger ? words.tip.line(trigger)?.text : undefined;
  const lines = words.say("EFFECT_MARKET_ADD_EQUIPMENT_SUBSIDY", { COUNTRY: who, CIC: cic, TYPE: type, SELLERS: sellers || (others ?? "certain countries") }, here);
  if (lines?.[0]) lines[0].text = lines[0].text.replace(/(\d§! )(£\{[^}]*\})? ?,/, (_all, amount: string, icon?: string) => `${amount}${icon ? `${icon} ` : ""}civilian factory output,`);
  return lines;
};

const collaboration = (up: string, down = up): Kind =>
  upOrDown(up, down, "VALUE", number("value", "amount"), { TARGET: country("target") });

/** What a country in this scope may send: an army, planes, its navy. */
const sendsUnits: Kind = (value, here, words) => {
  const who = country("target")(value, here, words);
  const lines = who ? words.say("EFFECT_TRANSFER_UNITS", { RECIPIENT: who }, here) : null;
  if (!lines?.[0] || !(value instanceof Block)) return lines;
  const size = numberOf(value.get("size"), words, here);
  const shares = ["army", "navy", "air"].map((kind) => (value.get(`${kind}_ratio`) === undefined ? size : numberOf(value.get(`${kind}_ratio`), words, here)));
  if (shares.some((share) => share === undefined)) return lines;
  // One share for everything, or one for each: "50% of its army, 20% of its air force".
  const parts = shares.flatMap((share, index) => (share ? [`${formatNumber(share, "%0Y")} of its ${["army", "navy", "air force"][index]}`] : []));
  const whole = shares.every((share) => share === shares[0]);
  if (whole) lines[0].text = lines[0].text.replace("a percentage", formatNumber(shares[0]!, "%0Y"));
  else lines[0].text = lines[0].text.replace("a percentage of its forces", parts.join(", "));
  return lines;
};

const partners = (key: string): Kind => each((tag, here, words) => {
  const name = countryName(tag, here, words);
  return name ? words.say(key, { COUNTRY: name, NAME: name }, here) : null;
});

const amount = (key: string): Kind => sentence(key, { VAL: number() });

export const NATION_EFFECTS: Record<string, Kind> = {
  add_political_power: amount("POLITICS_ADD_POLITICAL_POWER"),
  set_political_power: amount("POLITICS_SET_POLITICAL_POWER"),
  add_stability: amount("EFFECT_ADD_STABILITY"),
  set_stability: amount("EFFECT_SET_STABILITY"),
  add_war_support: amount("EFFECT_ADD_WAR_SUPPORT"),
  set_war_support: amount("EFFECT_SET_WAR_SUPPORT"),
  add_legitimacy: amount("EFFECT_ADD_LEGITIMACY"),
  set_legitimacy: amount("EFFECT_SET_LEGITIMACY"),
  set_politics: politics,
  set_popularities: popularities,
  set_political_party: onePopularity,
  add_popularity: sentence("POLITICS_IDEOLOGY_POPULARITY_CHANGE", { IDEOLOGY: ideologyNoun("ideology"), VALUE: number("popularity") }),
  set_party_name: partyName,
  hold_election: own("An election is held."),
  start_civil_war: civilWar,
  add_civil_war_target: partners("EFFECT_ADD_CIVIL_WAR_TARGET"),
  remove_civil_war_target: partners("EFFECT_REMOVE_CIVIL_WAR_TARGET"),
  set_cosmetic_tag: cosmetic,
  change_tag_from: sentence("CHANGE_TAG_EFFECT", { COUNTRY: thisCountry }),
  drop_cosmetic_tag: own("{WHO} goes by its original name again.", { WHO: thisCountry }),
  set_rule: rules("EFFECT_SET_RULE"),
  set_party_rule: rules("EFFECT_SET_PARTY_RULE", { IDEOLOGY: ideology("ideology") }),
  add_relation_rule_override: rules("EFFECT_ADD_RELATION_RULE_OVERRIDE", { ORIGIN: thisCountry, TARGET: country("target") }),
  set_capital: sentence("EFFECT_SET_CAPITAL", { STATE: state("state") }),
  set_major: yesOrNo(sentence("EFFECT_SET_MAJOR_YES", { COUNTRY: thisCountry }), sentence("EFFECT_SET_MAJOR_NO", { COUNTRY: thisCountry })),

  puppet: sentence("EFFECT_MAKE_PUPPET", { TARGET: country("target"), COUNTRY: thisCountry }),
  end_puppet: sentence("EFFECT_END_PUPPET", { NAME: thisCountry, COUNTRY: country("target") }),
  release: partners("EFFECT_RELEASE_NATION"),
  release_on_controlled: partners("EFFECT_RELEASE_NATION"),
  release_puppet: partners("EFFECT_RELEASE_PUPPET"),
  release_puppet_on_controlled: partners("EFFECT_RELEASE_PUPPET"),
  release_autonomy: releaseAs,
  set_autonomy: autonomy,
  add_autonomy_score: autonomyPoints(false),
  add_autonomy_ratio: autonomyPoints(true),

  create_faction: createFaction,
  create_faction_from_template: createFaction,
  dismantle_faction: sentence("EFFECT_DISMANTLE_FACTION", { NAME: itsFaction }),
  set_faction_leader: sentence("EFFECT_SET_FACTION_LEADER", { NAME: itsFaction }),
  set_faction_spymaster: sentence("EFFECT_SET_FACTION_SPYMASTER", { NAME: itsFaction }),
  set_faction_name: sentence("EFFECT_SET_FACTION_NAME", { OLDNAME: either(factionName, () => "The faction"), NEWNAME: named("name") }),
  add_to_faction: joinOrLeave("EFFECT_ADD_TO_FACTION"),
  remove_from_faction: joinOrLeave("EFFECT_REMOVE_FROM_FACTION"),
  leave_faction: leaveFaction,
  add_faction_goal: sentence("ADD_FACTION_GOAL_EFFECT", { GOAL: named("goal"), FACTION: itsFaction }),
  add_faction_rule: sentence("ADD_FACTION_RULE_EFFECT", { RULE: named("rule"), FACTION: itsFaction }),
  set_faction_rule: sentence("SET_FACTION_RULE_EFFECT", { RULE: named("rule"), FACTION: itsFaction }),
  set_faction_manifest: sentence("SET_FACTION_MANIFEST_EFFECT", { GOAL: named("manifest", "goal"), FACTION: itsFaction }),
  add_faction_initiative: factionPoints("ADD_FACTION_INITIATIVE_EFFECT", "AMOUNT"),
  add_faction_influence_score: factionPoints("ADD_FACTION_INFLUENCE_EFFECT", "VAL", "+="),
  add_faction_influence: factionPoints("ADD_FACTION_INFLUENCE_EFFECT", "VAL", "+="),
  add_faction_influence_ratio: factionPoints("ADD_FACTION_INFLUENCE_EFFECT", "VAL", "+=%"),
  add_faction_goal_slot: sentence("FACTION_ADD_EXTRA_GOAL_SLOT", { VAL: number("value"), CATEGORY: goalLength, FACTION: itsFaction }),
  set_faction_military_unlocked: yesOrNo(
    own("Its faction can now change what it researches together."), own("Its faction can no longer change what it researches together."),
  ),
  add_faction_power_projection: factionPoints("ADD_FACTION_POWER_PROJECTION_EFFECT", "VAL"),

  create_wargoal: sentence("EFFECT_CREATE_WARGOAL", { WARGOAL: named("type"), TARGET: country("target") }),
  remove_wargoal: lostWargoal,
  declare_war_on: declareWar,
  annex_country: sentence("EFFECT_ANNEX_COUNTRY", { NAME: thisCountry, TARGET: country("target") }),
  white_peace: sentence("EFFECT_WHITE_PEACE_WITH", { COUNTRY: country("tag", "target") }),
  start_peace_conference: sentence("EFFECT_START_PEACE_CONFERENCE_WITH", { COUNTRY: country("tag", "target") }),
  start_border_war: sentence("EFFECT_START_BORDER_WAR", { STATE1: side("attacker"), STATE2: side("defender") }),
  set_truce: truce,
  add_to_war: sentence("EFFECT_ADD_TO_WAR", { COUNTRY1: country("targeted_alliance"), COUNTRY2: country("enemy") }),
  add_threat: upOrDown("EFFECT_ADD_THREAT", "EFFECT_REMOVE_THREAT", "THREAT", number()),
  add_named_threat: upOrDown("EFFECT_ADD_THREAT", "EFFECT_REMOVE_THREAT", "THREAT", number("threat")),

  give_guarantee: partners("EFFECT_GIVE_GUARANTEE"),
  give_military_access: partners("EFFECT_GIVE_MILITARY_ACCESS"),
  diplomatic_relation: relation,
  send_embargo: partners("EFFECT_SEND_EMBARGO"),
  break_embargo: partners("EFFECT_BREAK_EMBARGO"),
  give_market_access: partners("EFFECT_MARKET_GIVE_MARKET_ACCESS"),
  add_equipment_subsidy: subsidy,
  recall_volunteers_from: partners("EFFECT_RECALL_VOLUNTEERS_FROM"),
  recall_attache: partners("EFFECT_RECALL_ATTACHE"),
  inherit_technology: partners("EFFECT_INHERIT_TECHNOLOGY"),
  become_exiled_in: sentence("EFFECT_BECOME_EXILED_IN", { HOSTNAMEDEF: country("target") }),
  end_exile: sentence("EFFECT_END_EXILE", { COUNTRY: thisCountry }),
  add_collaboration: collaboration("EFFECT_ADD_COLLABORATION", "EFFECT_REMOVE_COLLABORATION"),
  set_collaboration: collaboration("EFFECT_SET_COLLABORATION"),
  add_intel: intel,
  transfer_units_fraction: sendsUnits,
  transfer_navy: sentence("EFFECT_TRANSFER_NAVY", { COUNTRY: country("target") }),
  add_to_tech_sharing_group: sentence("EFFECT_ADD_COUNTRY_TO_TECH_SHARING_GROUP", { COUNTRY: thisCountry, GROUPNAME: named() }),
  remove_from_tech_sharing_group: sentence("EFFECT_REMOVE_COUNTRY_FROM_TECH_SHARING_GROUP", { COUNTRY: thisCountry, GROUPNAME: named() }),
  modify_tech_sharing_bonus: sentence("EFFECT_MODIFY_COUNTRY_TECH_SHARING_BONUS", { BONUS: number("bonus"), GROUPNAME: named("id") }),
};
