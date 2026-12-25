// What the focuses of a tree give, taken down as numbers and names so that
// several of them can be added up (src/lib/focusTrees/addUp.ts). It listens in
// while words.ts goes through a focus's script: what can be counted becomes a
// step of its own, everything else is kept as the lines a player reads. That
// way nothing the focus window shows is left out.
import { asNumber, asText, Block, type Value } from "./block.ts";
import { coresOf } from "./conditions.ts";
import { EFFECT_KINDS } from "./effectKinds.ts";
import { nameOf, numberOf, part, timeSpan } from "./effectParts.ts";
import { DangerFinder, type Danger, type Sequels } from "./dangers.ts";
import { asReceiver, change, OPTION_WORDS } from "./effectsInScript.ts";
import { ownVariable, scratch, SUMS, Workings } from "./scores.ts";
import { isOpen, opposite, shortened, together, variablesIn } from "./scoreSteps.ts";
import type { Amount, Compare, Working } from "./sums.ts";
import type { FocusOrder } from "./focusOrder.ts";
import { LAND_EFFECTS } from "./effectsOnLand.ts";
import { NATION_EFFECTS } from "./effectsOnNations.ts";
import { personName } from "./effectsOnIdeas.ts";
import { samePlace, SCRATCH_STEP } from "./focusMemory.ts";
import { equipmentName, giftLines, giftsOf, ideaGifts, traitGifts, traitName, type Gift } from "./ideaWords.ts";
import type { SaveCountry } from "./saveData.ts";
import { withoutIcons } from "./sprites.ts";
import { BASE_SLOTS } from "./startOfGame.ts";
import { paint, stepIn, type TipLine } from "./tooltip.ts";
import { chained, type Choice, type Here, type Step as ScopeStep, type Words } from "./words.ts";

/** Where a number belongs in a comparison. */
export type StatGroup =
  | "politics" | "economy" | "research" | "army" | "navy" | "air" | "diplomacy" | "occupation" | "spies" | "buildings" | "stock" | "other";

/** Something that can be more or less: "Stability", "Infantry: Attack". */
export interface Stat {
  /** `modifier:stability_factor` and the like. */
  id: string;
  name: string;
  group: StatGroup;
  /** How the number looks, see formatNumber: + when more is better, - when
   * less is, Y when neither. Not given for what is either there or not. */
  format?: string;
}

/** What a nation has for a while or for good: a national spirit, a law, an
 * advisor, a modifier that grows, a trait of its leader. */
export interface Thing {
  name: string;
  /** Of the things with the same slot a nation has one at a time: the laws. */
  slot?: string;
  /** Players don't see it. */
  hidden?: true;
  /** It goes when this is so: another government, a focus. */
  ends?: Ask;
  /** Something in the game takes it away one day, such as the end of a war. */
  until?: true;
  /** Place in `stats` → how much, or the variable that says so. */
  gives: [stat: number, value: number | string][];
}

/** A condition the focuses done before can settle. Null: nobody can say. */
export type Ask =
  | boolean | null
  | { value: Amount; is: Compare; than: Amount }
  | { has: string } | { focus: string } | { flag: string } | { ruling: string }
  /** Whoever goes by this leads the country. */
  | { leader: string }
  /** Later than this date. */
  | { after: string }
  | { all: Ask[] } | { any: Ask[] } | { not: Ask };

export type SayGroup =
  | "war" | "land" | "diplomacy" | "abroad" | "politics" | "units" | "equipment" | "research" | "people" | "companies" | "states" | "spies" | "decisions"
  | "events" | "words";

/** One thing a focus does. */
export type Gain =
  /** `days`: only for so long. `party`: a trait of that party's leader, and
   * not of the one in power. `who`: of this person, whoever leads. */
  | { do: "gain"; thing: string; days?: number; party?: string; who?: string }
  | { do: "lose"; thing: string; party?: string; who?: string }
  /** Somebody else leads a party, with traits of their own. `asked`: no doing
   * of the focus, which only asks for them; that is their name. */
  | { do: "lead"; party: string; traits: string[]; who?: string; asked?: string }
  /** A party's leader goes, or this person if they lead one. */
  | { do: "leave"; party?: string; who?: string }
  /** Once: political power, factories. `at`: in this state, which had `room`
   * for so many at the start. */
  | { do: "add"; stat: number; amount: number; at?: string; room?: number }
  /** Not so much more but that much, whatever it was. `from`: at the start. */
  | { do: "put"; stat: number; amount: number; from: number; alone?: true }
  /** What the focus asks for before it can be done: one of these is there by
   * then, or none of them any more. No doing of the focus. */
  | { do: "assume"; things: string[]; gone?: true }
  /** A variable the modifiers that grow go by, or one it is worked out from. */
  | { do: "set"; name: string; value: Amount }
  | { do: "change"; name: string; by: Amount }
  | { do: "work"; name: string; how: Working; by: Amount }
  /** A spirit that ends by itself lasts so much longer, or shorter. */
  | { do: "extend"; thing: string; days: number }
  /** `days`: then it goes by itself. `asked`: no doing of the focus, which only
   * asks for it. */
  | { do: "mark"; flag: string; gone?: true; days?: number; asked?: true }
  | { do: "rule"; ideology: string; asked?: true }
  /** Other focuses take this many days less. */
  | { do: "shorten"; focuses: string[]; days: number }
  /** Another focus counts as done, with all it gives. */
  | { do: "finish"; focus: string }
  /** The first whose condition is met happens. `lines` says it all in words,
   * for when that can't be known. */
  | { do: "choose"; options: [Ask, Gain[]][]; lines?: TipLine[] }
  /** `maybe`: chance, or somebody else, decides. */
  | { do: "say"; group: SayGroup; lines: TipLine[]; maybe?: true };

/** All it takes to add up a nation's focuses. */
export interface NationGains {
  stats: Stat[];
  things: Record<string, Thing>;
  /** How the nation begins, as far as its focuses change it. A value is null
   * when nobody can say. `heads`: the traits of each party's leader. `who`:
   * those leaders themselves, where the focuses change them. `shares`: how
   * popular each party is, 1 for everybody. */
  start: { date: string | null; has: string[]; values: Record<string, number | null>; ruling: string | null; heads: Record<string, string[]>; who?: Record<string, string>; shares?: Record<string, number> };
  /** Focus → what it does. Those that do nothing are left out. Under "after:
   * x" is what happens once the spirit x is gone. */
  focuses: Record<string, Gain[]>;
  /** Focus → when it can be begun. */
  dates: Record<string, FocusDates>;
  /** Focus → what it can bring down on the nation. */
  dangers: Record<string, Danger[]>;
  order: FocusOrder;
}

export interface FocusDates {
  /** Not before this date. */
  from?: string;
  /** Only before this one. */
  until?: string;
  /** So many days after another focus put up this flag. */
  after?: { flag: string; days: number }[];
  /** Not while one of these flags is up, which another focus puts up for some
   * days. `unless`: that doesn't count any more once this focus is done. */
  without?: { flag: string; unless?: string }[];
  /** Only while one of these parties rules. */
  rule?: string[];
  /** Nobody picks it: it is completed by an event or by another nation. */
  self?: true;
}

/** What `effect_tooltip` shows and doesn't do. All of one block have the same
 * `at`. `titled`: something above it says when or for whom. */
interface Shown {
  at: number;
  titled: boolean;
  /** What it would be if it happened. */
  steps: readonly Raw[];
}

/** A gain while the rest of its focus isn't known yet. `complete`: one of the
 * options happens for sure. `open`: nobody can say which. */
type Raw =
  | (Exclude<Gain, { do: "choose" }> & { shown?: Shown; option?: string })
  | { do: "choose"; options: [Ask, Raw[]][]; lines?: TipLine[]; complete?: boolean; open?: boolean; shown?: undefined };

/** Effects that only wrap others: what is inside is taken down by itself. */
const THROUGH: ReadonlySet<string> = new Set(["hidden_effect", "effect_tooltip", "meta_effect", "for_loop_effect", "for_each_loop", "custom_override_tooltip"]);

/** "If they accept:" above what happens then. */
const ON_CONDITION =
  /^(if|when|should|once|in case|upon|on success|on failure)\b|\beffects?\b.*\b(if|when|once|upon)\b|\b(accept|agree|refus|reject|declin|succe|fail|potential|possibl)\w*\b.*:$|\bif (it|they|he|she|we|the \w+) .*:$/i;

/** Which part of a comparison an effect that can't be counted belongs to. */
const SAY_GROUPS: readonly [RegExp, SayGroup][] = [
  [/wargoal|^declare_war|^annex_country|civil_war|white_peace|peace_conference|border_war|add_to_war|truce|launch_nuke|threat/, "war"],
  [/_(core|claim)(_of|_by)?$|^transfer_state|^set_state_(owner|controller)|contested_owner|set_province_controller|demilitarized/, "land"],
  [/opinion|relation|guarantee|military_access|embargo|market_access|puppet|^release|autonomy|faction|exile|collaboration|subsidy|tech_sharing|resource_rights|create_import|volunteers|attache|production_license/, "diplomacy"],
  [/^set_politics|^add_(stability|war_support|political_power|command_power)$|popularit|party|election|cosmetic_tag|change_tag|_rule$|legitimacy|power_balance|^set_(stability|war_support|political_power|capital|major)|_law$|nationality/, "politics"],
  [/tech|doctrine|mastery|breakthrough|special_project|project_progress|scientist|research|subunit|tactic/, "research"],
  [/^mio_|_mio_|^(add|set|complete|unlock|show)_(mio|military_industrial)|mio$|design_template/, "companies"],
  [/intel|agency|decryption|operati(ve|on)/, "spies"],
  [/^create_(unit|ship|railway_gun)|division|template|_oob$|_ship(s)?$|units|unit_bonus|^add_mines|^add_ace|transfer_navy|commander_xp/, "units"],
  [/equipment|fuel|nuclear_bombs|^add_cic/, "equipment"],
  [/decision|mission/, "decisions"],
  [/event$/, "events"],
  [/tooltip$|variable$|history_entry/, "words"],
];

function sayGroup(kind: string): SayGroup {
  if (/^show_ideas_tooltip$/.test(kind)) return "people";
  if (/^(event_option|unlock_decision\w*|activate_mission|show_mio|unlock_mio\w*|unlock_military\w*|show_unit_leaders)_tooltip$/.test(kind)) {
    return /option/.test(kind) ? "events" : /decision|mission/.test(kind) ? "decisions" : /leaders/.test(kind) ? "people" : "companies";
  }
  const found = SAY_GROUPS.find(([pattern]) => pattern.test(kind))?.[1];
  if (found) return found;
  if (Object.hasOwn(LAND_EFFECTS, kind)) return "states";
  return Object.hasOwn(NATION_EFFECTS, kind) ? "diplomacy" : Object.hasOwn(EFFECT_KINDS, kind) ? "people" : "words";
}

/** The group of a modifier by its name; the first that fits. */
const STAT_GROUPS: readonly [RegExp, StatGroup][] = [
  [/^modifier:modifier_army_|(attack|defense|breakthrough)_bonus_against|^modifier:breakthrough_factor|^modifier:army_/, "army"],
  [/^modifier:(industrial_capacity|industry_|production_|consumer_goods|global_building|min_export|max_export|line_change|conversion_cost|equipment_conversion|country_resource|state_resource|local_resources|local_building|state_production|factory_|license_|repair_speed|state_repair|fuel_gain|base_fuel|max_fuel|trade_|economy_cost|production_factory|cic_|energy|factory_energy|expected_cic|monthly_population|military_industrial|.*_design_cost|.*design_team|.*manufacturer|lack_of_resource)/, "economy"],
  [/intel|operative|agency|^modifier:operation_|decryption|encryption|subver|crypto|spy|propaganda|root_out/, "spies"],
  [/^research:|research|technology|doctrine|mastery|special_project|scientist|project|^modifier:sp_/, "research"],
  [/compliance|resistance|garrison|occup|required_garrison/, "occupation"],
  [/opinion|guarantee|wargoal|war_goal|justify|volunteer|lend_lease|request_|faction|tension|puppet|autonomy|subject|overlord|influence|diplom|embargo|annex|improve_relations|declare_war|join_|license_|peace_score|send_/, "diplomacy"],
  [/stability|war_support|political|party|drift|ideology|advisor|_law|election|power_balance|democratic|fascis|communis|neutrality|popularity|theorist|_cost_factor$|legitimacy|civil_war|ruling/, "politics"],
  [/naval|navy|ship|submarine|carrier|convoy|screen|amphibious|invasion|mines|refit|positioning|spotting|fleet|strike_force|port/, "navy"],
  [/(^|[:_])air|air_|(^|[:_])ace|bomb|fighter|(^|[:_])cas(_|$)|nav_|paratroop|plane|sortie|rocket|missile|mission_/, "air"],
];

function statGroup({ kind, name, heading }: Gift, type: string | undefined): StatGroup {
  const id = `${kind}:${name}`.toLowerCase();
  if (kind === "stat") {
    if (/plane|airframe|fighter|bomber|^cas|(?<!anti_?)air|missile|interceptor|maritime|scout|suicide|jet/i.test(type ?? "")) return "air";
    return /ship|submarine|convoy|carrier|naval|torpedo|destroyer|cruiser|hull|screen|capital/i.test(type ?? "") ? "navy" : "army";
  }
  if (kind === "rule") return /faction|puppet|guarantee|volunteer|wargoal|war|lend|join|send|declare/.test(id) ? "diplomacy" : "politics";
  if (kind === "text") return "other";
  const found = STAT_GROUPS.find(([pattern]) => pattern.test(id))?.[1];
  if (found) return found;
  return heading !== null ? "diplomacy" : "army";
}

/** A number no real text has, to find where a line shows its own. */
const PROBE = 3.123456;
const NUMBER = /(?:§([A-Za-z]))?([+-]?)(\d[\d,]*(?:\.\d+)?)(%?)(?:§!)?/g;

