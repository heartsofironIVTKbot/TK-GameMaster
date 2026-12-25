// What a focus can bring down on the nation itself: a civil war, a war, lost
// land, a foreign master. Often the focus only sends an event and the trouble
// is in one of its choices, so this follows events and decisions a few steps.
// It reads the script and no save: that something can happen, not that it will.
import { asText, Block, type Value } from "./block.ts";
import { coresOf } from "./conditions.ts";
import type { GameFiles } from "./gameFiles.ts";
import { loadGovernmentFlags, loadRecalculated } from "./scores.ts";
import { Names } from "./names.ts";
import { withoutIcons } from "./sprites.ts";
import type { TipLine } from "./tooltip.ts";
import type { Words } from "./words.ts";

/** `warning`: only the mod's own words tell of it. */
export type DangerKind = "warning" | "civilWar" | "puppet" | "annexed" | "land" | "attacked" | "war";

export interface Danger {
  what: DangerKind;
  /** Another country, the states that are lost, or the mod's own sentence. */
  who?: string;
  /** The event or decision it comes through. */
  through?: string;
  /** Nothing else has to happen for it. */
  sure?: true;
}

/** What a focus can set going, script and all. Only needed here. */
export interface Sequels {
  events: ReadonlyMap<string, Block>;
  /** Category → its decisions. */
  decisions: ReadonlyMap<string, readonly string[]>;
  /** Variables the mod itself sets anew every day, week or month. */
  recalculated: ReadonlySet<string>;
  /** Flag that goes with the kind of government → the ideologies it means. */
  governments: ReadonlyMap<string, readonly string[]>;
}

export async function loadSequels(files: GameFiles, effects: ReadonlyMap<string, Block>): Promise<Sequels> {
  const events = new Names<Block>();
  for (const file of await files.parseFolder("events")) {
    for (const event of file.values) if (event instanceof Block && event.text("id")) events.set(event.text("id")!, event);
  }
  const decisions = new Map<string, string[]>();
  for (const file of await files.parseFolder("common/decisions")) {
    for (const [category, block] of file.entries()) {
      if (category === null || !(block instanceof Block)) continue;
      const inside = [...block.entries()].flatMap(([id, decision]) => (id !== null && decision instanceof Block ? [id] : []));
      decisions.set(category, [...(decisions.get(category) ?? []), ...inside]);
    }
  }
  return { events, decisions, recalculated: await loadRecalculated(files, effects), governments: await loadGovernmentFlags(files, effects) };
}

const WARNING = [
  /\b(start|begin|caus|trigger|lead|spark|avoid|toward|provok|risk)\w*\b[^.]{0,60}\bcivil war\b/i,
  /\bcivil war\b[^.]{0,30}\bwill (start|begin|break out|happen)/i,
  /\b(could|may|will|might)\b[^.]{0,40}\b(coup|revolt|rebel|mutiny)\b/i,
];
const NO_WARNING = /^(when|once|if|upon|gain|gets event|unlocks?|remove)\b|\b(upon|when|once|in the event of)\b[^.]*\bcivil war|\bcivil war (begins|starts|happens|occurs)|\bjoin (us|our|your)\b|\bwill end\b|\bthe opposing side\b|\b(will|shall|can|could|may|might) ?(not|never)\b|\bwon't\b|\bno longer\b/i;

/** Events this far from the focus still count as its doing. */
const MAX_STEPS = 3;

/** Whose turn it is in the script. `tag` null: some other country. */
type Place =
  | { kind: "us" }
  | { kind: "them"; tag: string | null }
  | { kind: "state"; id: number | null }
  | { kind: "unknown" };

interface At {
  here: Place;
  prev: Place;
  root: Place;
  from: Place;
  steps: number;
  through: string | undefined;
  /** Chance, a choice or a condition decides. */
  open: boolean;
  /** Inside a `random_list` numbers are weights and no states. */
  weights: boolean;
}

const US: Place = { kind: "us" };
const THEM: Place = { kind: "them", tag: null };
const UNKNOWN: Place = { kind: "unknown" };
/** Where a focus begins. */
const START: At = { here: US, prev: US, root: US, from: UNKNOWN, steps: 0, through: undefined, open: false, weights: false };

