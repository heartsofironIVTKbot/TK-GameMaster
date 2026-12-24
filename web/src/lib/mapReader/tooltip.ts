// What a tooltip line is made of: the game's own sentences ("Gain Base
// Stability: $VAL|+=%$."), with names, numbers and colors filled in. Used for
// what a focus does (effectWords.ts) and what it asks for (conditionWords.ts).
import { asNumber, asText, Block, type Value } from "./block.ts";
import { holds, holdsForAbsent, type Answer, type World } from "./conditions.ts";
import { plainName, type ScriptedText } from "./definitions.ts";
import { effectValues, type Effect } from "./effects.ts";
import { modifierText } from "./modifierWords.ts";
import type { SaveCountry, SaveFaction, SaveState } from "./saveData.ts";
import { finishText } from "./scriptedText.ts";
import { textIcon } from "./sprites.ts";

/** One line as players read it. The text keeps the game's color codes
 * (§Y…§!) and its icons (£{pol_power}), which the page turns into colors and
 * pictures. */
export interface TipLine {
  /** How far it is indented; 0 is not at all. */
  depth: number;
  text: string;
  /** The reader has no words for it, or can't know which wording applies. */
  unsure?: true;
  /** Of a condition: whether it is met. Not given: can't be known. */
  met?: boolean;
  /** Written like an item of a list; see `stepIn`. */
  spaced?: true;
}

/** Who or what an instruction is about. A null means "one we can't name",
 * such as any country that fits; `label` is what to call it all the same
 * ("their overlord"). */
export type Scope =
  | { kind: "country"; tag: string | null; label?: string; /** Certainly not this one: a neighbor of X is never X. */ besides?: Scope }
  | { kind: "state"; id: number | null; label?: string }
  | { kind: "character"; name: string | null; token?: string }
  | { kind: "other"; label?: string };

/** What only the walk through the script knows and a sentence may refer to. */
export interface Knowledge {
  /** The value of a variable; undefined when it isn't known. */
  read(name: string, scope: Scope, prev?: Scope): number | string | Scope | undefined;
  /** Whether a variable has been set. Null: can't be known. */
  isSet(name: string, scope: Scope, prev?: Scope): Answer;
  /** The country a tag of common/country_tag_aliases stands for. */
  alias(tag: string): Scope | null;
  /** What a character's id, `event_target:x` or `var:x` stands for. */
  find(word: string, scope: Scope, prev?: Scope): Scope | null;
  /** Some wordings hang on a condition. */
  answer(trigger: Block, scope: Scope): Answer;
  /** `idea_desc|X` and the like, where the game writes what X does. */
  describe(formatter: string, id: string): Filled | undefined;
  /** "Caps Income: +5%", for a kind of modifier the mod has made up itself. */
  ownModifier(key: string, value: number): string | undefined;
  /** An icon for a modifier whose text has none; may be empty. */
  modifierIcon(key: string): string;
  /** The localisation key a file gives as the name of this doctrine and the like. */
  nameKey(id: string): string | undefined;
}

export interface Filled {
  text: string;
  /** False when something had to be left out. */
  sure: boolean;
  /** Of a text of several lines, those with something missing. Not given: any may be one. */
  gaps?: readonly string[];
  /** Written like an item of a list, see AS_ITEM. */
  spaced?: true;
}

export type NameForm = "name" | "adjective" | "definite";

const TAG = /^[A-Z][A-Z0-9]{2}$/;
const PLACE = /\$([A-Za-z0-9_.@\-]+)(?:\|([^$]*))?\$/g;
/** With a space in front, or an icon and a space: how mods write the items of
 * a list below its title. */
const AS_ITEM = /^(?:£\{[^}]*\})?[ \t]/;
const COMMAND = /\[([^[\]]*)\]/g;
/** £icon and @TAG flags: pictures inside a line. A flag is always three
 * letters long, whatever follows: "@POLPoland". */