/** What a line says apart from the number, and how that one looks. */
function lookOf(say: (value: number) => string | undefined): Pick<Stat, "name" | "format"> | null {
  const text = say(PROBE);
  if (!text) return null;
  // An icon can have a number of its own: "£{resources_strip|3}".
  for (const found of text.replace(/£\{[^}]*\}/g, (icon) => "\u0003".repeat(icon.length)).matchAll(NUMBER)) {
    const [whole, letter, , digits, percent] = found;
    const shown = Number(digits.replaceAll(",", ""));
    const decimals = digits.split(".")[1]?.length ?? 0;
    const near = (size: number) => Math.abs(shown - size) <= 0.51 * 10 ** -decimals;
    const times = percent !== "" && near(PROBE * 100);
    if (!times && !near(PROBE)) continue;
    // Some show gains in yellow and only losses as good or bad.
    const less = letter === "Y" ? /§([A-Za-z])-/.exec(say(-PROBE) ?? "")?.[1] : undefined;
    const good = letter === "G" || less === "R";
    const bad = letter === "R" || less === "G";
    const name = text.slice(0, found.index).replace(/:\s*$/, "") + text.slice(found.index + whole.length);
    return { name: tidy(name), format: `${good ? "+" : bad ? "-" : "Y"}=${times ? "%" : percent ? "%%" : ""}${decimals}` };
  }
  return { name: tidy(text) };
}
const tidy = (text: string) => text.replace(/:(\s*§!)\s*$/, "$1").replace(/\s{2,}/g, " ").replace(/\s+([.,:])/g, "$1").replace(/[:.\s]+$/, "").trim();

export class GainNotes {
  /** Whether what happens now is taken down. */
  on = false;
  private readonly words: Words;
  private readonly country: SaveCountry;
  private readonly stats = new Map<string, number>();
  private readonly list: Stat[] = [];
  private readonly things = new Map<string, Thing>();
  private readonly focuses = new Map<string, Gain[]>();
  /** What the tree's own focuses change: only conditions about these are kept. */
  private readonly touched: ReadonlySet<string>;
  /** Variables that are the number of a modifier → those modifiers. */
  private readonly grown = new Map<string, Block[]>();
  /** What players call the numbers a variable is behind. */
  private readonly labels = new Map<string, string[]>();
  /** Those, what they are worked out from, and what conditions ask for. */
  private readonly variables: ReadonlySet<string>;
  private readonly recalculated: ReadonlySet<string>;
  /** Sums in the script that needed a name. */
  private sums = 0;
  private readonly dates: NationGains["dates"] = {};
  private readonly dangers: NationGains["dangers"] = {};
  private readonly finder: DangerFinder;
  private readonly sequels: Sequels;
  /** Focus → the flags it puts up, and those it asks for or against. */
  private readonly flags = new Map<string, { sets: Set<string>; yes: Set<string>; no: Set<string> }>();
  /** Events whose one choice is being read. */
  private readonly telling = new Set<string>();
  /** The choices that were read and counted for the present focus. */
  private readonly chosen = new Set<string>();
  /** Those of them that bring themselves again. */
  private readonly again = new Set<string>();
  /** Scripts of the mod's own → whether they work something out. */
  private readonly working = new Map<string, boolean>();
  /** Conditions of the mod's own that are open just now. */
  private asking = 0;
  private steps: Raw[] = [];
  /** Inside an `effect_tooltip`. */
  private showing: Omit<Shown, "steps"> | null = null;
  private shows = 0;
  /** Spirits whose own effects are being read. */
  private readonly arriving = new Set<string>();
  /** Set by something whose outcome nobody can know. */
  private open = false;
  /** Inside another country, whose gains aren't ours; back in our own scope
   * numbers count again, but the words are those of the whole. */
  private away: "no" | "abroad" | "back" = "no";
  /** So many states get the same. */
  private times = 1;

  private readonly joint: ReadonlySet<string>;
  /** Focus → what it asks for. */
  private readonly rules = new Map<string, Block>();

  constructor(words: Words, trees: Iterable<Block>, sequels: Sequels, joint: ReadonlySet<string> = new Set()) {
    this.words = words;
    this.joint = joint;
    this.finder = new DangerFinder(words, sequels);
    this.sequels = sequels;
    this.country = words.tip.root;
    this.recalculated = sequels.recalculated;
    const workings = new Workings(this.country.tag);
    this.touched = touchedBy(trees, words, workings, (id) => sequels.events.get(id), (id) => {
      const event = sequels.events.get(id);
      return event ? this.finder.sureParts(event) : [];
    });
    const growing = [...this.touched].flatMap((id) => /^modifier (.+)$/.exec(id)?.[1] ?? []);
    for (const key of new Set([...growing, ...this.country.dynamicModifiers.map(({ key: own }) => own)])) {
      const block = words.tip.world.defs.dynamicModifiers.get(key);
      if (block) for (const [, name] of variablesOf(block, this.country.tag)) this.grown.set(name, [...(this.grown.get(name) ?? []), block]);
    }
    this.variables = workings.behind(this.grown.keys());
  }

  /** Takes down one focus. */
  read(id: string, script: Block, lines: readonly TipLine[]): void {
    const { words } = this;
    const asked = script.block("available") ?? new Block();
    // One several nations do together, which only another of them can pick.
    const theirs = this.finder.isAskedOfOthers(asked) && (script.block(MEMBERS) !== undefined || this.joint.has(id));
    const rule = theirs ? this.askedOfUs(asked) : asked;
    this.rules.set(id, rule);
    const parts = theirs ? REWARDS_OF_MEMBERS : REWARDS;
    const focus = theirs ? this.asMember(script) : script;
    const { dates, given } = this.asked(id, rule);
    if (theirs || (focus.number("cost") ?? 0) * words.tip.world.defs.rules.focusPointDays > MOST_DAYS) dates.self = true;
    if (Object.keys(dates).length > 0) this.dates[id] = dates;
    const dangers = this.finder.of(focus, lines, parts);
    if (dangers.length > 0) this.dangers[id] = dangers;
    this.steps = [];
    this.chosen.clear();
    this.on = true;
    words.notes = this;
    for (const part of parts) if (focus.block(part)) words.effects(focus.block(part)!);
    words.notes = null;
    this.on = false;
    for (const step of everyStep(this.steps)) if (step.do === "mark" && !step.gone && !step.days) this.flags.get(id)!.sets.add(step.flag);
    const steps = [...given, ...this.finished(this.steps)];
    if (steps.length > 0) this.focuses.set(id, steps);
  }

  /** Of what the one who picks it gets, a member's share is what names them or
   * a state of theirs: `LNS = { swap_ideas = … }`. */
  private asMember(focus: Block): Block {
    const { states } = this.words.tip.world.save;
    const own = new Set([this.country.tag, ...states.flatMap(({ id, owner }) => (owner === this.country.tag ? [String(id)] : []))]);
    const named = (block: Block): [string, Value][] => {
      // Of an `if` and what else there is instead, one way is taken.
      let isTaken = false;
      return [...block.entries()].flatMap(([key, value]): [string, Value][] => {
        if (key === null || !(value instanceof Block)) return [];
        if (own.has(key)) return [[key, value]];
        const kind = key.toLowerCase();
        if (kind === "hidden_effect") return [[key, blockOf(named(value))]];
        if (kind === "if") isTaken = false;
        if ((kind !== "if" && kind !== "else_if") || isTaken) return [];
        const limit = value.block("limit");
        if (this.isForPicker(limit)) {
          isTaken = true;
          return named(value);
        }
        // What it asks of us or our states can be answered like anything else.
        if (kind !== "if" || ![...limit!.entries()].every(([asked]) => asked !== null && own.has(asked))) return [];
        return [["if", blockOf([["limit", limit!], ...named(value)])]];
      });
    };
    const share = blockOf(named(focus.block(ORIGINATOR) ?? new Block()));
    const whole = new Block();
    for (const [key, value] of focus.entries()) if (key !== ORIGINATOR) whole.push(key, value);
    whole.push(ORIGINATOR, share);
    return whole;
  }

  /** Whether this only asks who picks the focus, which is somebody else. */
  private isForPicker(limit: Block | undefined): boolean {
    return [...(limit?.entries() ?? [])].every(([key, value]) => /^(original_)?tag$/i.test(key ?? "") && asText(value) !== this.country.tag);
  }

  /** Of what a focus asks that another nation picks: dates, and what it says of
   * this nation by name. */
  private askedOfUs(rule: Block): Block {
    return blockOf([...rule.entries()].flatMap(([key, value]): [string, Value][] => (key === this.country.tag || key?.toLowerCase() === "date" ? [[key, value]] : [])));
  }

  /** What a focus asks for outright, taken apart. */
  demandsOf(id: string): Iterable<Demand> {
    return this.demands(this.rules.get(id) ?? new Block());
  }

  demandsIn(rule: Block): Iterable<Demand> {
    return this.demands(rule);
  }

  /** What is surely so by the time a focus can be done. */
  private asked(id: string, rule: Block): { dates: FocusDates; given: Gain[] } {
    const dates: FocusDates = {};
    const given: Gain[] = [];
    const flags = { sets: new Set<string>(), yes: new Set<string>(), no: new Set<string>() };
    this.flags.set(id, flags);
    for (const [kind, value, no] of this.demands(rule)) {
      const text = asText(value) ?? "";
      switch (kind) {
        case "always":
          if ((text === "no") !== no) dates.self = true;
          break;
        case "date": {
          const [, sign, date] = /^([<>])=?\s*(\d+\.\d+\.\d+)/.exec(text) ?? [];
          if (date) dates[(sign === ">") !== no ? "from" : "until"] = date;
          break;
        }
        // Who has to rule for it surely rules by then.
        case "has_government":
          if (!no && this.words.tip.world.defs.ideologies.has(text)) given.push({ do: "rule", ideology: text, asked: true });
          this.ruledBy(dates, [text], no);
          break;
        case "has_idea":
        case "has_dynamic_modifier": {
          const thing = this.changing(kind, value);
          if (thing) given.push({ do: "assume", things: [thing], ...(no && { gone: true as const }) });
          break;
        }
        case "or": {
          const parties = value instanceof Block ? [...value.entries()].map(([key, one]) => (key?.toLowerCase() === "has_government" ? (asText(one) ?? "") : "")) : [""];
          if (!parties.includes("")) this.ruledBy(dates, parties, no);
          const rest = !no && value instanceof Block ? restUnless(value) : null;
          if (rest && this.touched.has(`flag ${rest.flag}`)) dates.without = [...(dates.without ?? []), rest];
          const things = value instanceof Block ? [...value.entries()].map(([key, one]) => this.changing(key?.toLowerCase() ?? "", one)) : [];
          if (!no && things.length > 0 && things.every((thing) => thing !== null)) given.push({ do: "assume", things });
          break;
        }
        case "has_country_flag": {
          const flag = asText(part(value, ["flag"])) ?? "";
          if (!this.touched.has(`flag ${flag}`)) break;
          const [, sign, days] = /^([<>])=?\s*(\d+)/.exec(value instanceof Block ? (value.text("days") ?? "") : "") ?? [];
          const wait = { flag, days: Number(days) };
          if (days && (sign === ">") !== no) dates.after = [...(dates.after ?? []).filter((other) => other.flag !== flag), wait];
          else if (!days) given.push({ do: "mark", flag, asked: true, ...(no && { gone: true as const }) });
          if (!days && no) dates.without = [...(dates.without ?? []), { flag }];
          if (!days || sign === ">") flags[no ? "no" : "yes"].add(flag);
          break;
        }
        // Who has to lead for it surely leads by then.
        case "has_country_leader": {
          const token = value instanceof Block && value.text("ruling_only") !== "no" ? value.text("character") : undefined;
          if (token && !no && this.touched.has(LEADERS)) given.push(...this.askedLeader(token));
        }
      }
    }
    return { dates, given };
  }

  /** A focus for some governments, in a tree that can change it. */
  private ruledBy(dates: FocusDates, parties: readonly string[], no: boolean): void {
    const { ideologies } = this.words.tip.world.defs;
    if (!this.touched.has(GOVERNMENT) || !parties.every((party) => ideologies.has(party))) return;
    dates.rule = (dates.rule ?? [...ideologies.keys()]).filter((party) => parties.includes(party) !== no);
  }

  private askedLeader(token: string): Gain[] {
    const roles = this.words.look.characters.get(token.toLowerCase())?.blocks("country_leader") ?? [];
    const parties = new Set(roles.map((role) => this.party(role.text("ideology") ?? "")));
    const [role] = roles;
    if (!role || parties.size !== 1) return [];
    return [{ do: "lead", party: [...parties][0], traits: this.traitsIn(role), who: token.toLowerCase(), asked: personName(token, this.words) }];
  }

  /** A spirit or modifier that some focus of the tree gives or takes. */
  private changing(kind: string, value: Value): string | null {
    const name = asText(kind === "has_dynamic_modifier" ? part(value, ["modifier"]) : value) ?? "";
    const { ideas, dynamicModifiers } = this.words.tip.world.defs;
    if (kind === "has_idea") return this.touched.has(ideas.named(name)) ? this.idea(name) : null;
    return kind === "has_dynamic_modifier" && this.touched.has(`modifier ${dynamicModifiers.named(name)}`) ? this.modifier(name) : null;
  }

  /** The conditions that all have to be met, one by one, also those inside
   * conditions of the mod's own. `no`: it must not be so. */
  private *demands(rule: Block, no = false, depth = 0): IterableIterator<Demand> {
    const single = (block: Block) => [...block.keys].filter((key) => !/^(not_)?tooltip$/i.test(key ?? "")).length === 1;
    const rules = [...chained(rule)];
    for (const [at, [key, value]] of rules.entries()) {
      const kind = key.toLowerCase();
      const inside = value instanceof Block ? value : (this.words.tip.world.defs.scriptedTriggers.get(key) ?? null);
      const kinds = kind === "has_country_flag" ? this.sequels.governments.get(asText(value) ?? "") : undefined;
      if (kinds) yield* this.demands(line("or", blockOf(kinds.map((ideology) => ["has_government", ideology]))), no, depth + 1);
      else if (inside === null) yield [kind, value, no];
      else if (depth > MAX_ASKED) continue;
      else if (inside !== value) {
        const not = no !== (asText(value) === "no");
        if (!not || single(inside)) yield* this.demands(inside, not, depth + 1);
      } else if (kind === "not") {
        // Several inside a NOT: none of them.
        if (!no || single(inside)) yield* this.demands(inside, !no, depth + 1);
      } else if (WRAPS.test(kind) || kind === "root" || key === this.country.tag) {
        if (!no || single(inside)) yield* this.demands(inside, no, depth + 1);
      } else if (kind === "or" && (no || single(inside))) yield* this.demands(inside, no, depth + 1);
      else if (/^else(_if)?$/.test(kind)) continue;
      else if (kind === "if" && !no) {
        const end = rules.findIndex(([other], index) => index > at && !/^else(_if)?$/i.test(other));
        yield* this.demandedAnyway(rules.slice(at, end < 0 ? undefined : end).flatMap(([, branch]) => (branch instanceof Block ? [branch] : [])), depth);
      } else yield [kind, value, no];
    }
  }