/** Parts of a script in which nothing happens. */
const NO_EFFECTS: ReadonlySet<string> = new Set([
  "limit", "trigger", "available", "visible", "allowed", "activation", "cancel_trigger", "remove_trigger", "ai_chance", "ai_will_do", "modifier",
  "mean_time_to_happen", "title", "desc", "picture", "custom_cost_trigger", "target_trigger", "target_root_trigger",
]);
/** `effect_tooltip` in a focus shows what happens if somebody else says yes. */
const MAYBE = /^(if|else|else_if|random|random_list|option|while_loop_effect|effect_tooltip)$/;
const OTHER_COUNTRIES = /^(every|random|all)_(other_|neighbor_|enemy_|allied_|subject_|occupied_|possible_|guaranteed_)?country|^(every|random|all)_faction_member$|^(overlord|faction_leader)$/;
const STATES = /_state$|^capital_scope$/;

export class DangerFinder {
  private readonly words: Words;
  private readonly sequels: Sequels;
  private readonly own: string;
  private readonly owned: ReadonlySet<number>;
  /** Whose subject it is already: no news, whatever becomes of it. */
  private readonly overlord: string | null;
  /** Tags with land on day one. */
  private readonly settled: ReadonlySet<string>;
  private found = new Map<string, Danger & { states: Set<number>; tag?: string }>();
  private seen = new Set<string>();
  /** Where a second country is made from the nation: through which event. */
  private split = new Set<string | undefined>();
  /** Events and decisions still to read, the nearest to the focus first: one
   * reached by a long way round would leave no steps for what follows it. */
  private next: (() => void)[] = [];

  constructor(words: Words, sequels: Sequels) {
    this.words = words;
    this.sequels = sequels;
    this.own = words.tip.root.tag;
    const { states } = words.tip.world.save;
    this.overlord = words.tip.root.overlord;
    this.owned = new Set(states.filter(({ owner }) => owner === this.own).map(({ id }) => id));
    this.settled = new Set(states.flatMap(({ owner }) => owner ?? []));
  }

  /** Whether it is there for other nations only, or for the computer. */
  isForOthers(block: Block): boolean {
    return this.isRuledOut(block, START);
  }

  /** Whether these conditions can only be met by another nation. */
  isAskedOfOthers(rule: Block): boolean {
    return this.answer(rule) === false && !this.isNever(rule);
  }

  private isNever(rule: Block): boolean {
    return [...rule.entries()].some(([key, value]) => (key?.toLowerCase() === "always" ? asText(value) === "no" : value instanceof Block && /^(and|hidden_trigger)$/i.test(key ?? "") && this.isNever(value)));
  }

  /** The parts of an event that surely happen: what it does by itself, and
   * its choice when there is only one. */
  sureParts(event: Block): Block[] {
    const [option, ...others] = event.blocks("option").filter((one) => !this.isForOthers(one));
    const trigger = option?.block("trigger");
    const isSure = others.length === 0 && (!trigger || this.answer(trigger) === true);
    return [event.block("immediate"), isSure ? option : undefined].filter((part) => part !== undefined);
  }

  /** `lines`: what the focus window says of it. `parts`: which of its rewards
   * are for this nation. */
  of(focus: Block, lines: readonly TipLine[], parts: readonly string[]): Danger[] {
    this.found = new Map();
    this.seen = new Set();
    this.split = new Set();
    this.next = [];
    for (const part of parts) this.walk(focus.block(part) ?? new Block(), START);
    for (const read of this.next) read();
    this.nameRebels();
    const list = [...this.found.values()].map(({ what, who, through, sure, states }): Danger => {
      const lands = states.size > 0 ? [...states].map((id) => this.words.tip.stateName(id)).filter(Boolean).join(", ") : who;
      return { what, ...(lands && { who: lands }), ...(through && { through }), ...(sure && { sure }) };
    });
    // What is certain needs no "perhaps" next to it.
    const certain = new Set(list.filter(({ sure }) => sure).map(({ what, who }) => `${what} ${who}`));
    // The other side of a civil war attacks too; that is the same trouble.
    const torn = new Set(list.filter(({ what }) => what === "civilWar").map(({ through }) => through));
    const dangers = list.filter(({ sure, what, who, through }) => (sure || !certain.has(`${what} ${who}`)) && !(/^(war|attacked)$/.test(what) && torn.has(through)));
    if (dangers.some(({ what }) => what === "civilWar")) return dangers;
    // Further in it is about another country.
    const said = new Set(lines.filter(({ depth }) => depth === 0).map(({ text }) => this.plain(text)).filter((text) => this.isWarning(text)));
    return [...dangers, ...[...said].map((who): Danger => ({ what: "warning", who }))];
  }