const PICTURES = /£([A-Za-z0-9_|]+)(?:£(?![A-Za-z0-9_]))?|@[A-Z][A-Z0-9]{2}/g;
/** `@$TAG$`: a flag again, chosen by a filling. */
const FLAG_PLACE = /@\$[A-Za-z0-9_]+\$/g;
const COLOR_LETTER = /[YHGRBWLTCOgbt]/;
/** `some_variable:owner`, but not `var:faction_leader`. */
const STEP = /^(?!var:\w+$)((?:var:)?[\w.@^]+):(owner|controller|overlord|capital|faction_leader)$/i;
const UNKNOWN: Filled = { text: "", sure: false };
/** Stands where something is missing while a line is put together. */
const GAP = "\u0002";
/** The same for a number, which leaves a "?" behind. */
const NO_NUMBER = `${GAP}?`;
/** One where nothing at all is known, not even a likely word. */
const BARE_GAP = new RegExp(`(^|[\\s"'(]|§.)${GAP}(?!\\?)`, "g");
const OWN_NUMBER = new RegExp(`${GAP}((?:§.)*\\[\\?)`, "g");
/** "(Currently 12)": a counter of the running game, not part of what is said. */
const COUNTER = new RegExp(`\\s*\\((?=[^()]*${GAP})[^()]*(?:§.|\\b)current(?:ly)?\\b[^()]*\\)`, "gi");
/** "(1 or more, currently 0)": the first half stays. */
const HALF_COUNTER = new RegExp(`(\\([^()${GAP}]*[^()${GAP}\\s]),\\s*(?:§.)*current(?:ly)?\\b[^()]*${GAP}[^()]*\\)`, "gi");
/** "… in the meeting. Currently 12 completed": the same as a sentence at the end or on a line of its own. */
const LAST_COUNTER = new RegExp(`(?:([.!](?:§!)?)\\s*|\\s*(?:\\n|\\\\n)\\s*)(?:§.)*(?:we |you |they )?current(?:ly)?\\b[^.\\n\\\\]*${GAP}[^.\\n\\\\]*\\.?(?=$|\\n|\\\\n)`, "gi");

export type Fillings = Readonly<Record<string, string | number | undefined>>;

/** A number the way the game's `|+=%1` style codes ask for it: + green when
 * positive (- the other way around), = with its sign, % as a percentage,
 * %% with a percent sign only, * with K and M for thousands and millions, a
 * digit for the decimals, a letter for the color. */
export function formatNumber(value: number, format = ""): string {
  const percent = format.includes("%%") ? "sign" : format.includes("%") ? "times" : null;
  const digits = /\d/.exec(format)?.[0];
  const full = percent === "times" ? value * 100 : value;
  const [size, unit] = !format.includes("*") || Math.abs(full) < 1000 ? [1, ""] : Math.abs(full) < 1e6 ? [1000, "K"] : [1e6, "M"];
  const shown = full / size;
  const decimals = digits === undefined ? 2 : Number(digits);
  let text = rounded(Math.abs(shown), decimals);
  if (text.includes(".")) text = text.replace(/\.?0+$/, "");
  const zero = Number(text) === 0;
  // A plus sign only where the game writes one; a minus always.
  const sign = zero ? "" : value < 0 ? "-" : format.includes("=") ? "+" : "";
  const whole = `${sign}${text.replace(/\B(?=(\d{3})+(?!\d))/g, text.includes(".") ? "" : ",")}${unit}${percent ? "%" : ""}`;
  const letter = COLOR_LETTER.exec(format)?.[0];
  if (/[+-]/.test(format) && !zero) return paint(whole, value > 0 === !format.includes("-") ? "G" : "R");
  return letter ? paint(whole, letter) : whole;
}

/** As the game rounds: what is exactly halfway goes to the even digit, 0.25 to
 * 0.2. Halfway there is only at eighths, quarters and the like. */
function rounded(size: number, decimals: number): string {
  const halfway = (size * 2 ** (decimals + 1)) % 2 === 1;
  const below = Math.floor(size * 10 ** decimals);
  return halfway && below % 2 === 0 ? (below / 10 ** decimals).toFixed(decimals) : size.toFixed(decimals);
}

export const paint = (text: string, color: string) => (text ? `§${color}${text}§!` : text);