  /** What every branch that may apply demands. */
  private demandedAnyway(chain: readonly Block[], depth: number): Demand[] {
    const open: Demand[][] = [];
    for (const branch of chain) {
      const limit = branch.block("limit");
      const applies = limit ? this.ask(limit, this.words.start) : true;
      if (applies === false) continue;
      open.push([...this.demands(without(branch, STEERING), false, depth + 1)]);
      if (applies !== true) continue;
      const [first, ...others] = open;
      const isSame = (one: Demand) => (other: Demand) => one[0] === other[0] && one[2] === other[2] && asText(one[1]) !== null && asText(one[1]) === asText(other[1]);
      return first.filter((one) => others.every((demands) => demands.some(isSame(one))));
    }
    return [];
  }

  whole(order: FocusOrder): NationGains {
    const { country } = this;
    const { defs } = this.words.tip.world;
    // The laws it begins with, which others take the place of.
    const slots = new Set([...this.things.values()].map(({ slot }) => slot).filter(Boolean));
    for (const id of country.ideas) if (slots.has(defs.ideas.get(id)?.category)) this.idea(id);
    // Modifiers that grow without any focus that brings them.
    const changed = new Set([...this.focuses.values()].flatMap((steps) => [...variablesIn(steps)]));
    for (const { key } of country.dynamicModifiers) {
      const block = defs.dynamicModifiers.get(key);
      if (block && [...variablesOf(block, country.tag)].some(([, name]) => changed.has(name))) this.modifier(key);
    }
    const has = [...country.ideas, ...country.dynamicModifiers.map(({ key }) => `modifier ${key}`)].filter((id) => this.things.has(id));
    const heads: Record<string, string[]> = {};
    const who: Record<string, string> = {};
    for (const { key, leader } of country.parties) {
      heads[key] = (leader?.traits ?? []).flatMap((trait) => this.trait(trait) ?? []);
      const name = leader?.token || leader?.name;
      if (name && this.touched.has(LEADERS)) who[key] = name.toLowerCase();
    }
    const parties = this.list.flatMap(({ id }) => /^once:popularity (.+)$/.exec(id)?.[1] ?? []);
    const shares = Object.fromEntries(parties.map((party) => [party, Math.round((country.parties.find(({ key }) => key === party)?.popularity ?? 0) * 100) / 10000]));
    const gives = new Set([...this.things.values()].flatMap((thing) => thing.gives.flatMap(([, value]) => (typeof value === "string" ? [value] : []))));
    const { focuses, needed, exact } = shortened(this.focuses, gives, this.recalculated);
    const values: Record<string, number | null> = {};
    const known = new Map(Object.entries(country.variables).map(([name, value]) => [name.toLowerCase(), value]));
    known.set(SLOTS, country.researchSlots ?? BASE_SLOTS);
    const { maybeSet } = this.words.tip.world.save;
    // What is only added to comes to the same wherever it begins.
    for (const name of needed) if (!name.startsWith("~")) values[name] = known.get(name) ?? (exact.has(name) && maybeSet?.has(name) ? null : 0);
    // A save has the numbers a modifier stands at.
    for (const { key, values: live } of country.dynamicModifiers) {
      const block = defs.dynamicModifiers.get(key);
      const named = block ? [...variablesOf(block, country.tag, true)] : [];
      if (live.length > 0 && named.length === live.length) named.forEach(([, name], at) => { if (name in values) values[name] = live[at]; });
    }
    // What was only shown and never given stays out, and so does what would follow it.
    const isHeld = (id: string) => has.includes(id) || Object.values(heads).some((traits) => traits.includes(id));
    let used = usedIn(focuses.values());
    for (let before = Infinity; focuses.size < before; ) {
      before = focuses.size;
      for (const id of this.things.keys()) if (!used.has(id) && !isHeld(id)) focuses.delete(afterId(id));
      used = usedIn(focuses.values());
    }
    const things = [...this.things].filter(([id]) => used.has(id) || isHeld(id));
    for (const name of things.flatMap(([, { gives: numbers }]) => numbers.map(([, value]) => value))) if (typeof name === "string" && this.recalculated.has(name)) values[name] = null;
    return withoutUnused({
      stats: this.list, things: Object.fromEntries(things), start: { date: this.words.tip.world.save.date, has, values, ruling: country.rulingParty, heads, ...(Object.keys(who).length > 0 && { who }), ...(parties.length > 0 && { shares }) },
      focuses: Object.fromEntries(focuses), dates: this.dates, dangers: this.dangers, order: { ...order, before: this.before(order.before) },
    });
  }

  /** What only flags put in order: a focus that asks for one comes after the
   * focus that puts it up, one that must not find it there comes before. */
  private before(known: FocusOrder["before"]): FocusOrder["before"] {
    const setters = new Map<string, string[]>();
    for (const [id, { sets }] of this.flags) for (const flag of sets) setters.set(flag, [...(setters.get(flag) ?? []), id]);
    const all = new Map(Object.entries(known).map(([id, others]) => [id, new Set(others)]));
    const put = (first: string, then: string) => {
      if (first !== then && !all.get(then)?.has(first)) all.set(first, (all.get(first) ?? new Set()).add(then));
    };
    for (const [id, { yes, no }] of this.flags) {
      for (const flag of yes) {
        // Of several any one will do.
        const [first, ...others] = setters.get(flag) ?? [];
        if (first !== undefined && others.length === 0) put(first, id);
      }
      for (const flag of no) for (const other of setters.get(flag) ?? []) put(id, other);
    }
    return Object.fromEntries([...all].map(([id, others]) => [id, [...others]]));
  }

  // ---- Listening in on words.ts.

  /** One effect the reader has words for. */
  follow(kind: string, value: Value, here: Here, read: () => TipLine[] | null): TipLine[] | null {
    if (!this.on) return read();
    if (THROUGH.has(kind)) return this.through(kind, value, here, read);
    const steps = this.away === "abroad" ? undefined : STEPS[kind]?.(value, here, this);
    const { result: lines, guess } = this.words.memory.guessing(() => this.aside(read));
    if (steps && this.showing) this.show(steps, lines, here);
    else if (steps) {
      this.steps.push(...steps);
      for (const step of steps) {
        if (step.do === "gain") this.arrive(step.thing, here);
        if (step.do === "gain") for (const other of this.replacedBy(step.thing)) this.leave(other);
        if (step.do === "gain" || step.do === "lose") this.leave(step.thing);
      }
    }
    // Of a few both counts: how many, and for what. A score no modifier goes by isn't shown elsewhere.
    const last = steps?.at(-1);
    const score = last !== undefined && "name" in last && !this.grown.has(last.name);
    if (!steps || (!this.showing && (score || ALSO_SAID.has(kind)))) this.say(sayGroup(kind), lines, here, this.open || guess || kind === "event_option_tooltip");
    this.open = false;
    // The option of an event, shown before it comes.
    const said = kind === "event_option_tooltip" ? this.steps.at(-1) : undefined;
    if (said?.do === "say") said.option = asText(value);
    if (EVENT.test(kind) && !this.showing && this.away !== "abroad") this.sequel(value, here);
    if (kind === "start_civil_war" && !this.showing && value instanceof Block && this.away !== "abroad") this.meanwhile(value, here);
    return lines;
  }

  /** What the nation gets out of its own civil war: the rest of the block is
   * about the other side. */
  private meanwhile(war: Block, here: Here): void {
    const { words } = this;
    if (samePlace(here.scope, words.tip.rootScope) !== true) return;
    for (const [key, value] of war.entries()) if (/^(root|prev)$/i.test(key ?? "") && value instanceof Block) words.effects(value, { ...here, hidden: true });
  }

  private through(kind: string, value: Value, here: Here, read: () => TipLine[] | null): TipLine[] | null {
    if (kind === "effect_tooltip" && !this.showing) return this.preview(here, read);
    const from = this.steps.length;
    const lines = read();
    if (kind === "custom_override_tooltip") {
      const inside = this.steps.slice(from);
      const counted = inside.length > 0 && !inside.some((step) => "name" in step) && value instanceof Block
        && [...value.keys].every((key) => key === null || /^(tooltip|log)$/i.test(key) || Object.hasOwn(STEPS, key.toLowerCase()));
      if (!counted) this.say("words", lines, here);
    } else if (this.open) this.say("words", lines, here, true);
    this.open = false;
    return lines;
  }

  /** `effect_tooltip` does nothing itself. Often the script does the same out
   * of sight, but it can also be what an event or a decision brings later. */
  private preview(here: Here, read: () => TipLine[] | null): TipLine[] | null {
    const outer = this.steps;
    const last = outer.at(-1);
    const title = last?.do === "say" && last.group === "words" && !last.maybe ? last : undefined;
    this.steps = [];
    this.showing = { at: ++this.shows, titled: title !== undefined && isTitle(title.lines.at(-1)!) };
    const lines = read() ?? [];
    const inside = this.steps;
    [this.steps, this.showing] = [outer, null];
    const [first] = inside;
    if (title && ON_CONDITION.test(plainly(title.lines.at(-1)!))) {
      outer.pop();
      this.say("words", [...title.lines, ...lines.map((line) => ({ ...line, depth: line.depth + 1 }))], here, true);
    } else if (first?.do === "say" && first.group === "words" && ON_CONDITION.test(plainly(first.lines[0]))) this.say("words", lines, here, true);
    else outer.push(...inside);
    this.open = false;
    return lines;
  }

  private show(steps: readonly Raw[], lines: readonly TipLine[] | null, here: Here): void {
    if (steps.length === 0 || here.hidden || !lines?.length || this.away !== "no") return;
    this.steps.push({ do: "say", group: "words", lines: [...lines], maybe: true, shown: { ...this.showing!, steps } });
  }

  /** What a national spirit does by itself as soon as it is there. */
  private arrive(id: string, here: Here): void {
    const block = this.words.tip.world.defs.ideas.get(id)?.block.block("on_add");
    if (!block || this.arriving.has(id)) return;
    this.arriving.add(id);
    this.words.effects(this.withoutSums(block), { ...here, hidden: true });
    this.arriving.delete(id);
  }

  /** What a spirit does without the mod's own scripts that work something out:
   * in Millennium Dawn every law has the whole budget worked out anew. */
  private withoutSums(block: Block): Block {
    return without(block, new Set([...block.keys].flatMap((key) => (key && this.worksOut(key) ? [key.toLowerCase()] : []))));
  }

  private worksOut(name: string): boolean {
    const known = this.working.get(name);
    if (known !== undefined) return known;
    const script = this.words.look.scriptedEffects.get(name);
    this.working.set(name, false);
    const has = (block: Block): boolean => [...block.entries()].some(([key, value]) => SCRATCH_STEP.test(key ?? "") || (value instanceof Block ? has(value) : this.worksOut(key ?? "")));
    const answer = script !== undefined && has(script);
    this.working.set(name, answer);
    return answer;
  }

  /** Who holds its place on the first day. */
  private replacedBy(id: string): string[] {
    const { slot } = this.things.get(id) ?? {};
    const { ideas } = this.words.tip.world.defs;
    return slot ? this.country.ideas.filter((other) => other !== id && ideas.get(other)?.category === slot) : [];
  }

  /** What it does once it is gone, whichever way. */
  private leave(id: string): void {
    const { words } = this;
    const block = words.tip.world.defs.ideas.get(id)?.block.block("on_remove");
    if (!block || this.focuses.has(afterId(id))) return;
    this.focuses.set(afterId(id), []);
    const steps = this.apart(() => words.memory.justAsking(() => words.effects(this.withoutSums(block), { ...words.start, hidden: true })));
    this.focuses.set(afterId(id), this.finished(steps));
  }

  /** An event of the nation's own with a single choice, or none, happens as it
   * stands. One with several is only named. */
  private sequel(value: Value, here: Here): void {
    const { words } = this;
    const id = asText(part(value, ["id"])) ?? "";
    const event = this.sequels.events.get(id);
    // Some news is only for everybody else.
    if (!event || event.text("fire_for_sender") === "no" || samePlace(here.scope, words.tip.rootScope) !== true) return;
    if (this.telling.has(id)) this.again.add(id);
    if (this.telling.has(id) || this.telling.size >= MAX_EVENTS) return;
    const parts = this.finder.sureParts(event);
    if (parts.length === 0) return;
    const inner: Here = { ...words.start, hidden: event.text("hidden") === "yes" };
    this.telling.add(id);
    asReceiver(here, words, () => words.memory.justAsking(() => {
      const when = event.block("trigger") ? this.ask(event.block("trigger")!, inner) : true;
      if (when === false || when === null) return;
      const once = this.apart(() => { for (const block of parts) words.effects(block, inner, OPTION_WORDS); });
      const steps = this.again.delete(id) ? repeating(once) : once;
      if (when === true) {
        this.steps.push(...steps);
        for (const block of parts) this.chosen.add(block.text("name") ?? "");
      }
      else if (steps.length > 0) this.steps.push({ do: "choose", options: [[when, steps]] });
    }));
    this.telling.delete(id);
  }

  /** The steps of a script of its own. */
  private apart(read: () => unknown): Raw[] {
    const [steps, away, times, open] = [this.steps, this.away, this.times, this.open];
    [this.steps, this.away, this.times] = [[], "no", 1];
    read();
    const found = this.steps;
    [this.steps, this.away, this.times, this.open] = [steps, away, times, open];
    return found;
  }