  /** "Starts the process towards the Civil War", but not the one in Spain, and
   * not what is gained once there is one. */
  private isWarning(text: string): boolean {
    if (!WARNING.some((pattern) => pattern.test(text)) || NO_WARNING.test(text)) return false;
    const names = this.words.tip.nameOf(this.own, "name") ?? "";
    // "… towards a Civil War in the Union of Soviet Socialist Republics."
    const place = /\b(?:civil war|uprisings?|revolts?) in (?:the )?(\p{Lu}.*)/iu.exec(text)?.[1];
    if (place && /^\p{Lu}/u.test(place) && !(names && place.includes(names))) return false;
    const whose = /\b(\p{Lu}[\p{L}-]+) Civil War/u.exec(text)?.[1];
    const own = `${this.words.tip.nameOf(this.own, "adjective")} ${names}`;
    return whose === undefined || /^(The|A)$/.test(whose) || own.includes(whose);
  }

  /** A country made from the nation, one of the same name, or one that only
   * comes to be on its own land, and then a war with it: that is a civil war
   * too. */
  private nameRebels(): void {
    const all = [...this.found];
    const { tip } = this.words;
    const isUs = (tag: string) => (["name", "adjective"] as const).some((form) => (tip.nameOf(tag, form) ?? tag) === tip.nameOf(this.own, form));
    const torn = new Set(all.filter(([, { what }]) => what === "land").map(([, { through }]) => through));
    for (const [key, { what, through, sure, tag, states }] of all) {
      if (!/^(war|attacked|annexed)$/.test(what)) continue;
      // Without a name it is the one that was just made; with one it has to be new on the map.
      const rebels = tag === undefined ? this.split.has(through) : tag === this.own || (what !== "annexed" && !this.settled.has(tag) && (isUs(tag) || torn.has(through)));
      if (!rebels) continue;
      this.found.delete(key);
      this.found.set(keyFor("civilWar", undefined, through, sure === true), { what: "civilWar", ...(through && { through }), ...(sure && { sure }), states });
    }
  }

  private note(what: DangerKind, at: At, more: { who?: string; tag?: string; state?: number } = {}): void {
    const sure = isSure(at);
    const key = keyOf(what, more.who, at);
    const known = this.found.get(key) ?? { what, ...(more.tag && { tag: more.tag }), ...(more.who && { who: more.who }), ...(at.through && { through: at.through }), ...(sure && { sure }), states: new Set<number>() };
    if (more.state !== undefined) known.states.add(more.state);
    this.found.set(key, known);
  }

  private walk(block: Block, at: At): void {
    for (const [key, value] of block.entries()) {
      if (key === null) continue;
      const kind = key.toLowerCase();
      if (NO_EFFECTS.has(kind)) continue;
      this.effect(kind, value, at);
      if (!(value instanceof Block)) {
        const script = this.words.look.scriptedEffects.get(key);
        if (script && asText(value) !== "no") this.once(`effect ${key} ${where(at)}`, () => this.walk(script, at));
        continue;
      }
      if (LEADS_ON.has(kind)) continue;
      // Further on what it shows is in the script itself, and more exactly.
      if (kind === "effect_tooltip" && at.steps > 0) continue;
      const here = kind === "create_dynamic_country" ? this.newCountry(value, at) : this.placeOf(key, at);
      if (this.isRuledOut(value, { ...at, here: here ?? at.here })) continue;
      this.walk(value, {
        ...at,
        ...(here && { here, prev: at.here }),
        // Whoever it is meant for has to be there.
        open: at.open || MAYBE.test(kind) || (here !== null && here.kind !== "us" && value.block("limit") !== undefined),
        weights: kind === "random_list",
      });
    }
  }

  private once(key: string, then: () => void): void {
    if (this.seen.has(key)) return;
    this.seen.add(key);
    then();
  }

  private newCountry(block: Block, at: At): Place {
    const from = this.who(block.get("original_tag"), at);
    if (from.kind === "us") this.split.add(at.through);
    return from.kind === "us" ? { kind: "them", tag: this.own } : from.kind === "them" ? from : THEM;
  }