/** "Petr Pavel" or "Zhukov" and not GER_leader or rocketry. */
const PLAIN_NAME = /\s|^\p{Lu}[\p{L}'’-]*\p{Ll}$/u;

/** `[GetFascistParty]` and the like, whatever else a mod calls its parties. */
const USUAL_PARTIES: Record<string, string> = { communist: "communism", fascist: "fascism", democratic: "democratic", neutral: "neutrality" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export class Tooltip {
  /** Whoever walks through the script adds who the mod's tag aliases are. */
  world: World;
  /** The country the tree belongs to: the game's ROOT. */
  readonly root: SaveCountry;
  readonly nameOf: (tag: string, form: NameForm) => string | undefined;
  /** Set by whoever walks through the script. */
  knows: Knowledge | null = null;
  /** Who gets the event whose text is being read. */
  receiver: Scope | null = null;
  /** While "(Current: 12)" is read: that is from before the focus. */
  asOfNow = false;
  /** What is shown where something is missing. */
  private gap = "";
  private readonly stateNames: ReadonlyMap<number, string>;

  constructor(
    world: World,
    root: SaveCountry,
    nameOf: (tag: string, form: NameForm) => string | undefined,
    /** State → its localisation key. */
    stateNames: ReadonlyMap<number, string>,
  ) {
    this.world = world;
    this.root = root;
    this.nameOf = (tag, form) => nameOf(tag, form) ?? this.laterName(tag, form);
    this.stateNames = stateNames;
  }

  /** Of a country that isn't on the map yet some mods only write down what it
   * is called under each ideology. */
  private laterName(tag: string, form: NameForm): string | undefined {
    const ending = form === "adjective" ? "_ADJ" : form === "definite" ? "_DEF" : "";
    for (const ideology of this.world.defs.ideologies.keys()) {
      const name = this.world.defs.loc.get(`${tag}_${ideology}${ending}`);
      if (name) return name;
    }
    return undefined;
  }

  /** The game's ROOT. An event is about whoever gets it. */
  get rootScope(): Scope {
    return this.receiver ?? { kind: "country", tag: this.root.tag };
  }

  has(key: string | undefined): key is string {
    return key !== undefined && this.world.defs.loc.has(key);
  }

  countryName(tag: string): string {
    return this.nameOf(tag, "name") ?? tag;
  }

  stateName(id: number): string {
    const key = this.stateNames.get(id) ?? `STATE_${id}`;
    return this.world.defs.loc.get(key) ?? this.world.defs.loc.get(`STATE_${id}`) ?? `State ${id}`;
  }

  /** What players call something: its own line, or its id made readable. */
  nameFor(id: string, ...keys: string[]): string {
    for (const key of [...keys, id]) {
      const line = this.line(key);
      // Some mods write the name itself where its key belongs.
      if (!line && key !== id && PLAIN_NAME.test(key)) return key;
      // Half a name is worse than the id: "Treaty of".
      if (line?.text && line.sure) return line.text;
    }
    return plainName(id.replace(/^[A-Z][A-Z0-9]{2}_/, ""));
  }

  /** The country or state a scope stands for, or null when it can't be named. */
  scopeName(scope: Scope): string | null {
    if (scope.kind === "character") return scope.name;
    if (scope.kind === "country" && scope.tag !== null) return this.countryName(scope.tag);
    if (scope.kind === "state" && scope.id !== null) return this.stateName(scope.id);
    return scope.label ?? null;
  }

  /** `GER`, `64`, `ROOT`, `THIS`, `PREV` → what it means where `here` is spoken of. */
  scopeOf(word: string, here: Scope, prev: Scope = this.rootScope): Scope {
    // `var:64.OWNER` is the same as `64.OWNER`.
    const name = word.trim().replace(/^var:(?=\w+\.(owner|controller|overlord|capital|faction_leader)$)/i, "");
    // `target_state:owner`: the owner of the state that variable holds.
    const step = STEP.exec(name);
    if (step) {
      const first = this.scopeOf(`var:${step[1].replace(/^var:/i, "")}`, here, prev);
      return first.kind === "other" ? first : this.scopeOf(step[2], first, prev);
    }
    // `ROOT.CAPITAL`, `64.OWNER`: one step after the other.
    const dot = name.lastIndexOf(".");
    if (dot > 0 && !/[:@^]|^[\d.]+$/.test(name)) {
      const first = this.scopeOf(name.slice(0, dot), here, prev);
      return first.kind === "other" ? first : this.scopeOf(name.slice(dot + 1), first, prev);
    }
    if (TAG.test(name) && !/^(NOT|AND|ANY|ALL)$/.test(name)) return this.knows?.alias(name) ?? { kind: "country", tag: name };
    if (/^\d+$/.test(name)) return { kind: "state", id: Number(name) };
    switch (name.toUpperCase()) {
      case "ROOT": return this.rootScope;
      case "THIS": return here;
      case "PREV": return prev;
      case "OVERLORD": return { kind: "country", tag: this.countryAt(here)?.overlord ?? null, label: "their overlord" };
      case "OCCUPIED": return { kind: "country", tag: null };
      case "FACTION_LEADER": return { kind: "country", tag: this.factionOf(here)?.members[0] ?? null, label: "the leader of their faction" };
      case "OWNER":
      case "CONTROLLER": {
        const owner = name.toUpperCase() === "OWNER";
        const state = this.stateAt(here);
        const tag = (owner ? null : state?.occupier) ?? state?.owner ?? null;
        return { kind: "country", tag, label: owner ? "the state's owner" : "the country that controls the state" };
      }
      case "CAPITAL":
      case "CAPITAL_SCOPE": return { kind: "state", id: this.countryAt(here)?.capital ?? null, label: "their capital" };
    }
    return this.knows?.find(name, here, prev) ?? { kind: "other" };
  }

  stateAt(scope: Scope): SaveState | undefined {
    return scope.kind === "state" && scope.id !== null ? this.world.save.states.find((state) => state.id === scope.id) : undefined;
  }

  factionOf(scope: Scope): SaveFaction | undefined {
    const tag = this.countryAt(scope)?.tag;
    return tag === undefined ? undefined : this.world.save.factions.find((faction) => faction.members.includes(tag));
  }

  countryAt(scope: Scope): SaveCountry | null {
    return scope.kind === "country" && scope.tag !== null ? (this.world.save.countries.get(scope.tag) ?? null) : null;
  }

  /** One of the game's or the mod's sentences, filled in. Undefined when
   * there is no such line. Line breaks stay as \n. */
  line(key: string | undefined, fillings: Fillings = {}, scope?: Scope, prev?: Scope, nested = 0): Filled | undefined {
    const raw = key === undefined ? undefined : this.world.defs.loc.raw(key);
    return raw === undefined ? undefined : this.fill(raw, fillings, scope, prev, nested);
  }

  /** A line nobody marks as unsure, such as a name: a "…" stands where
   * something is missing. Empty when nothing else is left of it. */
  alone(key: string): string | undefined {
    this.gap = "…";
    const text = this.line(key)?.text;
    this.gap = "";
    return text?.replace(/§./g, "") === "…" ? "" : text;
  }

  /** A line with its own fillings, as scripts write it: a key, or
   * `{ localization_key = X CHARACTER = Y … }` where each filling may be such
   * a block again. `ending` is added to the outer key: _NOT. Undefined when
   * there is no such line. */
  bound(value: Value | undefined, scope?: Scope, prev?: Scope, ending = "", nested = 0): Filled | undefined {
    if (!(value instanceof Block)) {
      const key = asText(value) ?? "";
      const line = this.line(key + ending, {}, scope, prev, nested);
      if (line || ending) return line;
      // A whole sentence instead of a key.
      if (/[[\s]/.test(key)) return this.fill(key, {}, scope, prev, nested);
      return this.formatted(key);
    }
    const fillings: Record<string, string | number> = {};
    const codes = new Map<string, string>();
    let sure = true;
    for (const [name, part] of value.entries()) {
      if (name === null || /^locali[sz]ation_key$/i.test(name)) continue;
      const text = asText(part) ?? "";
      const inner = asNumber(part) === undefined ? this.bound(part, scope, prev, "", nested + 1) : undefined;
      // The name of a picture is no text.
      fillings[name] = asNumber(part) ?? inner?.text ?? (/^GFX_/.test(text) ? text : this.nameFor(text));
      // "[?target_state]", there or in the line it names: the variable itself, or what comes out of "[X.GetTag]".
      const [, variable, command] = /^\[(?:\?((?:(?!\.Get)[^[\]|])+)|([^[\]]*))\]$/i.exec(this.world.defs.loc.raw(text) ?? text) ?? [];
      codes.set(name, variable ?? (command === undefined ? text : (inner?.text ?? "")));
      sure &&= inner?.sure ?? true;
    }
    const key = (value.text("localization_key") ?? value.text("localisation_key") ?? "") + ending;
    const raw = this.world.defs.loc.raw(key);
    const line = raw === undefined ? this.formatted(key) : this.fill(this.withCodes(raw, codes), fillings, scope, prev, nested);
    return line && { text: line.text, sure: line.sure && sure, ...(sure && line.gaps && { gaps: line.gaps }), ...(line.spaced && { spaced: true as const }) };
  }

  /** `idea_desc|x` instead of a line's name. */
  private formatted(key: string): Filled | undefined {
    const [formatter, id] = key.split("|", 2);
    if (id && /_name$/.test(formatter)) return { text: this.nameFor(id), sure: true };
    return id ? (this.knows?.describe(formatter, id) ?? UNKNOWN) : undefined;
  }

  /** `[$COUNTRY$.GetName]` wants the country's tag, not its name. And of
   * `$LINE_1$$LINE_2$$LINE_3$` those the script doesn't use stay empty. */
  private withCodes(raw: string, codes: ReadonlyMap<string, string>, depth = 0): string {
    return raw
      .replace(COMMAND, (command) => command.replace(PLACE, (place, name: string) => codes.get(name) ?? place))
      .replace(PLACE, (place, name: string) => {
        if (codes.has(name)) return place;
        const inner = this.world.defs.loc.raw(name);
        if (inner !== undefined) return depth < 6 && /\[[^\]]*\$/.test(inner) ? this.withCodes(inner, codes, depth + 1) : place;
        return /_\d+$/.test(name) ? "" : place;
      });
  }

  /** The same for a line that is already at hand. */
  fill(raw: string, fillings: Fillings = {}, scope: Scope = this.rootScope, prev?: Scope, nested = 0): Filled {
    const fillPlaces = (text: string, depth: number): string =>
      text.replace(PLACE, (_whole, name: string, format: string | undefined) => {
        const value = fillings[name];
        if (typeof value === "number") return format === undefined ? formatNumber(value).replaceAll(",", "") : formatNumber(value, format);
        if (typeof value === "string") return this.style(value, format);
        // Not for a place we know but can't fill: the game has lines called NAME and DAYS too.
        const inner = depth < 6 && !(name in fillings) ? this.world.defs.loc.raw(name) : undefined;
        // A borrowed line has places of its own that nobody fills here:
        // "Construction speed: $SPEED$" as the name of a modifier.
        if (inner === undefined && depth > 0 && !(name in fillings)) return "";
        return inner === undefined ? GAP : this.style(fillPlaces(inner, depth + 1), format);
      });
    const told = fillPlaces(raw.replace(FLAG_PLACE, ""), 0)
      // "More factories than $NUMBER$[?needed]": the mod writes its own number.
      .replace(OWN_NUMBER, "$1")
      .replace(COMMAND, (_whole, command: string, at: number, text: string) => {
        this.asOfNow = /\bcurrent(?:ly)?\b[^()\n\\]*$/i.test(text.slice(0, at));
        const answer = this.command(command, scope, prev, nested);
        this.asOfNow = false;
        if (answer.sure) return answer.text;
        // Which line of a longer answer has the gap isn't known here: any may be it.
        return answer.text === "" && /^\s*\?[^.]*$/.test(command) ? NO_NUMBER : answer.text.replace(/\\n|\n|$/g, `${GAP}$&`);
      });
    const filled = told.includes(GAP) ? told.replace(HALF_COUNTER, "$1)").replace(COUNTER, "").replace(LAST_COUNTER, "$1") : told;
    const text = this.tidy(filled);
    const sure = !filled.includes(GAP);
    const lines = sure || !text.includes("\n") ? [] : filled.split(/\\n|\n/).filter((line) => line.includes(GAP));
    const gaps = lines.length > 0 ? { gaps: lines.map((line) => this.tidy(line).trim()) } : {};
    // Inside another line its line breaks count: "\n- Poland\n- Finland".
    return nested > 0
      ? { text: text.replace(/^[ \t]+|[ \t]+(?=(?:§!)?$)/g, ""), sure }
      : { text: text.trim().replace(/^((?:§.|£\{[^}]*\} ?)*)that (country|state)/, "$1That $2"), sure, ...gaps, ...(AS_ITEM.test(text) && { spaced: true as const }) };
  }

  /** Without the marks of gaps, flags and double spaces. The icons stay, see
   * TEXT_ICON. */
  private tidy(text: string): string {
    return text
      .replace(BARE_GAP, `$1${this.gap}`)
      .replaceAll(GAP, "")
      .replace(PICTURES, (_whole, icon: string | undefined) => (icon ? textIcon(icon, this.world.defs) : ""))
      // "Max. Command Power increase (£command_power ): …"
      .replace(/\(\s+(?=£\{)|(?<=£\{[^}]*\})\s+(?=\))/g, (gap) => gap.trim())
      .replace(/\$\$/g, "$")
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      // "§H    Hills§!: Attack": a list item like the "    Hills" above it.
      .replace(/^((?:§[^!])+)([ \t]{2,})/gm, "$2$1")
      .replace(/[ \t]{2,}/g, " ")
      // The gap a picture leaves behind: "by §Y Poland§!".
      .replace(/(^|\s)((?:§[^!])+) /gm, "$1$2")
      .replace(/ +\n/g, "\n")
      .replace(/:( *):/g, ":$1")
      .replace(/\b(the (?:§.)*)their faction\b/gi, "$1faction");
  }

  private style(text: string, format = ""): string {
    const capital = format.includes("U") ? text.charAt(0).toUpperCase() + text.slice(1) : text;
    const letter = COLOR_LETTER.exec(format)?.[0];
    return letter ? paint(capital, letter) : capital;
  }

  /** `[ROOT.GetAdjective]`, `[64.GetName]`, `[?some_variable|+%]`, `[GetSomething]`. */
  private command(command: string, scope: Scope, prev: Scope | undefined, nested: number): Filled {
    const [path, format] = command.trim().split("|");
    if (path.startsWith("?")) return this.variable(path.slice(1), format, scope, prev, nested);
    const parts = path.split(".");
    const last = parts.pop()!;
    // `[GER.fascism.GetPartyName]`
    const party = /^GetPartyName/i.test(last) ? parts.pop() : undefined;
    let here = scope;
    for (const part of parts) if (!/^event_target$/i.test(part)) here = this.scopeOf(part, here, prev);
    return party === undefined ? this.property(last, here, prev, nested) : this.partyName(here, party);
  }

  /** `[?some_variable|+%]`, and `[?some_variable.GetName]` for one that holds a country. */
  private variable(path: string, format: string | undefined, scope: Scope, prev: Scope | undefined, nested: number): Filled {
    const [, before, asked] = /^(.+)[.:](Get\w+)$/i.exec(path) ?? [];
    const name = before ?? path;
    const own = this.root.variables;
    const bare = name.replace(/^(ROOT|THIS)[.:]/i, "");
    // `[?global.ideology_groups^3]`: the game's own list, in the order of the files.
    const ideology = /^global\.ideology_groups\^(\d+)$/i.exec(name)?.[1];
    const step = STEP.test(name) ? this.scopeOf(name, scope, prev) : undefined;
    if (step && step.kind !== "other") return this.property(asked ?? "GetName", step, prev, nested);
    const value = ideology ? [...this.world.defs.ideologies.keys()][Number(ideology)]
      : this.knows ? this.knows.read(name, scope, prev) : (own[bare] ?? own[bare.toLowerCase()]);
    if (value === undefined || (this.isDoubtful(value) && (this.asOfNow || this.knows?.isSet(name, scope, prev) === false))) return UNKNOWN;
    if (typeof value === "object") return this.property(asked ?? "GetName", value, prev, nested);
    if (typeof value === "string" && /^GetTokenKey$/i.test(asked ?? "")) return { text: value, sure: true };
    if (typeof value === "string") return { text: this.nameFor(value), sure: !asked || /^Get(Token|Name)/i.test(asked) };
    if (!asked) return { text: formatNumber(value, format), sure: true };
    // A state's number, or a wording that depends on the variable.
    const options = this.world.defs.scriptedText.get(asked);
    return options ? this.scripted(options, scope, prev, nested) : this.property(asked, { kind: "state", id: value }, prev, nested);
  }

  /** Mods work out many variables in scripts that run when a game begins.
   * One that is 0 going by the mod's files alone may be anything by then. */
  isDoubtful(value: unknown): boolean {
    return value === 0 && this.world.save.format === "files";
  }

  /** What a command like GetName says about a country, a state or a character. */
  private property(command: string, here: Scope, prev: Scope | undefined, nested: number): Filled {
    const { save, defs } = this.world;
    const known = (text: string | undefined): Filled => (text ? { text, sure: true } : UNKNOWN);
    const kind = command.toLowerCase();
    // Flags are pictures.
    if (kind === "getflag") return { text: "", sure: true };
    if (kind === "gettag") return known(here.kind === "country" ? (here.tag ?? undefined) : undefined);
    if (kind === "getid") return known(here.kind === "state" ? here.id?.toString() : undefined);
    if (/^get(nonideology)?(name|adjective)/.test(kind)) {
      const form: NameForm = kind.includes("adj") ? "adjective" : kind.includes("def") ? "definite" : "name";
      const tag = here.kind === "country" ? here.tag : null;
      // Any country or state that fits: there is no name to give.
      const any = here.kind === "country" || here.kind === "state" ? `that ${here.kind}` : undefined;
      const name = tag === null ? (this.scopeName(here) ?? any) : (this.nameOf(tag, form) ?? this.nameOf(tag, "name"));
      if (form === "adjective" && tag === null) return here.kind === "country" ? known(`${here.label ?? "that country"}'s`) : UNKNOWN;
      return known(name && kind.endsWith("cap") ? name.charAt(0).toUpperCase() + name.slice(1) : name);
    }
    const victoryPoint = /^getvictorypointname_(\d+)$/.exec(kind);
    if (victoryPoint) return known(defs.loc.get(`VICTORY_POINTS_${victoryPoint[1]}`));
    const options = defs.scriptedText.get(command);
    if (options) return this.scripted(options, here, prev, nested);
    if (kind === "getcapitalvictorypointname") return known(this.cityOf(here));
    const [, side, what] = /^get(communist|fascist|democratic|neutral)(party|leader)$/.exec(kind) ?? [];
    if (what === "party") return this.partyName(here, USUAL_PARTIES[side]);
    if (what === "leader") return known(this.leaderOf(here, USUAL_PARTIES[side]));
    // What the game's calendar shows on the day the page is about.
    const [year, month] = (save.date ?? "").split(".");
    if (kind === "getyear") return known(year);
    if (kind === "getmonth") return known(MONTHS[Number(month) - 1]);
    const country = this.countryAt(here);
    if (!country) return kind === "getfactionname" && here.kind === "country" ? known("their faction") : UNKNOWN;
    switch (kind) {
      case "getfactionname": {
        const given = this.factionOf(here)?.name;
        const name = given && (this.knows?.nameKey(given) ?? given);
        // By then there will be one, but nobody knows which.
        return known(name ? (defs.loc.get(name) ?? name) : "their faction");
      }
      case "getrulingideology": return known(defs.ideologies.get(country.rulingParty ?? "")?.name);
      case "getrulingideologynoun": return known(defs.loc.get(`${country.rulingParty}_noun`));
      case "getrulingparty": return country.rulingParty ? this.partyName(here, country.rulingParty) : UNKNOWN;
    }
    return finishText(`[${command}]`, country, save, defs, (tag, form) => this.nameOf(tag, form));
  }

  /** The biggest city of a state, or of a country's capital. */
  private cityOf(here: Scope): string | undefined {
    const id = here.kind === "state" ? here.id : this.countryAt(here)?.capital;
    const city = this.world.states?.get(id ?? -1)?.mainProvince;
    return this.world.defs.loc.get(`VICTORY_POINTS_${city}`) || (typeof id === "number" ? this.stateName(id) : (this.scopeName(here) ?? undefined));
  }

  private leaderOf(here: Scope, party: string): string | undefined {
    const name = this.countryAt(here)?.parties.find(({ key }) => key === party)?.leader?.name;
    return name && this.nameFor(name, name);
  }

  /** A text that picks its wording with conditions. */
  private scripted(options: readonly ScriptedText[], here: Scope, prev: Scope | undefined, nested: number): Filled {
    if (nested > 4) return UNKNOWN;
    for (const { key, trigger } of options) {
      const country = this.countryAt(here);
      const answer = !trigger ? true : this.knows ? (this.knows.answer(trigger, here) ?? this.holdsForAbsent(trigger, here)) : country && holds(trigger, country, this.world);
      // Whether a later wording is the right one hangs on this one.
      if (answer === null) return UNKNOWN;
      if (!answer) continue;
      const read = (text: string) => this.fill(text, {}, here, prev, nested + 1);
      const raw = this.world.defs.loc.raw(key);
      if (raw !== undefined || !key.includes("[")) return raw === undefined ? (this.formatted(key) ?? read(key)) : read(raw);
      // "colour_[?party.GetTokenKey]": the key itself is put together.
      const made = read(key);
      if (!made.sure && !key.includes(" ")) return UNKNOWN;
      const named = made.sure ? this.world.defs.loc.raw(made.text) : undefined;
      return named === undefined ? made : read(named);
    }
    return { text: "", sure: true };
  }

  /** Conditions of a country that comes later, or of any that fits: they may
   * be about somebody else. `any_ally = { if = { limit = { ROOT = { … } } … } }` */
  holdsForAbsent(trigger: Block, scope: Scope): Answer {
    if (scope.kind !== "country" || this.countryAt(scope)) return null;
    return holdsForAbsent(trigger, scope.tag, this.world, { root: this.root.tag, prev: null });
  }

  /** What a country calls its party of this ideology. */
  partyName(scope: Scope, ideology: string): Filled {
    const country = this.countryAt(scope);
    const { loc, ideologies } = this.world.defs;
    const own = country?.parties.find((party) => party.key === ideology)?.name;
    const text = (own && (loc.get(own) ?? own)) || (country && loc.get(`${country.tag}_${ideology}_party`)) || ideologies.get(ideology)?.name;
    return text ? { text, sure: true } : UNKNOWN;
  }

  /** `stability_factor = 0.05` and the like, as "Stability: +5%" lines. */
  modifierLines(values: readonly [string, number][], depth: number): TipLine[] {
    return values.flatMap(([key, value]) => {
      const own = this.knows?.ownModifier(key, value);
      const { text, sure } = own === undefined ? modifierText(key, value, this) : { text: own, sure: true };
      if (text === "") return [];
      const icon = text.includes("£{") ? "" : (this.knows?.modifierIcon(key) ?? "");
      return [{ depth, text: icon ? `${icon} ${text}` : text, ...(!sure && { unsure: true as const }) }];
    });
  }

  /** The same for a block of modifiers in a mod file. */
  modifiersIn(block: Block, depth: number): TipLine[] {
    return this.modifierLines(effectValues(block, this.root.variables), depth);
  }
}

/** "+5%" in green, "-10%" in red. */
export function effectValue({ value, percent, kind, decimals, yellow }: Effect): string {
  // Of modifiers the game shows some without a sign and in yellow, as long as they are more than 0.
  const plain = kind === "neutral" || (yellow && value > 0);
  const format = `${plain ? "" : "="}${percent === "direct" ? "%%" : percent ? "%" : ""}${decimals ?? ""}`;
  const text = formatNumber(value, format);
  if (plain) return paint(text, "Y");
  return paint(text, value > 0 === (kind === "good") ? "G" : "R");
}

/** "can replace §Y§! within": the name that belongs there is only known in a running game. */
const HOLE = /(?:^|[\s(])§[YH]§!(?=[\s,.:;)]|§!|$)/;

/** Text with line breaks → one tooltip line each. `own`: written by the mod,
 * where a space in front means something (see `stepIn`). In the game's own
 * sentences it is what a picture leaves behind. */
export function toLines({ text, sure, gaps = [], spaced }: Filled, depth: number, own = false): TipLine[] {
  const written = text.split("\n").filter((line) => line.replace(/§./g, "").trim() !== "");
  const lines = written.map((line) => line.trim());
  // Where nothing is left of a line with a gap, the others can't stand for sure.
  const known = gaps.length > 0 && gaps.every((gap) => lines.includes(gap));
  const isOpen = (line: string) => HOLE.test(line) || (!sure && (!known || gaps.includes(line)));
  return lines.map((line, index) => ({ depth, text: line, ...(isOpen(line) && { unsure: true as const }), ...(own && ((index === 0 && spaced) || AS_ITEM.test(written[index])) && { spaced: true as const }) }));
}

/** Mods write what belongs to "Modify Army by:" as lines of their own with a
 * space in front. Those go one step in. */
export function stepIn(lines: readonly TipLine[]): TipLine[] {
  let title: number | null = null;
  return lines.map(({ spaced, ...line }) => {
    if (spaced && title === line.depth) return { ...line, depth: line.depth + 1 };
    title = /:(?:§.)*$/.test(line.text) ? line.depth : null;
    return line;
  });
}

/** `{ GER SOV }` and a plain `GER` both occur. */
export const listOf = (value: unknown): string[] =>
  (value instanceof Block ? value.items() : [value as string]).map((item) => asText(item) ?? "").filter(Boolean);