  /** Nobody sees a flag, but a later focus may ask for one. */
  flag(kind: string, value: Value, here: Here): void {
    if (!this.on || this.showing || !/^(set|clr)_country_flag$/.test(kind) || samePlace(here.scope, this.words.tip.rootScope) !== true) return;
    const days = value instanceof Block ? this.numberOf(value.get("days"), here) : undefined;
    this.steps.push({ do: "mark", flag: asText(part(value, ["flag"])) ?? "", ...(kind.startsWith("clr") ? { gone: true as const } : days !== undefined && days > 0 && { days }) });
  }

  /** A step into another country, state or group of them. */
  into(step: ScopeStep, kind: string, value: Block, here: Here, read: () => TipLine[]): TipLine[] {
    if (!this.on) return read();
    const { scope } = step;
    const every = /^(every|all)_/.test(kind);
    const before = [this.away, this.times] as const;
    if (scope.kind === "country" && samePlace(scope, this.words.tip.rootScope) === true) {
      if (this.away === "abroad") this.away = "back";
    } else if (scope.kind === "state" && this.away !== "abroad" && (every ? this.isSomeOfOurs(kind, value, here) : this.isOurs(scope.id))) {
      const named = every ? this.ownAmong(value, here) : null;
      this.times *= Math.min(numberOf(value.get("random_select_amount"), this.words, here) ?? named ?? 1, every ? (named ?? this.ownStates) : Infinity);
    } else {
      const country = scope.kind === "country" && !every && !/^random_/.test(kind);
      const all = scope.kind === "character" && scope.token !== undefined && this.away !== "abroad" && !this.showing && this.ofPerson(scope.token, value, here);
      if (country) this.away = "abroad";
      const lines = country ? read() : this.aside(read);
      [this.away, this.times] = before;
      if (this.away === "no" && !all) this.say(scope.kind === "country" ? "abroad" : scope.kind === "state" ? "states" : scope.kind === "character" ? "people" : "companies", lines, here, this.open);
      this.open = false;
      return lines;
    }
    const from = this.steps.length;
    const lines = read();
    [this.away, this.times] = before;
    if (scope.kind === "state" && lines.length > 1 && isTitle(lines[0])) this.under(lines[0], from);
    return lines;
  }

  /** What is only said of a state stands below its name. */
  private under(title: TipLine, from: number): void {
    const known = new Map<string, TipLine[]>();
    for (const step of this.steps.splice(from)) {
      if (step.do !== "say" || step.shown || step.lines[0]?.text === title.text) {
        this.steps.push(step);
        continue;
      }
      const key = `${step.group} ${step.maybe ?? ""} ${step.option ?? ""}`;
      const lines = known.get(key);
      if (lines) lines.push(...step.lines);
      else {
        known.set(key, [title, ...step.lines]);
        this.steps.push({ ...step, lines: known.get(key)! });
      }
    }
  }

  /** What becomes of a leader, written with the person: `PRC_mao_zedong = {
   * swap_country_leader_traits = … }`. Whether that is all there is to say. */
  private ofPerson(token: string, block: Block, here: Here): boolean {
    let all = true;
    for (const [key, value] of block.entries()) {
      const kind = key?.toLowerCase() ?? "";
      const steps = OF_PERSON[kind]?.(value, token, here, this);
      if (steps) this.steps.push(...steps);
      if (kind !== "log" && (!steps || ALSO_SAID.has(kind))) all = false;
    }
    return all;
  }

  /** `every_owned_state = { random_select_amount = 4 … }`: as many as four. Or
   * those the script names, `state = 485`, which are ours. */
  private isSomeOfOurs(kind: string, block: Block, here: Here): boolean {
    if (!/^every_((owned|core|controlled|owned_controlled)_)?state$/.test(kind)) return false;
    const named = this.ownAmong(block, here);
    if (named !== null) return named > 0;
    return kind !== "every_state" && (numberOf(block.get("random_select_amount"), this.words, here) ?? 0) > 0;
  }

  /** How many of the states a limit names are the nation's own and meet the
   * rest of it. Null: it names none, or nobody can say. */
  private ownAmong(block: Block, here: Here): number | null {
    const limit = block.block("limit");
    const { words } = this;
    const statesIn = (rule: Block): number[] => [...rule.entries()].flatMap(([key, value]) => (/^(state|id)$/i.test(key ?? "") ? [Number(asText(value))] : []));
    const lists = [...(limit?.entries() ?? [])].flatMap(([key, value]): number[][] => {
      if (/^(state|id)$/i.test(key ?? "")) return [[Number(asText(value))]];
      const inside = key?.toLowerCase() === "or" && value instanceof Block ? statesIn(value) : [];
      return inside.length > 0 && value instanceof Block && inside.length === value.size ? [inside] : [];
    });
    if (!limit || lists.length === 0) return null;
    const own = new Set(words.tip.world.save.states.flatMap(({ id, owner }) => (owner === this.country.tag ? [id] : [])));
    const answers = [...new Set(lists[0])].filter((id) => own.has(id)).map((id) => words.memory.justAsking(() => words.holds(limit, { ...here, scope: { kind: "state", id } })));
    return answers.includes(null) ? null : answers.filter(Boolean).length;
  }

  private get ownStates(): number {
    return Math.max(1, this.words.tip.world.save.states.filter(({ owner }) => owner === this.country.tag).length);
  }

  /** What may or may not happen: only the words of it. */
  unsure<T>(read: () => T): T {
    const result = this.on ? this.aside(read) : read();
    this.open = true;
    return result;
  }

  private aside<T>(read: () => T): T {
    const was = this.on;
    this.on = false;
    const result = read();
    this.on = was;
    return result;
  }

  /** `if`, `else_if` and `else`: which one it is may hang on earlier focuses. */
  choose(chain: readonly Choice[], here: Here): TipLine[] {
    const { words } = this;
    const open: { ask: Ask; choice: Choice }[] = [];
    for (const choice of chain) {
      const ask = choice.limit ? this.ask(choice.limit, here) : true;
      if (ask === false) continue;
      open.push({ ask, choice });
      if (ask === true) break;
    }
    if (open.length === 0) {
      this.later(chain, here);
      return [];
    }
    if (open[0].ask === true) return words.effects(open[0].choice.block, here, STEERING);
    const complete = open.at(-1)!.ask === true;
    const likely = this.asOfNow(chain, open.map(({ choice }) => choice), here);
    const deeper: Here = { ...here, depth: here.depth + 1 };
    const outer = this.steps;
    const results = words.memory.suppose(open.map(({ choice }) => () => {
      this.steps = [];
      const lines = words.effects(choice.block, deeper, STEERING);
      return { lines, steps: this.steps };
    }), (all) => all, complete, likely);
    this.steps = outer;
    const lines = here.hidden || results.every((result) => result.lines.length === 0)
      ? []
      : this.aside(() => words.alternatives(open.map(({ choice }) => choice), results.map((result) => result.lines), here));
    const unknown = open.some(({ ask }) => isOpen(ask));
    const all = results.flatMap(({ steps }) => steps);
    if (this.showing) {
      const shown = all.flatMap((step) => step.shown?.steps ?? []);
      if (shown.length > 0) this.show(shown, lines, here);
      else if (all.length > 0) this.say("words", lines, here, unknown);
    } else if (all.length > 0) {
      this.steps.push({ do: "choose", options: results.map(({ steps }, at) => [open[at].ask, steps]), complete, open: unknown, ...(lines.length > 0 && unknown && { lines: flush(lines) }) });
    }
    return lines;
  }

  /** None of these applies as things stand, but that can change by the time
   * the focus is done: more factories, a war. */
  private later(chain: readonly Choice[], here: Here): void {
    if (here.hidden || this.showing || this.away !== "no") return;
    const { words } = this;
    // "Not done yet" of what this very focus has just done.
    const up = new Set(this.steps.flatMap((step) => (step.do === "mark" && !step.gone && !step.asked ? [step.flag] : [])));
    const isOver = (limit: Block) => up.size > 0 && [...this.demands(limit)].some(([kind, value, no]) => no && kind === "has_country_flag" && up.has(asText(value) ?? ""));
    const open = chain.filter(({ limit }) => limit && !this.isFixed(limit) && !isOver(limit));
    if (open.length === 0) return;
    const inner: Here = { ...here, depth: here.depth + 1 };
    const lines = words.memory.justAsking(() => this.aside(() => words.alternatives(open, words.memory.suppose(open.map(({ block }) => () => words.effects(block, inner, STEERING))), here)));
    this.say("words", lines, here, true);
  }

  /** Whether these conditions will never be met, whatever happens. */
  private isFixed(limit: Block): boolean {
    const { words } = this;
    return [...limit.entries()].some(([key, value]) => {
      const kind = key?.toLowerCase() ?? "";
      if (value instanceof Block && /^(and|hidden_trigger)$/.test(kind)) return this.isFixed(value);
      const inside = value instanceof Block && /^(not|or)$/.test(kind) ? [...value.keys] : [key];
      return inside.every((name) => FIXED.test(name ?? "")) && words.memory.justAsking(() => words.holds(line(key, value), words.start)) === false;
    });
  }

  /** Which of the open ones it is if no focus was done before: what the texts
   * go by. -1: none of them. */
  private asOfNow(chain: readonly Choice[], open: readonly Choice[], here: Here): number | undefined {
    for (const choice of chain) {
      const applies = choice.limit ? this.words.holds(choice.limit, here) : true;
      if (applies === null) return undefined;
      const at = open.indexOf(choice);
      if (applies) return at < 0 ? undefined : at;
    }
    return -1;
  }

  /** What only a running game knows is answered as of now, like in the window. */
  private ask(limit: Block, here: Here): Ask {
    const asks: Ask[] = [];
    /** Whether a branch of the present if chain applied. */
    let taken: Ask = false;
    for (const [key, value] of chained(limit)) {
      const kind = key.toLowerCase();
      let ask: Ask;
      if (/^(if|else_if|else)$/.test(kind) && value instanceof Block) {
        const before: Ask = kind === "if" ? false : taken;
        if (before === true) continue;
        const when = kind !== "else" && value.block("limit") ? this.ask(value.block("limit")!, here) : true;
        taken = before === false ? when : null;
        ask = when === false ? true : taken === true ? this.ask(without(value, STEERING), here) : null;
      } else ask = this.one(kind, key, value, here);
      if (ask === false) return false;
      if (ask !== true) asks.push(ask);
    }
    return asks.length === 0 ? true : together(asks, "all");
  }

  private one(kind: string, key: string, value: Value, here: Here): Ask {
    const ours = samePlace(here.scope, this.words.tip.rootScope) === true;
    if (value instanceof Block) {
      if (kind === "and" || kind === "hidden_trigger" || kind === "root" || key === this.country.tag || (kind === "this" && ours)) return this.ask(value, kind === "root" || key === this.country.tag ? { ...here, scope: this.words.tip.rootScope } : here);
      if (kind === "or") {
        const asks = [...value.entries()].map(([name, inner]) => this.one(name?.toLowerCase() ?? "", name ?? "", inner, here)).filter((ask) => ask !== false);
        return asks.includes(true) ? true : asks.length === 0 ? false : together(asks, "any");
      }
      if (kind === "not") {
        // None of these.
        const asks = [...value.entries()].map(([name, inner]) => this.one(name?.toLowerCase() ?? "", name ?? "", inner, here)).filter((ask) => ask !== false);
        return asks.includes(true) ? false : asks.length === 0 ? true : opposite(together(asks, "any"));
      }
      if (kind === "custom_trigger_tooltip" || kind === "custom_override_tooltip") {
        const rest = new Block();
        for (const [name, inner] of value.entries()) if (name?.toLowerCase() !== "tooltip") rest.push(name, inner);
        return this.ask(rest, here);
      }
    }
    if (ours) {
      const id = asText(kind === "has_dynamic_modifier" ? part(value, ["modifier"]) : value) ?? "";
      if (/^has_(idea|dynamic_modifier)$/.test(kind)) {
        const thing = this.changing(kind, value);
        if (thing) return { has: thing };
      }
      if (this.touched.has(LEADERS)) {
        const ask = this.askOfLeader(kind, value);
        if (ask !== undefined) return ask;
      }
      if (kind === "has_completed_focus" && this.touched.has(`focus ${id}`)) return { focus: id };
      const kinds = kind === "has_country_flag" ? this.sequels.governments.get(id) : undefined;
      if (kinds) return together(kinds.map((ruling) => ({ ruling })), "any");
      if (kind === "has_country_flag" && this.touched.has(`flag ${id}`)) return { flag: id };
      if (kind === "has_government" && this.words.tip.world.defs.ideologies.has(id)) return { ruling: id };
      const [, sign, slots] = /^([<>]=?)?\s*(\d+)$/.exec(kind === "amount_research_slots" ? (asText(value) ?? "") : "") ?? [];
      if (slots) return { value: SLOTS, is: COMPARE[sign ?? "="], than: Number(slots) };
    }
    if (kind === "date") {
      const [, sign, date] = /^([<>])=?\s*(\d+\.\d+\.\d+)/.exec(asText(value) ?? "") ?? [];
      // Only what is still to come hangs on when the focus is done.
      const isLater = date !== undefined && this.words.holds(line("date", `<${date}`), this.words.start) === true;
      if (isLater) return sign === ">" ? { after: date } : { not: { after: date } };
    }
    const script = value instanceof Block ? undefined : this.words.tip.world.defs.scriptedTriggers.get(key);
    if (script && this.asking < MAX_ASKED && !hasSums(script)) {
      this.asking++;
      const inside = this.ask(script, here);
      this.asking--;
      return asText(value) === "no" ? opposite(inside) : inside;
    }
    if (kind === "check_variable" && value instanceof Block) {
      const ask = this.askOfScore(value, here);
      if (ask !== undefined) return ask;
    }
    if (kind === "is_ai") return asText(value) === "no";
    const { result, guess } = this.reader.memory.guessing(() => this.words.holds(line(key || null, value), here));
    return guess || this.isUpToOthers(kind, key, value) ? null : result;
  }