  /** Null: the block stays with the same country or state. */
  private placeOf(key: string, at: At): Place | null {
    const word = key.toLowerCase();
    if (word === "root") return at.root;
    if (word === "from") return at.from;
    if (word === "prev") return at.prev;
    if (/^[A-Z][A-Z0-9]{2}$/.test(key) && !/^(AND|NOT)$/.test(key)) return key === this.own ? US : { kind: "them", tag: key };
    if (/^\d+$/.test(key)) return at.weights ? null : { kind: "state", id: Number(key) };
    if (OTHER_COUNTRIES.test(word)) return THEM;
    if (STATES.test(word)) return { kind: "state", id: null };
    if (word === "owner" || word === "controller") return at.here.kind === "state" && at.here.id !== null && this.owned.has(at.here.id) ? US : UNKNOWN;
    return /[.:]/.test(word) || /^(every|random|all)_/.test(word) && word !== "random_list" ? UNKNOWN : null;
  }

  private who(value: Value | undefined, at: At): Place {
    const text = asText(value) ?? "";
    return /^this$/i.test(text) ? at.here : (this.placeOf(text, { ...at, weights: false }) ?? UNKNOWN);
  }

  private hasLandOf(tag: string): boolean {
    const { states } = this.words.tip.world;
    return [...this.owned].some((id) => {
      const state = states?.get(id);
      return state !== undefined && coresOf(state).includes(tag);
    });
  }

  private country(place: Place): { who?: string; tag?: string } {
    if (place.kind !== "them" || place.tag === null) return {};
    return { who: this.words.tip.nameOf(place.tag, "name") ?? undefined, tag: place.tag };
  }

  private effect(kind: string, value: Value, at: At): void {
    const { here } = at;
    const target = this.who(value instanceof Block ? value.get("target") : value, at);
    const them = here.kind === "them";
    // Whoever does this to the nation is not the nation.
    const other = them || here.kind === "unknown";
    switch (kind) {
      case "start_civil_war":
        if (here.kind === "us") this.note("civilWar", at);
        return;
      case "add_civil_war_target":
        if (here.kind === "us" || target.kind === "us") this.note("civilWar", at);
        return;
      case "set_autonomy":
      case "puppet": {
        const level = value instanceof Block ? (value.text("autonomy_state") ?? value.text("autonomous_state")) : undefined;
        if (!other || target.kind !== "us") return;
        if (this.overlord !== null && (!them || here.tag === null || here.tag === this.overlord)) return;
        if (level !== "autonomy_free") this.note("puppet", at, this.country(here));
        // Made a puppet and set free at once is the mods' way to end a war.
        else this.found.delete(keyOf("puppet", this.country(here).who, at));
        return;
      }
      case "annex_country":
        if (other && target.kind === "us") this.note("annexed", at, this.country(here));
        return;
      case "declare_war_on":
        if (here.kind === "us" && target.kind === "them") this.note("war", at, this.country(target));
        else if (other && target.kind === "us") this.note("attacked", at, this.country(here));
        return;
      case "add_to_war": {
        const enemy = this.who(value instanceof Block ? value.get("enemy") : undefined, at);
        if (here.kind === "us" && enemy.kind !== "us") this.note("war", at, this.country(enemy));
        else if (other && enemy.kind === "us") this.note("attacked", at, this.country(here));
        return;
      }
      case "release":
      case "release_on_controlled":
        if (here.kind === "us" && target.kind === "them" && target.tag !== null && this.hasLandOf(target.tag)) this.note("land", at, this.country(target));
        return;
      case "create_wargoal":
        if (other && target.kind === "us") this.note("attacked", at, this.country(here));
        return;
      case "transfer_state":
      case "set_state_owner": {
        const id = Number(asText(value));
        if (them && this.owned.has(id)) this.note("land", at, { state: id });
        return;
      }
      case "transfer_state_to":
      case "set_state_owner_to":
        if (here.kind === "state" && here.id !== null && this.owned.has(here.id) && this.who(value, at).kind === "them") this.note("land", at, { state: here.id });
        return;
      case "news_event":
      case "country_event": {
        const id = asText(value instanceof Block ? value.get("id") : value) ?? "";
        const event = this.sequels.events.get(id);
        // What others send each other is only followed right after it was about the nation.
        if (!event || at.steps >= MAX_STEPS || ![here, at.root, at.from].some(({ kind: whose }) => whose === "us")) return;
        const title = at.through ?? this.eventName(id);
        const next: At = { here, prev: here, root: here, from: at.root, steps: at.steps + 1, through: title, open: true, weights: false };
        this.once(`event ${id} ${where(next)}`, () => this.next.push(() => this.walk(event, next)));
        return;
      }
      case "activate_mission":
      case "activate_decision":
      case "activate_targeted_decision":
      case "unlock_decision_tooltip":
        this.decision(asText(value instanceof Block ? (value.get("decision") ?? value.get("mission")) : value) ?? "", at, value instanceof Block && value.get("target") !== undefined ? target : UNKNOWN);
        return;
      case "unlock_decision_category_tooltip":
        for (const id of this.sequels.decisions.get(asText(value) ?? "") ?? []) this.decision(id, at, UNKNOWN);
    }
  }