  /** Whether it is about another nation that may be somebody else's by then:
   * its government, or its place in the world when the tree itself is after it. */
  private isUpToOthers(kind: string, key: string, value: Value): boolean {
    const isFate = (tag: string) => this.touched.has(`fate ${tag}`);
    if (!(value instanceof Block)) return FATE_WITH.test(kind) && isFate(asText(value) ?? "");
    if (!TAG.test(key) || key === this.country.tag) return false;
    const about = (block: Block): boolean =>
      [...block.entries()].some(([name, inner]) => (inner instanceof Block ? about(inner) : /^has_government$/i.test(name ?? "") || (FATE_OF.test(name ?? "") && isFate(key))));
    return about(value);
  }

  /** Who leads, and what they are like. Undefined when it is about neither. */
  private askOfLeader(kind: string, value: Value): Ask | undefined {
    if (kind === "has_country_leader_with_trait") {
      const trait = this.trait(asText(value) ?? "");
      return trait ? { has: trait } : undefined;
    }
    if (kind === "has_country_leader" && value instanceof Block && value.text("ruling_only") !== "no") {
      const token = value.text("character");
      if (token) return { leader: token.toLowerCase() };
      const name = value.text("name");
      if (!name) return undefined;
      const known = this.country.parties.find(({ leader }) => leader?.name === name)?.leader?.token;
      return known ? { any: [{ leader: name.toLowerCase() }, { leader: known.toLowerCase() }] } : { leader: name.toLowerCase() };
    }
    // `SOV_lev_trotsky = { is_country_leader = yes }`
    if (!(value instanceof Block) || value.size !== 1 || !this.words.look.characters.has(kind)) return undefined;
    const leads = value.text("is_country_leader");
    return leads === undefined ? undefined : leads === "no" ? { not: { leader: kind } } : { leader: kind };
  }

  /** `{ x > 5 }`, `{ x = 5 compare = greater_than }` and `{ var = x value = 5
   * compare = greater_than }`. Undefined when no focus changes the variable. */
  private askOfScore(block: Block, here: Here): Ask | undefined {
    const long = block.text("var");
    const [name, right] = long === undefined
      ? ([...block.entries()].find(([key]) => key !== null && !/^(tooltip|compare)$/i.test(key)) ?? [null, undefined])
      : [long, block.get("value")];
    if (name === null || right instanceof Block) return undefined;
    const [, sign, word] = /^([<>]=?|!=)?([\s\S]*)$/.exec(asText(right) ?? "") ?? [];
    const [value, than] = [this.holder(name, here) ?? this.known(name, here), this.holder(word, here) ?? this.known(word, here)];
    if (this.holder(name, here) === null && this.holder(word, here) === null) return undefined;
    return { value, is: COMPARE[block.text("compare")?.toLowerCase() ?? sign ?? "="] ?? "=", than };
  }

  private say(group: SayGroup, lines: readonly TipLine[] | null, here: Here, maybe = false): void {
    if (here.hidden || !lines?.length || this.away !== "no") return;
    this.steps.push({ do: "say", group, lines: [...lines], ...(maybe && { maybe: true as const }) });
  }

  // ---- Once all of a focus is known.

  private finished(raw: readonly Raw[]): Gain[] {
    const all = [...everyStep(raw)];
    this.asShown(all);
    const gone = this.repeated(raw, all);
    for (const step of all) if (step.do === "say" && step.option !== undefined && this.chosen.has(step.option)) gone.add(step);
    // A stand-in shown for a modifier that grows out of sight.
    if (all.some((step) => "name" in step && !step.shown && this.grown.has(step.name))) {
      for (const step of all) if (step.shown && !step.shown.titled) gone.add(step);
    }
    return this.tidied(raw, gone);
  }

  /** Where a nation learns slower the script gives more experience, so that
   * what arrives is what the focus shows. */
  private asShown(all: readonly Raw[]): void {
    const real = all.filter((step) => step.do === "add" && !step.shown);
    for (const step of all) {
      if (step.do !== "say" || !step.shown) continue;
      for (const one of step.shown.steps) {
        if (one.do !== "add" || !EXPERIENCE.test(this.list[one.stat].id)) continue;
        const same = real.filter((other) => other.do === "add" && other.stat === one.stat);
        if (same.length === 1 && same[0].do === "add" && same[0].amount > one.amount && one.amount > 0) same[0].amount = one.amount;
      }
    }
  }

  /** What is only shown because the script does the same elsewhere. */
  private repeated(raw: readonly Raw[], all: readonly Raw[]): Set<Raw> {
    type Choose = Raw & { do: "choose" };
    /** Null: it surely happens. */
    const real = new Map<string, Choose | null>();
    const sums = new Map<number, number>();
    const walk = (steps: readonly Raw[], inside: Choose | null) => {
      for (const step of steps) {
        if (step.shown) continue;
        if (step.do === "choose") for (const [, inner] of step.options) walk(inner, inside ?? step);
        else for (const key of this.keysOf(step)) if (inside === null || !real.has(key)) real.set(key, inside);
        if (step.do === "add" && inside === null) sums.set(step.stat, (sums.get(step.stat) ?? 0) + step.amount);
      }
    };
    walk(raw, null);
    for (const [stat, amount] of sums) real.set(addKey(stat, amount), null);
    const gone = new Set<Raw>();
    for (const step of all) {
      if (step.do !== "say" || !step.shown) continue;
      const found = step.shown.steps.map((one) => this.keysOf(one).find((key) => real.has(key)));
      if (!found.every((key) => key !== undefined)) continue;
      gone.add(step);
      const choice = found.map((key) => real.get(key)).find((one) => one);
      if (choice?.open) choice.lines ??= flush(step.lines);
    }
    return gone;
  }

  /** What makes two steps the same. */
  private keysOf(step: Raw): string[] {
    if (step.do === "add") return [addKey(step.stat, step.amount)];
    if (step.do !== "gain" && step.do !== "lose") return [JSON.stringify(step)];
    const gives = this.things.get(step.thing)?.gives ?? [];
    return [`${step.do} ${step.thing}`, ...(gives.length > 0 ? [`${step.do} like ${JSON.stringify(gives)}`] : [])];
  }

  /** Without what is `gone`, and what belongs together in one piece. */
  private tidied(raw: readonly Raw[], gone: ReadonlySet<Raw>): Gain[] {
    const kept: Gain[] = [];
    const told = new Set<number>();
    raw.forEach((step, at) => {
      const last = kept.at(-1);
      if (step.do === "choose") {
        const options = step.options.map(([ask, inner]): [Ask, Gain[]] => [ask, this.tidied(inner, gone)]);
        // The same in one state or another is the same.
        const [first, ...others] = options.map(([, inner]) => JSON.stringify(inner));
        const [placeless, ...rest] = options.map(([, inner]) => JSON.stringify(inner.map(anywhere)));
        if (step.complete && others.every((other) => other === first)) kept.push(...options[0][1]);
        else if (step.complete && rest.every((other) => other === placeless)) kept.push(...options[0][1].map(anywhere));
        else if (options.some(([, inner]) => inner.length > 0)) kept.push({ do: "choose", options, ...(step.lines && { lines: step.lines }) });
        return;
      }
      const { shown, option, ...gain } = step;
      if (option !== undefined && gone.has(step)) return;
      if (gain.do === "add") {
        const same = kept.find((other) => other.do === "add" && other.stat === gain.stat && other.at === gain.at);
        if (same?.do === "add") same.amount += gain.amount;
        else kept.push({ ...gain });
        return;
      }
      if (gain.do !== "say") {
        kept.push(gain);
        return;
      }
      if (shown) {
        if (told.has(shown.at)) return;
        // All that is left of one block, below its title.
        const block = raw.slice(at).filter((one) => one.do === "say" && one.shown?.at === shown.at);
        told.add(shown.at);
        const lines = block.flatMap((one) => (one.do === "say" && !gone.has(one) ? one.lines : []));
        const title = shown.titled ? takeTitle(kept) : undefined;
        if (lines.length > 0) kept.push({ do: "say", group: "words", lines: title ? [title, ...lines.map(deeper)] : lines, maybe: true });
        return;
      }
      if (last?.do === "say" && last.group === gain.group && last.maybe === gain.maybe) {
        last.lines.push(...gain.lines);
        return;
      }
      // "Available as Theorist:" belongs to whoever is named next.
      const title = gain.maybe || (gain.group === "decisions" && endsInWarGoal(last)) ? undefined : takeTitle(kept);
      kept.push({ ...gain, lines: title ? [title, ...gain.lines.map(deeper)] : [...gain.lines] });
    });
    const changes = kept.flatMap((step) => {
      const by = step.do === "change" ? step.by : step.do === "set" ? step.value : null;
      return typeof by === "number" && by !== 0 && "name" in step ? this.labelsOf(step.name).map((label) => ({ label, by: Math.abs(by) })) : [];
    });
    return kept.flatMap((step): Gain[] => {
      if (step.do === "choose" && step.lines) return [{ ...step, lines: withTargets(step.lines) }];
      if (step.do !== "say") return [step];
      const lines = withTargets(step.group === "words" && !step.maybe && changes.length > 0 ? withoutChanges(flush(step.lines), changes) : flush(step.lines));
      return lines.length > 0 ? [{ ...step, lines }] : [];
    });
  }

  private labelsOf(variable: string): string[] {
    const known = this.labels.get(variable);
    if (known) return known;
    const labels = (this.grown.get(variable) ?? []).flatMap((block) => {
      const variables = new Map(variablesOf(block, this.country.tag));
      const gifts = giftsOf(block, this.words, this.words.start).filter(({ heading, kind, name }) => heading === null && kind === "modifier" && variables.get(name) === variable);
      return gifts.flatMap((gift) => plainText(lookOf(this.wording(gift))?.name ?? "").toLowerCase() || []);
    });
    this.labels.set(variable, labels);
    return labels;
  }

  // ---- What is counted.

  private isOurs(id: number | null): boolean {
    if (id === null) return true;
    const { save, states } = this.words.tip.world;
    const owner = save.states.find((state) => state.id === id)?.owner;
    const state = states?.get(id);
    return owner === this.country.tag || (state !== undefined && coresOf(state).includes(this.country.tag));
  }

  /** The place in the list of what a gift counts towards; null when players
   * don't get to see it. */
  private statOf(gift: Gift, type?: string): number | null {
    const flag = gift.kind === "rule" || gift.kind === "text" ? ` ${gift.value}` : "";
    const id = `${gift.kind}:${gift.kind === "modifier" ? gift.name.toLowerCase() : gift.name}${gift.heading === null ? "" : ` @${gift.heading}`}${flag}`;
    const known = this.stats.get(id);
    if (known !== undefined) return known < 0 ? null : known;
    const look = lookOf(this.wording(gift));
    if (!look) this.stats.set(id, -1);
    return look && this.stat(id, { ...look, name: gift.heading === null ? look.name : `${paint(gift.heading, "Y")}: ${look.name}`, group: statGroup(gift, type) });
  }

  /** How the game words it, whatever the number. */
  private wording(gift: Gift): (value: number) => string | undefined {
    const { words } = this;
    const fixed = gift.kind === "rule" || gift.kind === "text";
    return (value) => {
      const lines = giftLines([{ ...gift, heading: null, ...(!fixed && { value }) }], words, words.start).filter(({ unsure }) => !unsure);
      return lines.map(({ text }) => text).join(" ") || undefined;
    };
  }

  modifierStat(name: string): number | null {
    return this.statOf({ heading: null, kind: "modifier", name, value: 1 });
  }

  stat(id: string, look: Omit<Stat, "id">): number {
    const known = this.stats.get(id);
    if (known !== undefined) return known;
    this.stats.set(id, this.list.length);
    this.list.push({ id, ...look });
    return this.list.length - 1;
  }

  private gives(gifts: readonly Gift[], equipment?: Block): Thing["gives"] {
    const types = new Map([...(equipment?.keys ?? [])].map((type) => [equipmentName(type ?? "", this.words), type ?? ""]));
    return gifts.flatMap((gift): Thing["gives"] => {
      if (Number.isNaN(gift.value) || (gift.value === 0 && gift.kind !== "rule")) return [];
      const stat = this.statOf(gift, types.get(gift.heading ?? ""));
      return stat === null ? [] : [[stat, gift.kind === "rule" ? 1 : gift.value]];
    });
  }

  /** Null: there is nothing by that name. */
  idea(written: string): string | null {
    const { words } = this;
    const { defs } = words.tip.world;
    const id = defs.ideas.has(written) ? defs.ideas.named(written) : words.look.advisors.named(written);
    if (this.things.has(id)) return id;
    const advisor = words.look.advisors.get(id);
    const idea = defs.ideas.get(id);
    const block = advisor?.role ?? idea?.block;
    if (!block) return null;
    const key = idea?.block.text("name") ?? id;
    this.things.set(id, {
      name: advisor ? personName(advisor.character, words) : words.tip.nameFor(id, key),
      ...(!advisor && idea && defs.onePerNation.has(idea.category) && { slot: idea.category }),
      ...(!advisor && idea?.category === "hidden_ideas" && !words.tip.has(key) && { hidden: true as const }),
      gives: this.gives(ideaGifts(block, words, words.start).filter(({ name }) => !advisor || name !== "command_cap_increase"), block.block("equipment_bonus")),
    });
    if (!advisor) Object.assign(this.things.get(id)!, this.endOf(block, idea !== undefined && defs.lawCategories.has(idea.category)));
    return id;
  }

  /** What takes a spirit away: something the focuses bring about, or the game.
   * Many have an empty `cancel`, which nothing meets; and what is so on the first
   * day has to change before anybody gives the spirit. One that isn't
   * `available` any more goes as well, unless the script says it stays. */
  private endOf(idea: Block, isLaw: boolean): Pick<Thing, "ends" | "until"> {
    const { words } = this;
    const cancel = idea.block("cancel") ?? new Block();
    const needs = (isLaw || idea.text("cancel_if_invalid") === "no" ? undefined : idea.block("available")) ?? new Block();
    if (mentions(cancel, ENDS, words) || mentions(needs, WARS, words) || mentions(needs, /^date$/i, words, (value) => asText(value)?.startsWith("<") === true)) return { until: true };
    const asks = words.memory.justAsking(() => [cancel.size > 0 ? this.ask(cancel, words.start) : false, opposite(this.ask(needs, words.start))]);
    const open = asks.filter((ask) => typeof ask === "object" && ask !== null);
    return open.length > 0 ? { ends: together(open, "any") } : {};
  }

  modifier(written: string): string | null {
    const { words } = this;
    const key = words.tip.world.defs.dynamicModifiers.named(written);
    const id = `modifier ${key}`;
    if (this.things.has(id)) return id;
    const block = words.tip.world.defs.dynamicModifiers.get(key);
    if (!block) return null;
    const variables = new Map(variablesOf(block, this.country.tag));
    const gifts = giftsOf(block, words, words.start);
    const fixed = gifts.filter(({ heading, kind, name }) => heading !== null || kind !== "modifier" || !variables.has(name));
    const growing = gifts.filter((gift) => !fixed.includes(gift)).flatMap((gift): Thing["gives"] => {
      const stat = this.statOf(gift);
      return stat === null ? [] : [[stat, variables.get(gift.name)!]];
    });
    this.things.set(id, { name: words.tip.nameFor(key, block.text("name") ?? key), gives: [...this.gives(fixed, block.block("equipment_bonus")), ...growing] });
    return id;
  }

  /** The traits listed in a leader's role. */
  traitsIn(role: Block | undefined): string[] {
    return (role?.block("traits")?.items() ?? []).flatMap((trait) => this.trait(asText(trait) ?? "") ?? []);
  }

  trait(written: string): string | null {
    const { words } = this;
    const key = words.tip.world.defs.traits.named(written);
    const id = `trait ${key}`;
    if (this.things.has(id)) return id;
    if (!words.tip.world.defs.traits.has(key)) return null;
    this.things.set(id, { name: traitName(key, words), gives: this.gives(traitGifts(key, words, words.start)) });
    return id;
  }

  /** `add_stability = 0.05`: a number that counts by itself. */
  once(kind: string, id: string, name: string, group: StatGroup, format: string, value: Value, amount: number | undefined, place: { at?: string; room?: number } = {}): Gain[] | undefined {
    if (amount === undefined) return undefined;
    if (amount === 0) return [];
    const icon = this.words.icons.effect(kind, value);
    return [{ do: "add", stat: this.stat(id, { name: icon ? `${icon} ${name}` : name, group, format }), amount: amount * this.times, ...place }];
  }

  /** The state this happens in, and how many more levels fit there. Nothing
   * when there is no limit, or nobody knows which state it is. */
  roomFor(building: string, { scope }: Here, province?: number): { at?: string; room?: number } {
    const { defs, save, states } = this.words.tip.world;
    const mostThere = province === undefined ? undefined : defs.provinceLimits.get(building);
    if (mostThere !== undefined) {
      const known = states ? [...states.values()].find(({ provinces }) => provinces.includes(province!)) : undefined;
      if (!known) return {};
      return { at: `province ${province}`, room: Math.max(0, mostThere - (known.inProvinces[`${province} ${building}`] ?? 0)) };
    }
    const most = defs.buildingLimits.get(building);
    if (most === undefined || scope.kind !== "state") return {};
    const own = save.states.filter(({ owner }) => owner === this.country.tag);
    // "A random state of ours", of which there is only one.
    const id = scope.id ?? (own.length === 1 ? own[0].id : undefined);
    if (id === undefined) return {};
    const level = save.states.find((state) => state.id === id)?.buildings?.[building] ?? states?.get(id)?.buildings[building] ?? 0;
    return { at: String(id), room: Math.max(0, most - level) };
  }

  numberOf(value: Value | undefined, here: Here): number | undefined {
    const { result, guess } = this.words.memory.guessing(() => numberOf(value, this.words, here));
    return guess ? undefined : result;
  }

  get reader(): Words {
    return this.words;
  }

  /** The nation's own variable or a scratch number of the script, when
   * something that counts hangs on it. */
  tracked(name: string, here: Here, temporary: boolean): string | null {
    const named = /^(var:)?root[.:]/i.test(name) || name.toUpperCase().replace(/^VAR:/, "").startsWith(`${this.country.tag}.`);
    const ours = named || (here.scope.kind === "country" && samePlace(here.scope, this.words.tip.rootScope) === true);
    const id = temporary ? scratch(name) : ours ? ownVariable(name, this.country.tag) : null;
    return id !== null && this.variables.has(id) ? id : null;
  }

  /** What a word in the script reads: scratch numbers come first. */
  private holder(word: string, here: Here): string | null {
    const id = scratch(word);
    if (id === null) return null;
    if (!this.words.memory.isNewScratch(id.slice(1))) return this.variables.has(id) ? id : null;
    return this.tracked(word, here, false);
  }

  private known(value: Value | undefined, here: Here): Amount {
    const { result: known, guess } = this.words.memory.guessing(() => this.words.memory.value(value, here.scope, here.prev));
    if (guess) return null;
    if (typeof known === "number") return known;
    const word = typeof known !== "object" ? known : known.kind === "country" ? known.tag : known.kind === "state" ? known.id : null;
    return typeof word === "number" ? word : word ? `=${word}` : null;
  }

  /** The number a variable is changed by. A sum of others becomes steps of
   * its own, which go into `before`. */
  amount(value: Value | undefined, here: Here, before: Gain[]): Amount {
    if (!(value instanceof Block)) return this.holder(asText(value) ?? "", here) ?? this.known(value, here);
    const plain = (block: Block): boolean => [...block.entries()].every(([, inner]) => (inner instanceof Block ? plain(inner) : this.holder(asText(inner) ?? "", here) === null));
    if (plain(value)) return this.known(value, here);
    const name = `~sum ${++this.sums}`;
    before.push({ do: "set", name, value: 0 });
    for (const [key, inner] of value.entries()) {
      const step = key?.toLowerCase() ?? "";
      if (step === "tooltip") continue;
      if (step === "round") before.push({ do: "work", name, how: "round", by: 0 });
      else if (step === "clamp" && inner instanceof Block) before.push(...this.clamp(name, inner, here, before));
      else if (step === "value") before.push({ do: "set", name, value: this.amount(inner, here, before) });
      else if (Object.hasOwn(SUMS, step)) before.push(changed(name, SUMS[step], this.amount(inner, here, before)));
      else {
        before.push({ do: "set", name, value: null });
        break;
      }
    }
    return name;
  }

  clamp(name: string, edges: Block, here: Here, before: Gain[]): Gain[] {
    return (["min", "max"] as const).flatMap((edge) => {
      const value = edges.get(edge);
      return value === undefined ? [] : [{ do: "work" as const, name, how: edge === "min" ? ("least" as const) : ("most" as const), by: this.amount(value, here, before) }];
    });
  }

  isTouched(id: string): boolean {
    return this.touched.has(id);
  }

  /** The party an ideology belongs to: `stalinism` → `communism`. */
  party(ideology: string): string {
    return this.words.look.ideologyOf.get(ideology) ?? ideology;
  }
}

const TAG = /^(?!AND|NOT)[A-Z][A-Z0-9]{2}$/;
/** Conditions about where a nation stands, by itself and next to another. */
const FATE_OF = /^(exists|has_war|has_capitulated|(is|has)_(subject|puppet|in_faction|faction_leader|ally|war)(_of|_with)?|is_free|owns_state|controls_state)$/i;
const FATE_WITH = /^(country_exists|has_subject|(is|has)_(subject|puppet|in_faction|ally|war)(_of|_with))$/i;
/** What decides about that. */
const FATE = /^(puppet|set_autonomy|annex_country|end_puppet|release(_puppet)?|add_to_faction|leave_faction|join_faction|declare_war_on|create_wargoal|start_civil_war|white_peace)$/;

/** Among what is touched: who leads a party, or what they are like. */
const LEADERS = "leaders";
/** And who rules. */
const GOVERNMENT = "government";
const CHANGES_LEADERS = /country_leader(_role|_traits?)?$|^promote_character$|ideology_leader$|^set_politics$|^retire(_character)?$|^swap_ruler_traits$/;
const EVENT = /^(country|news)_event$/;

/** Research slots, among the variables: some give one only up to a number. */
const SLOTS = "research slots";
/** A focus of ten years is none that anybody picks. */
const MOST_DAYS = 3650;
/** Conditions of the mod's own inside others. */
const MAX_ASKED = 6;
/** Events that each bring the next. */
const MAX_EVENTS = 3;
const anywhere = (step: Gain): Gain => (step.do === "add" ? { do: "add", stat: step.stat, amount: step.amount } : step);
const WRAPS = /^(and|hidden_trigger|custom_trigger_tooltip|custom_override_tooltip)$/;
/** The same from the first day to the last. */
const FIXED = /^(always|tag|original_tag|is_ai|has_dlc|has_game_rule|has_start_date|is_debug|is_dynamic_country|tooltip)$/i;
/** What comes in nearly every game sooner or later. */
const WARS = /^(has_war|has_war_with|has_offensive_war|has_defensive_war)$/i;
const ENDS = /^(has_war|has_war_with|has_offensive_war|has_defensive_war|has_global_flag|date)$/i;
const EXPERIENCE = /^once:(army|navy|air)_experience$/;
const afterId = (thing: string): string => `after: ${thing}`;

export type Demand = [kind: string, value: Value, no: boolean];

function line(key: string | null, value: Value): Block {
  const block = new Block();
  block.push(key, value);
  return block;
}

/** `{ NOT = { has_country_flag = tired } has_completed_focus = strong }` */
function restUnless(either: Block): { flag: string; unless: string } | null {
  const unless = either.text("has_completed_focus");
  const flag = either.block("NOT")?.text("has_country_flag") ?? either.block("not")?.text("has_country_flag");
  return either.size === 2 && unless && flag ? { flag, unless } : null;
}

function without(block: Block, keys: ReadonlySet<string>): Block {
  const rest = new Block();
  for (const [key, value] of block.entries()) if (!keys.has(key?.toLowerCase() ?? "")) rest.push(key, value);
  return rest;
}

/** Whether conditions work something out on the way: then they only make sense
 * as a whole. */
const hasSums = (rule: Block): boolean => [...rule.entries()].some(([key, value]) => SCRATCH_STEP.test(key ?? "") || (value instanceof Block && hasSums(value)));

function mentions(rule: Block, what: RegExp, words: Words, isIt: (value: Value) => boolean = () => true, depth = 0): boolean {
  return [...rule.entries()].some(([key, value]) => {
    const inside = value instanceof Block ? value : words.tip.world.defs.scriptedTriggers.get(key ?? "");
    return (what.test(key ?? "") && isIt(value)) || (inside !== undefined && depth < MAX_ASKED && mentions(inside, what, words, isIt, depth + 1));
  });
}

function blockOf(entries: Iterable<readonly [string, Value]>): Block {
  const block = new Block();
  for (const [key, value] of entries) block.push(key, value);
  return block;
}

const COMPARE: Readonly<Record<string, Compare>> = {
  "=": "=", "!=": "!=", "<": "<", ">": ">", "<=": "<=", ">=": ">=",
  equals: "=", not_equals: "!=", less_than: "<", greater_than: ">", less_than_or_equals: "<=", greater_than_or_equals: ">=",
};

const changed = (name: string, how: "plus" | Working, by: Amount): Gain =>
  how === "plus" ? { do: "change", name, by } : how === "minus" && typeof by === "number" ? { do: "change", name, by: -by } : { do: "work", name, how, by };

/** The part of an `if` that says when, not what. */
const STEERING: ReadonlySet<string> = new Set(["limit"]);

const plainText = (text: string): string => withoutIcons(text).replace(/§./g, "").trim();
const plainly = ({ text }: TipLine): string => plainText(text);
const isTitle = (line: TipLine): boolean => /:$/.test(plainly(line));
const deeper = (line: TipLine): TipLine => ({ ...line, depth: line.depth + 1 });
const addKey = (stat: number, amount: number): string => `add ${stat} ${amount.toFixed(6)}`;

const isWarGoal = (line: TipLine): boolean => isTitle(line) && /war ?goal/i.test(plainly(line));
const endsInWarGoal = (step: Gain | undefined): boolean => step?.do === "say" && isWarGoal(step.lines.at(-1)!);

/** "Gains Annex war goal against:" with nobody below it: the script looks for
 * them on the day itself. */
function withTargets(lines: TipLine[]): TipLine[] {
  return lines.map((line, at) => {
    const next = lines[at + 1];
    if (!isWarGoal(line) || (next && next.depth >= line.depth)) return line;
    return { ...line, text: line.text.replace(/:(?=(?:§.|\s)*$)/, /against:$/i.test(plainly(line)) ? " every nation that fits this focus." : ".") };
  });
}

/** The title that the last lines end with, taken away from there. */
function takeTitle(kept: Gain[]): TipLine | undefined {
  const last = kept.at(-1);
  if (last?.do !== "say" || last.group !== "words" || last.maybe || !isTitle(last.lines.at(-1)!)) return undefined;
  const title = last.lines.pop();
  if (last.lines.length === 0) kept.pop();
  return title;
}

/** What comes again and again: nobody can say how often, so what it does to a
 * variable can't be known, and what it gives by itself is left out. */
const repeating = (steps: readonly Raw[]): Raw[] =>
  steps.flatMap((step): Raw[] => {
    if (step.do === "choose") return [{ ...step, options: step.options.map(([ask, inner]): [Ask, Raw[]] => [ask, repeating(inner)]) }];
    if (step.do === "change" || step.do === "work") return [{ do: "set", name: step.name, value: null }];
    return step.do === "add" || step.do === "set" ? [] : [step];
  });

function* everyStep(steps: readonly Raw[]): IterableIterator<Raw> {
  for (const step of steps) {
    yield step;
    if (step.do === "choose") for (const [, inner] of step.options) yield* everyStep(inner);
  }
}

/** The things these give, take or ask for. */
function usedIn(all: Iterable<readonly Gain[]>): Set<string> {
  const used = new Set<string>();
  const asked = (ask: Ask): void => {
    if (ask === null || typeof ask === "boolean") return;
    if ("has" in ask) used.add(ask.has);
    else if ("not" in ask) asked(ask.not);
    else if ("all" in ask) ask.all.forEach(asked);
    else if ("any" in ask) ask.any.forEach(asked);
  };
  const walk = (steps: readonly Gain[]): void => {
    for (const step of steps) {
      if (step.do === "gain" || step.do === "lose") used.add(step.thing);
      else if (step.do === "assume") for (const thing of step.things) used.add(thing);
      else if (step.do === "lead") for (const trait of step.traits) used.add(trait);
      else if (step.do === "choose") for (const [ask, inner] of step.options) {
        asked(ask);
        walk(inner);
      }
    }
  };
  for (const steps of all) walk(steps);
  return used;
}