  /** `from`: whom it is aimed at. */
  private decision(id: string, at: At, from: Place): void {
    const { here } = at;
    const decision = this.words.look.decisions.get(id);
    if (!decision || (here.kind !== "us" && here.kind !== "them") || at.steps >= MAX_STEPS) return;
    const name = at.through ?? this.title(this.words.tip.nameFor(id, decision.text("name") ?? id));
    const next: At = { here, prev: here, root: here, from, steps: at.steps + 1, through: name, open: true, weights: false };
    this.once(`decision ${id} ${where(next)}`, () => this.next.push(() => {
      for (const part of ["complete_effect", "remove_effect", "timeout_effect"]) this.walk(decision.block(part) ?? new Block(), next);
    }));
  }

  private eventName(id: string): string | undefined {
    const known = this.words.look.events.get(id);
    if (!known || known.hidden) return undefined;
    for (const { text } of known.titles) {
      const line = this.words.tip.line(text);
      if (line?.text && line.sure) return this.title(line.text);
    }
    return undefined;
  }

  /** None where the name depends on somebody who isn't known yet. */
  private title(text: string): string | undefined {
    const title = this.plain(text);
    return title === "" || /\b(FROM|ROOT|PREV|THIS)\b/.test(title) ? undefined : title;
  }

  private plain(text: string): string {
    return withoutIcons(text).replace(/§./g, "").trim();
  }

  /** A branch or choice that is there for other nations, or for the computer. */
  private isRuledOut(block: Block, at: At): boolean {
    return ["limit", "trigger"].some((key) => {
      const rule = block.block(key);
      return rule !== undefined && this.answer(rule, false, at) === false;
    });
  }

  /** What is sure from the nations' names and the rules of the game alone. */
  private answer(rule: Block, any = false, at: At = START): boolean | null {
    const { here } = at;
    const own = here.kind === "us" ? this.own : here.kind === "them" ? here.tag : null;
    let open = false;
    for (const [key, value] of rule.entries()) {
      const kind = key?.toLowerCase();
      let one: boolean | null = null;
      if (kind === "tag" || kind === "original_tag") {
        const about = this.who(value, at);
        const tag = about.kind === "us" ? this.own : about.kind === "them" ? about.tag : null;
        one = own === null || tag === null ? null : tag === own;
      } else if (kind === "is_ai") one = here.kind === "us" ? asText(value) === "no" : null;
      else if (kind === "always") one = asText(value) !== "no";
      else if (kind === "has_game_rule") one = this.words.holds(ruleOf(value), this.words.start);
      else if (value instanceof Block && kind === "and") one = this.answer(value, false, at);
      else if (value instanceof Block && kind === "or") one = this.answer(value, true, at);
      else if (value instanceof Block && kind === "not") {
        const inner = this.answer(value, true, at);
        one = inner === null ? null : !inner;
      } else if (value instanceof Block) {
        const next = this.placeOf(key ?? "", at);
        if (next && next.kind !== "unknown") one = this.answer(value, false, { ...at, here: next, prev: here });
      }
      if (one === any) return any;
      open ||= one === null;
    }
    return open ? null : !any;
  }
}

/** Their blocks say with whom or when, not what happens. */
const LEADS_ON: ReadonlySet<string> = new Set([
  "country_event", "news_event", "state_event", "declare_war_on", "create_wargoal", "annex_country", "set_autonomy", "activate_mission", "add_to_war",
  "activate_targeted_decision", "unlock_decision_tooltip", "start_civil_war",
]);

/** `has_game_rule = { … }` by itself. */
function ruleOf(value: Value): Block {
  const rule = new Block();
  rule.push("has_game_rule", value);
  return rule;
}

const isSure = ({ open, steps }: At): boolean => !open && steps === 0;
const keyFor = (what: DangerKind, who: string | undefined, through: string | undefined, sure: boolean): string => [what, who, through, sure].join("|");
const keyOf = (what: DangerKind, who: string | undefined, at: At): string => keyFor(what, who, at.through, isSure(at));
const where = ({ here, root, from }: At): string => [here, root, from].map((place) => place.kind + ("tag" in place ? place.tag : "") + ("id" in place ? place.id : "")).join(" ");