/** Without the numbers nothing gives. */
function withoutUnused(gains: NationGains): NationGains {
  const places = new Map<number, number>();
  const place = (stat: number): number => {
    if (!places.has(stat)) places.set(stat, places.size);
    return places.get(stat)!;
  };
  const moved = (steps: readonly Gain[]): Gain[] =>
    steps.map((step) =>
      step.do === "add" || step.do === "put" ? { ...step, stat: place(step.stat) } : step.do === "choose" ? { ...step, options: step.options.map(([ask, inner]): [Ask, Gain[]] => [ask, moved(inner)]) } : step);
  const focuses = Object.fromEntries(Object.entries(gains.focuses).map(([id, steps]) => [id, moved(steps)]));
  const things = Object.fromEntries(Object.entries(gains.things).map(([id, thing]) => [id, { ...thing, gives: thing.gives.map(([stat, value]): Thing["gives"][number] => [place(stat), value]) }]));
  return { ...gains, stats: [...places.keys()].map((stat) => gains.stats[stat]), things, focuses };
}

/** What a focus does, in this order: when it is begun and once it is done. */
const ORIGINATOR = "completion_reward_joint_originator";
const REWARDS = ["select_effect", "completion_reward", ORIGINATOR] as const;
const MEMBERS = "completion_reward_joint_member";
const REWARDS_OF_MEMBERS = ["completion_reward", MEMBERS, ORIGINATOR] as const;

/** Lines with the outermost at the very left. */
function flush(lines: readonly TipLine[]): TipLine[] {
  const least = Math.min(...lines.map(({ depth }) => depth));
  return stepIn(lines.map((line) => ({ ...line, depth: line.depth - least })));
}

/** Modifier → the variable its number is in, of those that have one. With
 * `every` also what is fixed, to count the places. */
function variablesOf(block: Block, tag: string, every = false): [string, string][] {
  const found: [string, string][] = [];
  for (const [key, value] of (block.block("modifier") ?? block).entries()) {
    if (key === null || value instanceof Block || /^(icon|enable|remove_trigger|attacker_modifier|name|desc|custom_modifier_tooltip)$/.test(key)) continue;
    const text = asText(value) ?? "";
    const own = asNumber(value) === undefined && !/^(yes|no)$/.test(text) ? ownVariable(text, tag) : null;
    if (own !== null) found.push([key, own]);
    else if (every) found.push([key, ""]);
  }
  return found;
}

/** Everything the script of these focuses can give or take. */
function touchedBy(focuses: Iterable<Block>, words: Words, workings: Workings, eventOf: (id: string) => Block | undefined, eventParts: (id: string) => Block[]): Set<string> {
  const touched = new Set<string>();
  const opened = new Set<Block>();
  /** Nations whose place in the world the script is after: by name, or because
   * they are asked in an event. */
  const fates = (block: Block, at: string | null, events: number, seen: Set<Block>) => {
    if (seen.has(block)) return;
    seen.add(block);
    for (const [key, value] of block.entries()) {
      const kind = key?.toLowerCase() ?? "";
      if (/^(limit|trigger|ai_chance|modifier)$/.test(kind)) continue;
      if (FATE.test(kind)) {
        const target = value instanceof Block ? value.text("target") : asText(value);
        for (const tag of [target, at]) if (tag && TAG.test(tag)) touched.add(`fate ${tag}`);
      } else if (EVENT.test(kind) && at !== null && events < MAX_EVENTS) {
        const event = eventOf(asText(part(value, ["id"])) ?? "");
        if (event) fates(event, at, events + 1, seen);
      } else {
        const inside = value instanceof Block ? value : words.look.scriptedEffects.get(key ?? "");
        if (inside) fates(inside, key !== null && TAG.test(key) && key !== words.tip.root.tag ? key : at, events, seen);
      }
    }
  };
  const walk = (block: Block) => {
    if (opened.has(block)) return;
    opened.add(block);
    for (const [key, value] of block.entries()) {
      const kind = key?.toLowerCase() ?? "";
      workings.note(kind, value);
      if (CHANGES_LEADERS.test(kind)) touched.add(LEADERS);
      if (kind === "set_politics") touched.add(GOVERNMENT);
      const ids = value instanceof Block ? value.items().map((item) => asText(item) ?? "") : [asText(value) ?? ""];
      const { ideas: known, dynamicModifiers } = words.tip.world.defs;
      const ideas = /^(add|remove)_ideas?$|^(de)?activate_advisor$/.test(kind) ? ids
        : kind === "add_timed_idea" && value instanceof Block ? [value.text("idea") ?? ""]
        : kind === "swap_ideas" && value instanceof Block ? ["remove_idea", "add_idea"].map((name) => value.text(name) ?? "") : [];
      for (const id of ideas.map((idea) => known.named(idea))) {
        if (touched.has(id)) continue;
        touched.add(id);
        for (const part of ["on_add", "on_remove"]) walk(known.get(id)?.block.block(part) ?? new Block());
      }
      if (ideas.length > 0) continue;
      if (EVENT.test(kind)) for (const sure of eventParts(asText(part(value, ["id"])) ?? "")) walk(sure);
      if (/^(add|remove)_dynamic_modifier$/.test(kind)) touched.add(`modifier ${dynamicModifiers.named(asText(part(value, ["modifier"])) ?? "")}`);
      else if (/^(set|clr)_country_flag$/.test(kind)) touched.add(`flag ${asText(part(value, ["flag"])) ?? ""}`);
      if (value instanceof Block) walk(value);
      else {
        const script = words.look.scriptedEffects.get(key ?? "");
        if (script) walk(script);
      }
    }
  };
  for (const focus of focuses) {
    touched.add(`focus ${focus.text("id") ?? ""}`);
    for (const reward of [...REWARDS, MEMBERS]) walk(focus.block(reward) ?? new Block());
    for (const reward of REWARDS) fates(focus.block(reward) ?? new Block(), null, 0, new Set());
  }
  return touched;
}

/** Without the lines in which a mod tells of the changes that are counted
 * already, and without titles that nothing is left of. */
function withoutChanges(lines: readonly TipLine[], changes: readonly { label: string; by: number }[]): TipLine[] {
  const told = lines.map((line) => {
    const plain = plainly(line).toLowerCase();
    const about = changes.filter(({ label }) => plain.includes(label));
    const numbers = [...plain.matchAll(/[+-]\s?(\d+(?:\.\d+)?)\s?(%?)/g)];
    return numbers.length > 0 && numbers.every(([, digits, percent]) =>
      about.some(({ by }) => (percent ? [by * 100, by] : [by, by * 100]).some((size) => Math.abs(size - Number(digits)) < 0.51 * 10 ** -(digits.split(".")[1]?.length ?? 0))));
  });
  return lines.filter((line, at) => {
    if (told[at]) return false;
    if (!/:(?:§.)*$/.test(line.text)) return true;
    // A title stays with the first line below it that stays.
    let below = at + 1;
    if (!told[below]) return true;
    while (below < lines.length && told[below]) below++;
    return below < lines.length && lines[below].depth > line.depth;
  });
}

// ---- One entry for each kind of effect that can be counted.

type Noted = (value: Value, here: Here, notes: GainNotes) => Gain[] | undefined;

/** These say more than their number: which technologies a bonus is for. */
const ALSO_SAID: ReadonlySet<string> = new Set(["modify_timed_idea", "send_equipment", "add_tech_bonus", "add_doctrine_cost_reduction", "set_politics", "complete_national_focus", "reduce_focus_completion_cost", "promote_character", "create_country_leader", "add_country_leader_role", "kill_country_leader", "retire_country_leader", "kill_ideology_leader", "retire_ideology_leader",
  "retire_character", "retire", "remove_country_leader_role"]);

const listed = (value: Value): string[] =>
  (value instanceof Block ? value.items() : [value]).map((item) => asText(item) ?? "").filter(Boolean);

/** Undefined as soon as one of them isn't known. */
function allOf<T>(items: readonly T[], one: (item: T) => Gain | null): Gain[] | undefined {
  const steps = items.map(one);
  return steps.length > 0 && steps.every((step) => step !== null) ? steps : undefined;
}

const ideaId = (value: Value | undefined, here: Here, notes: GainNotes): string => {
  const text = asText(value) ?? "";
  const { tip, look, memory } = notes.reader;
  if (tip.world.defs.ideas.has(text) || look.advisors.has(text)) return text;
  const { result: known, guess } = memory.guessing(() => memory.read(text, here.scope, here.prev));
  return typeof known === "string" && !guess ? known : text;
};

const gainIdeas: Noted = (value, here, notes) => allOf(listed(value), (id) => {
  const thing = notes.idea(ideaId(id, here, notes));
  return thing ? { do: "gain", thing } : null;
});
const loseIdeas: Noted = (value, here, notes) => allOf(listed(value), (id) => {
  const thing = notes.idea(ideaId(id, here, notes));
  return thing ? { do: "lose", thing } : null;
});

const swapIdeas: Noted = (value, here, notes) => {
  if (!(value instanceof Block)) return undefined;
  const [out, into] = ["remove_idea", "add_idea"].map((key) => notes.idea(ideaId(value.get(key), here, notes)));
  if (!into) return undefined;
  const days = notes.numberOf(value.get("days") ?? value.get("duration"), here);
  return [...(out ? [{ do: "lose", thing: out } as const] : []), { do: "gain", thing: into, ...(days !== undefined && days > 0 && { days }) }];
};

const timedIdea: Noted = (value, here, notes) => {
  const thing = value instanceof Block ? notes.idea(ideaId(value.get("idea"), here, notes)) : null;
  const span = value instanceof Block ? timeSpan(value, here, notes.reader) : null;
  return thing && span !== null ? [{ do: "gain", thing, ...(span && { days: span.days }) }] : undefined;
};

const dynamicModifier = (gone: boolean): Noted => (value, here, notes) => {
  if (here.scope.kind !== "country") return undefined;
  const about = value instanceof Block ? value.text("scope") : undefined;
  if (about && samePlace(notes.reader.scopeOf(about, here), notes.reader.tip.rootScope) !== true) return undefined;
  const thing = notes.modifier(asText(part(value, ["modifier", "id"])) ?? "");
  if (!thing) return undefined;
  if (gone) return [{ do: "lose", thing }];
  const days = value instanceof Block ? notes.numberOf(value.get("days"), here) : undefined;
  return [{ do: "gain", thing, ...(days !== undefined && days > 0 && { days }) }];
};

/** The variable an effect is about, and the steps that lead up to it: one
 * nobody has set yet is 0. */
function aboutVariable(name: string | undefined, here: Here, notes: GainNotes, temporary: boolean): { name: string; steps: Gain[] } | null {
  const id = name ? notes.tracked(name, here, temporary) : null;
  return id === null ? null : { name: id, steps: temporary && notes.reader.memory.isNewScratch(name!) ? [{ do: "set", name: id, value: 0 }] : [] };
}

const setVariable = (temporary: boolean): Noted => (value, here, notes) => {
  const what = value instanceof Block ? change(value) : null;
  const about = aboutVariable(what?.name, here, notes, temporary);
  if (!what || !about) return undefined;
  const steps: Gain[] = [];
  const amount = notes.amount(what.by, here, steps);
  return [...steps, { do: "set", name: about.name, value: amount }];
};

const changeVariable = (how: "plus" | Working, temporary: boolean): Noted => (value, here, notes) => {
  const what = value instanceof Block ? change(value) : null;
  const about = aboutVariable(what?.name, here, notes, temporary);
  if (!what || !about) return undefined;
  const by = notes.amount(what.by, here, about.steps);
  return [...about.steps, changed(about.name, how, by)];
};

const clampVariable = (temporary: boolean): Noted => (value, here, notes) => {
  const about = value instanceof Block ? aboutVariable(value.text("var") ?? value.text("name"), here, notes, temporary) : null;
  if (!(value instanceof Block) || !about) return undefined;
  const edges = notes.clamp(about.name, value, here, about.steps);
  return [...about.steps, ...edges];
};

/** `x` or `{ var = x }` */
const variableNamed = (value: Value) => asText(value instanceof Block ? (value.get("var") ?? value.get("name") ?? value.items()[0]) : value);

const roundVariable = (temporary: boolean): Noted => (value, here, notes) => {
  const about = aboutVariable(variableNamed(value), here, notes, temporary);
  return about ? [...about.steps, { do: "work", name: about.name, how: "round", by: 0 }] : undefined;
};

const resetVariable = (to: 0 | null, temporary: boolean): Noted => (value, here, notes) => {
  const about = aboutVariable(variableNamed(value), here, notes, temporary);
  return about ? [{ do: "set", name: about.name, value: to }] : undefined;
};

const VARIABLE_STEPS = Object.fromEntries([false, true].flatMap((temporary): [string, Noted][] => {
  const name = temporary ? "temp_variable" : "variable";
  return [
    [`set_${name}`, setVariable(temporary)],
    [`add_to_${name}`, changeVariable("plus", temporary)],
    [`subtract_from_${name}`, changeVariable("minus", temporary)],
    [`multiply_${name}`, changeVariable("times", temporary)],
    [`divide_${name}`, changeVariable("over", temporary)],
    [`modulo_${name}`, changeVariable("rest", temporary)],
    [`clamp_${name}`, clampVariable(temporary)],
    [`round_${name}`, roundVariable(temporary)],
    [`set_${name}_to_random`, resetVariable(null, temporary)],
  ];
}));

/** Whose trait it is: a person's, or that of whoever leads a party. */
const traitOf = (value: Value, notes: GainNotes, who?: string): { who?: string; party?: string } => {
  const ideology = value instanceof Block ? value.text("ideology") : undefined;
  return who ? { who } : ideology ? { party: notes.party(ideology) } : {};
};

const leaderTrait = (gone: boolean, who?: string): Noted => (value, _here, notes) => {
  const thing = notes.trait(asText(part(value, ["trait"])) ?? "");
  return thing ? [{ do: gone ? "lose" : "gain", thing, ...traitOf(value, notes, who) }] : undefined;
};

const swapTraits = (who?: string): Noted => (value, _here, notes) => {
  if (!(value instanceof Block)) return undefined;
  const whose = traitOf(value, notes, who);
  const [out, into] = ["remove", "add"].map((key) => notes.trait(value.text(key) ?? ""));
  return out && into ? [{ do: "lose", thing: out, ...whose }, { do: "gain", thing: into, ...whose }] : undefined;
};

/** `kill_country_leader = yes`, `retire_ideology_leader = fascism`. */
const leaderGoes: Noted = (value, _here, notes) => {
  const ideology = asText(part(value, ["ideology"]));
  return ideology === "no" ? [] : [{ do: "leave", ...(ideology && ideology !== "yes" && { party: notes.party(ideology) }) }];
};
const personGoes: Noted = (value) => {
  const who = asText(part(value, ["character"]));
  return who && who !== "yes" ? [{ do: "leave", who: who.toLowerCase() }] : undefined;
};

/** Somebody else leads a party: what the one before was good at goes. */
const newHead: Noted = (value, _here, notes) => {
  const token = asText(part(value, ["character"]));
  const wanted = value instanceof Block ? value.text("ideology") : undefined;
  const known = token === undefined ? undefined : notes.reader.look.characters.get(token.toLowerCase());
  const roles = value instanceof Block && value.block("traits") ? [value] : (known?.blocks("country_leader") ?? []);
  const role = value instanceof Block && value.block("country_leader")
    ? (["promote_leader", "promote_character"].some((key) => value.text(key) === "yes") ? value.block("country_leader") : undefined)
    : (roles.find((one) => wanted !== undefined && notes.party(one.text("ideology") ?? "") === notes.party(wanted)) ?? roles[0]);
  const ideology = role?.text("ideology") ?? wanted;
  if (!ideology) return undefined;
  const who = token ?? (value instanceof Block ? value.text("name") : undefined);
  return [{ do: "lead", party: notes.party(ideology), traits: notes.traitsIn(role), ...(who && { who: who.toLowerCase() }) }];
};

/** With the person themself in front. */
type OfPerson = (value: Value, token: string, here: Here, notes: GainNotes) => Gain[] | undefined;

/** `promote_character = yes`, `= socialism` or `{ ideology = socialism }`. */
const promoted: OfPerson = (value, token, here, notes) => {
  const about = new Block();
  about.push("character", token);
  if (value instanceof Block) for (const [key, inner] of value.entries()) if (key?.toLowerCase() !== "character") about.push(key, inner);
  const ideology = asText(value);
  if (ideology && ideology !== "yes") about.push("ideology", ideology);
  return newHead(about, here, notes);
};
const goes: OfPerson = (_value, token) => [{ do: "leave", who: token.toLowerCase() }];

const OF_PERSON: Readonly<Record<string, OfPerson>> = {
  add_country_leader_trait: (value, token, here, notes) => leaderTrait(false, token.toLowerCase())(value, here, notes),
  remove_country_leader_trait: (value, token, here, notes) => leaderTrait(true, token.toLowerCase())(value, here, notes),
  swap_country_leader_traits: (value, token, here, notes) => swapTraits(token.toLowerCase())(value, here, notes),
  swap_ruler_traits: (value, token, here, notes) => swapTraits(token.toLowerCase())(value, here, notes),
  promote_character: promoted,
  add_country_leader_role: promoted,
  remove_country_leader_role: goes,
  kill_country_leader: goes,
  retire_country_leader: goes,
  retire_character: goes,
  retire: goes,
};

const amount = (id: string, name: string, group: StatGroup, format: string): Noted => (value, here, notes) =>
  notes.once(id, `once:${id}`, name, group, format, value, notes.numberOf(value, here));

/** What it adds stays and counts like the modifier of that name. */
const likeModifier = (name: string): Noted => (value, here, notes) => {
  const stat = notes.modifierStat(name);
  const by = notes.numberOf(value, here);
  return stat === null || by === undefined ? undefined : [{ do: "add", stat, amount: by }];
};

const popularity: Noted = (value, here, notes) => {
  if (!(value instanceof Block)) return undefined;
  const id = value.text("ideology") ?? "";
  const { tip } = notes.reader;
  const { ideologies } = tip.world.defs;
  const by = notes.numberOf(value.get("popularity"), here);
  const party = (ideology: string) => notes.once("add_popularity", `once:popularity ${ideology}`, `${tip.nameFor(ideology, `${ideology}_noun`, ideology)} popularity`, "politics", "Y=%1", value, by);
  if (ideologies.has(id)) return party(id);
  // `ideology = ROOT`: whoever is in power.
  if (by === undefined || !/^[a-z]+$/i.test(id) || samePlace(notes.reader.scopeOf(id, here), tip.rootScope) !== true) return undefined;
  return [{ do: "choose", options: [...ideologies.keys()].map((ideology) => [{ ruling: ideology }, party(ideology) ?? []]) }];
};

/** `{ democratic = 40 fascism = 60 }` and `{ ideology = democratic popularity =
 * 40 }`: what they have then, whatever they had. */
const setPopularity: Noted = (value, here, notes) => {
  if (!(value instanceof Block)) return undefined;
  const { tip } = notes.reader;
  const { ideologies } = tip.world.defs;
  const one = value.text("ideology");
  const given = one === undefined ? [...ideologies.keys()].map((id): [string, Value] => [id, value.get(id) ?? 0]) : [[one, value.get("popularity") ?? 0] as [string, Value]];
  return allOf(given, ([id, share]) => {
    const amount = notes.numberOf(share, here);
    if (!ideologies.has(id) || amount === undefined) return null;
    const from = (tip.root.parties.find(({ key }) => key === id)?.popularity ?? 0) / 100;
    return { do: "put", stat: notes.stat(`once:popularity ${id}`, partyStat(id, notes, value)), amount: amount / 100, from, ...(one !== undefined && { alone: true as const }) };
  });
};

const partyStat = (id: string, notes: GainNotes, value: Value): Omit<Stat, "id"> => {
  const { tip, icons } = notes.reader;
  const icon = icons.effect("add_popularity", value);
  const name = `${tip.nameFor(id, `${id}_noun`, id)} popularity`;
  return { name: icon ? `${icon} ${name}` : name, group: "politics", format: "Y=%1" };
};

/** What a state gets is no recruit yet. */
const manpower: Noted = (value, here, notes) =>
  here.scope.kind === "state"
    ? notes.once("add_manpower", "once:population", "Population of states", "economy", "+=*1", value, notes.numberOf(value, here))
    : amount("add_manpower", "Manpower", "army", "+=*1")(value, here, notes);

/** How many bonuses, and how often each can be used. */
const bonuses = (kind: string, name: string): Noted => (value, here, notes) => {
  if (!(value instanceof Block)) return undefined;
  return notes.once(kind, `once:${kind}`, name, "research", "+=0", value, value.get("uses") === undefined ? 1 : notes.numberOf(value.get("uses"), here));
};

/** A level in several provinces is one in each. Null in it: one, but nobody
 * says which. Undefined: in all that fit, and nobody says how many those are. */
function provincesIn(value: Block): (number | null)[] | undefined {
  const where = value.get("province");
  const idOf = (one: Value | undefined) => (/^\d+$/.test(asText(one) ?? "") ? Number(asText(one)) : null);
  if (!(where instanceof Block)) return [idOf(where)];
  if (where.text("all_provinces") === "yes") return undefined;
  const named = where.all("id").length > 0 ? where.all("id") : [...where.items()];
  return named.length > 0 ? named.map(idOf) : [null];
}

const building = (sign: 1 | -1, onlyIfInstant = false): Noted => (value, here, notes) => {
  // Otherwise it is only begun: somebody still has to build it.
  if (!(value instanceof Block) || (onlyIfInstant && value.text("instant_build") !== "yes")) return undefined;
  const type = value.text("type") ?? value.text("building");
  const name = type && nameOf(type, here, notes.reader);
  if (!name) return undefined;
  const [level, provinces] = [value.get("level") === undefined ? 1 : notes.numberOf(value.get("level"), here), provincesIn(value)];
  const add = (amount: number | undefined, province?: number) => notes.once("add_building_construction", `once:building ${type}`, name, "buildings", "+=0", value, amount, notes.roomFor(type, here, province));
  if (level === undefined || provinces === undefined) return add(undefined);
  const isLimited = notes.reader.tip.world.defs.provinceLimits.has(type) && provinces.every((province) => province !== null);
  if (!isLimited) return add(level * provinces.length * sign);
  return provinces.flatMap((province) => add(level * sign, province!) ?? []);
};

const slots: Noted = (value, here, notes) =>
  notes.once("add_extra_state_shared_building_slots", "once:building_slots", "Building slots", "buildings", "+=0", value, notes.numberOf(part(value, ["level", "amount"]), here));

const resource: Noted = (value, here, notes) => {
  if (!(value instanceof Block) || value.get("days") !== undefined) return undefined;
  const id = value.text("type") ?? value.text("resource") ?? "";
  const { tip } = notes.reader;
  const state = value.get("state") === undefined ? here.scope : notes.reader.scopeOf(value.text("state") ?? "", here);
  if (state.kind !== "state") return undefined;
  const name = tip.world.defs.resources.get(id) ?? tip.nameFor(id, `PRODUCTION_MATERIALS_${id.toUpperCase()}`, id);
  return notes.once("add_resource", `once:resource ${id}`, name, "economy", "+=0", value, notes.numberOf(value.get("amount"), here));
};

const stockpile = (sign: 1 | -1): Noted => (value, here, notes) => {
  if (!(value instanceof Block)) return undefined;
  const type = value.text("type") ?? value.text("equipment");
  const amount = notes.numberOf(value.get("amount"), here);
  if (!type || amount === undefined) return undefined;
  return notes.once("add_equipment_to_stockpile", `once:equipment ${type}`, equipmentName(type, notes.reader), "stock", "+=0", value, amount * sign);
};

const politics: Noted = (value, _here, notes) => {
  const ideology = value instanceof Block ? value.text("ruling_party") : undefined;
  // `ROOT` is the party that rules already, and what a variable says nobody knows.
  return ideology && notes.reader.tip.world.defs.ideologies.has(ideology) ? [{ do: "rule", ideology }] : undefined;
};

const longer: Noted = (value, here, notes) => {
  const id = value instanceof Block ? notes.reader.tip.world.defs.ideas.named(value.text("idea") ?? "") : "";
  const days = value instanceof Block ? notes.numberOf(value.get("days"), here) : undefined;
  return id && days !== undefined ? [{ do: "extend", thing: id, days }] : undefined;
};

const otherFocus: Noted = (value, _here, notes) =>
  allOf(listed(part(value, ["focus", "id"]) ?? ""), (focus) => (notes.isTouched(`focus ${focus}`) ? { do: "finish", focus } : null));

const shorten: Noted = (value, here, notes) => {
  if (!(value instanceof Block)) return undefined;
  const cost = notes.numberOf(value.get("cost"), here);
  const focuses = value.all("focus").flatMap((focus) => (focus instanceof Block ? listed(focus) : [asText(focus) ?? ""]));
  // A focus costs weeks, but it gets cheaper by days.
  return cost === undefined ? undefined : [{ do: "shorten", focuses, days: cost }];
};

const STEPS: Readonly<Record<string, Noted>> = {
  add_ideas: gainIdeas,
  add_idea: gainIdeas,
  activate_advisor: gainIdeas,
  remove_ideas: loseIdeas,
  remove_idea: loseIdeas,
  deactivate_advisor: loseIdeas,
  swap_ideas: swapIdeas,
  add_timed_idea: timedIdea,
  modify_timed_idea: longer,
  add_dynamic_modifier: dynamicModifier(false),
  remove_dynamic_modifier: dynamicModifier(true),
  add_country_leader_trait: leaderTrait(false),
  remove_country_leader_trait: leaderTrait(true),
  swap_country_leader_traits: swapTraits(),
  swap_ruler_traits: swapTraits(),
  promote_character: newHead,
  create_country_leader: newHead,
  add_country_leader_role: newHead,
  kill_country_leader: leaderGoes,
  retire_country_leader: leaderGoes,
  kill_ideology_leader: leaderGoes,
  retire_ideology_leader: leaderGoes,
  retire_character: personGoes,
  remove_country_leader_role: personGoes,

  ...VARIABLE_STEPS,
  clear_variable: resetVariable(0, false),

  add_political_power: amount("add_political_power", "Political power", "politics", "+=0"),
  add_stability: likeModifier("stability_factor"),
  add_war_support: likeModifier("war_support_factor"),
  add_popularity: popularity,
  set_popularities: setPopularity,
  set_political_party: setPopularity,
  set_politics: politics,
  army_experience: amount("army_experience", "Army experience", "army", "+=0"),
  navy_experience: amount("navy_experience", "Navy experience", "navy", "+=0"),
  air_experience: amount("air_experience", "Air experience", "air", "+=0"),
  add_command_power: amount("add_command_power", "Command power", "army", "+=0"),
  add_manpower: manpower,
  add_fuel: amount("add_fuel", "Fuel", "stock", "+=*1"),
  add_equipment_to_stockpile: stockpile(1),
  send_equipment: stockpile(-1),

  add_research_slot: (value, here, notes) => {
    const by = notes.numberOf(value, here);
    const steps = notes.once("add_research_slot", "once:add_research_slot", "Research slots", "research", "+=0", value, by);
    return by && steps ? [{ do: "change", name: SLOTS, by }, ...steps] : steps;
  },
  add_tech_bonus: bonuses("add_tech_bonus", "Research bonuses"),
  add_doctrine_cost_reduction: bonuses("add_doctrine_cost_reduction", "Cheaper doctrines"),

  add_building_construction: building(1, true),
  add_offsite_building: building(1),
  remove_building: building(-1),
  add_extra_state_shared_building_slots: slots,
  add_resource: resource,

  complete_national_focus: otherFocus,
  reduce_focus_completion_cost: shorten,
};
