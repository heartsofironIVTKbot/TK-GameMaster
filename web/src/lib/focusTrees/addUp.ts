// Plays the focuses a player picked one after the other and says what the
// nation has in the end that it hadn't at the start: how long it takes, what
// changes for good, for a while and at once, and what can go wrong. All in the
// browser, from the file src/lib/mapReader/gains.ts makes.
import type { Danger } from "../mapReader/dangers.ts";
import type { Ask, Gain, NationGains, SayGroup } from "../mapReader/gains.ts";
import { holds, isName, workOut, type Amount } from "../mapReader/sums.ts";
import type { TipLine } from "../mapReader/tooltip.ts";
import { withMoreNeeds } from "./pick.ts";
import type { FocusEntry } from "./types.ts";

export type { Danger, NationGains, SayGroup };
export type { DangerKind } from "../mapReader/dangers.ts";
export type { Stat, StatGroup, Thing } from "../mapReader/gains.ts";

/** What becomes of one number. */
export interface Change {
  /** For good: spirits, laws, base stability. For what only counts once, such
   * as factories, everything is here too. */
  total: number;
  /** While something lasts that ends by itself. */
  passing: number;
  /** What it comes from, in the order it comes. */
  from: Source[];
}

/** One thing or focus behind a number. */
export interface Source {
  /** A spirit or law; what a focus gives by itself has none. */
  thing?: string;
  focus?: string;
  amount: number;
  /** Only for so long. */
  days?: number;
  /** Until something in the game ends it, such as the end of a war. */
  until?: true;
  /** The nation began with it and has lost it. */
  lost?: true;
}

/** A national spirit or the like the nation ends up with. */
export interface Gained {
  thing: string;
  /** Only for so long. */
  days?: number;
  /** Until something in the game ends it. */
  until?: true;
  focus: string;
}

export interface Said {
  focus: string;
  group: SayGroup;
  lines: readonly TipLine[];
  /** Chance, or something only the running game knows, decides. */
  maybe: boolean;
}

export interface Outcome {
  /** In an order the game allows. One of 0 days comes by itself. */
  focuses: { id: string; from: number; days: number }[];
  /** From the first day to the last, waiting included. */
  days: number;
  /** Focuses that have to wait for their date, or for the days after another. */
  waits: { focus: string; days: number; date: string }[];
  /** Focuses whose last date has gone by. */
  late: { focus: string; date: string }[];
  /** Place in `stats` → what changes. */
  stats: Map<number, Change>;
  gained: Gained[];
  lost: string[];
  said: Said[];
  dangers: { focus: string; danger: Danger }[];
}

/** Days since 1 January of year 0; the game has no leap years. */
const MONTHS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
export function dayOf(date: string): number {
  const [year, month = 1, day = 1] = date.split(".").map(Number);
  return year * 365 + MONTHS[month - 1] + day - 1;
}
export function dateOf(day: number): { year: number; month: number; day: number } {
  const rest = ((day % 365) + 365) % 365;
  const month = MONTHS.findLastIndex((start) => start <= rest);
  return { year: Math.floor(day / 365), month: month + 1, day: rest - MONTHS[month] + 1 };
}

interface State {
  /** Thing → the day it ends, if it does. */
  has: Map<string, number | null>;
  /** Null: nobody can say. A word begins with "=". */
  values: Map<string, Amount>;
  /** Flag → the day it was put up, and the one it goes again by itself. */
  flags: Map<string, { since: number; until: number }>;
  ruling: string | null;
  /** Party → the traits of its leader. Those of the one in power count. */
  heads: Map<string, Set<string>>;
  /** Party → who that leader is. Not there: nobody knows. */
  who: Map<string, string>;
  done: Set<string>;
  day: number;
}

export function addUp(tree: readonly FocusEntry[], gains: NationGains, picked: Iterable<string>): Outcome {
  const all = new Set(picked);
  const one = new Run(tree, gains, false);
  const plain = one.play(all);
  if (plain.waits.length === 0) return plain;
  // Somebody has to wait: perhaps not, if what starts the clock comes sooner.
  const other = new Run(tree, gains, true);
  const sooner = other.play(all);
  const better = sooner.late.length - plain.late.length || other.granted - one.granted || other.misruled - one.misruled || sooner.days - plain.days;
  return better < 0 ? sooner : plain;
}

class Run {
  private readonly tree: readonly FocusEntry[];
  private readonly gains: NationGains;
  private readonly state: State;
  private readonly begin: number;
  private readonly out: Outcome = { focuses: [], days: 0, waits: [], late: [], stats: new Map(), gained: [], lost: [], said: [], dangers: [] };
  /** Focus → days it takes less. */
  private readonly shorter = new Map<string, number>();
  /** `since` and `days`: this time. `before`: the days of the times before. */
  private readonly passing: { thing: string; days: number; focus: string; since: number; before: number }[] = [];
  /** What the nation has without any focus: from the start, or because one of
   * them asks for it. */
  private readonly begun: Set<string>;
  /** Spirits whose end was looked at while it wasn't there yet. */
  private readonly watched = new Set<string>();
  /** Spirits whose last words have been said. */
  private readonly left = new Set<string>();
  /** Focus → those that have to come before it, where only their conditions
   * say so. */
  private readonly after = new Map<string, string[]>();
  private readonly leads = new Map<string, boolean>();
  private readonly byId: ReadonlyMap<string, FocusEntry>;
  private readonly from = new Map<string, string>();
  private readonly touched = new Set<string>();
  /** Focus → the last one that changed this variable. */
  private readonly touchedBy = new Map<string, string>();
  /** Person → the traits they gained and lost, which they take with them to
   * whichever post they get. */
  private readonly people = new Map<string, Map<string, boolean>>();
  /** Leaders who are gone. */
  private readonly gone = new Set<string>();
  /** Taken away on the way: what they grew by is gone with them. */
  private readonly taken = new Set<string>();
  /** Spirit → the picked focuses that bring it, that take it away, that ask
   * for it, and that can only be done without it. */
  private readonly bringers = new Map<string, string[]>();
  private readonly takers = new Map<string, string[]>();
  private readonly askers = new Map<string, string[]>();
  private readonly refusers = new Map<string, string[]>();
  /** Focuses that bring what others refuse, or take what others ask for. */
  private readonly risky = new Set<string>();
  /** Focus → those that complete it. */
  private readonly finishers = new Map<string, string[]>();
  /** Building in a state → levels built there on the way. */
  private readonly built = new Map<string, number>();
  /** Focus and building → levels it is meant to give, and those that fit. */
  private readonly cramped = new Map<string, { focus: string; stat: number; asked: number; fit: number }>();
  private picked: ReadonlySet<string> = new Set();
  /** Focus → the longest way from its end to the end of all that waits for
   * something it starts. */
  private readonly tails: Map<string, number> | null;
  /** Focus → those that can only follow so many days after it. */
  private readonly clocks = new Map<string, { id: string; days: number }[]>();
  private readonly below = new Map<string, string[]>();
  /** How often it took for granted what a focus asks for. */
  granted = 0;
  /** Focuses done under a government that can't do them. */
  misruled = 0;

  /** `sooner`: what others wait for goes first. */
  constructor(tree: readonly FocusEntry[], gains: NationGains, sooner: boolean) {
    this.tails = sooner ? new Map() : null;
    this.tree = withMoreNeeds(tree, gains.order.needs);
    this.gains = gains;
    const { start } = gains;
    this.begin = start.date ? dayOf(start.date) : 0;
    this.begun = new Set(start.has);
    this.byId = new Map(this.tree.map((focus) => [focus.id, focus]));
    for (const [first, others] of Object.entries(gains.order.before)) for (const other of others) this.after.set(other, [...(this.after.get(other) ?? []), first]);
    this.state = {
      has: new Map(start.has.map((thing) => [thing, null])),
      values: new Map(Object.entries(start.values)),
      flags: new Map(),
      ruling: start.ruling,
      heads: new Map(Object.entries(start.heads).map(([party, traits]) => [party, new Set(traits)])),
      who: new Map(Object.entries(start.who ?? {})),
      done: new Set(tree.filter(({ done }) => done).map(({ id }) => id)),
      day: this.begin,
    };
  }

  play(picked: ReadonlySet<string>): Outcome {
    const { state, out, gains } = this;
    const left = new Map(this.tree.filter(({ id }) => picked.has(id) && !state.done.has(id)).map((focus) => [focus.id, focus]));
    const deadlines = this.deadlines(left);
    this.picked = new Set(left.keys());
    this.relate();
    if (this.tails) this.wind(left);
    this.watch();
    while (left.size > 0) {
      const ready = [...left.values()].filter(({ needs }) => needs.every((group) => !group.some((id) => left.has(id)) || group.some((id) => state.done.has(id))));
      // Only a circle of focuses that need each other has none.
      const focus = this.next(ready.length > 0 ? ready : [...left.values()], left, deadlines);
      const { until, self, rule } = gains.dates[focus.id] ?? {};
      if (rule && state.ruling !== null && !rule.includes(state.ruling)) this.misruled += 1;
      const opens = this.opens(focus.id);
      if (opens > state.day) {
        const { year, month, day } = dateOf(opens - 1);
        out.waits.push({ focus: focus.id, days: opens - state.day, date: `${year}.${month}.${day}` });
        state.day = opens;
      }
      if (until && state.day >= dayOf(until)) out.late.push({ focus: focus.id, date: until });
      const days = self ? 0 : Math.max(1, focus.days - (this.shorter.get(focus.id) ?? 0));
      out.focuses.push({ id: focus.id, from: state.day - this.begin, days });
      state.day += days;
      this.expire(state.day);
      left.delete(focus.id);
      this.finish(focus.id);
      // Another focus can come with it.
      for (const id of left.keys()) if (state.done.has(id)) left.delete(id);
    }
    out.days = state.day - this.begin;
    this.expire(Infinity);
    this.compare();
    for (const { focus, stat, asked, fit } of this.cramped.values()) {
      if (fit < asked) out.said.push({ focus, group: "states", lines: [{ depth: 0, text: `${gains.stats[stat].name}: ${fit} of ${asked} levels, because there is no room for more in these states.` }], maybe: false });
    }
    return out;
  }

  /** Which of the picked focuses have to do with the same spirits. */
  private relate(): void {
    const note = (map: Map<string, string[]>, key: string, id: string) => {
      const known = map.get(key) ?? [];
      if (!known.includes(id)) map.set(key, [...known, id]);
    };
    /** Place for one → what the focuses put there. */
    const places = new Map<string, string[]>();
    for (const id of this.picked) {
      for (const step of everyStep(this.gains.focuses[id] ?? [])) {
        if (step.do === "gain") {
          note(this.bringers, step.thing, id);
          const { slot } = this.gains.things[step.thing];
          if (slot) note(places, slot, step.thing);
        } else if (step.do === "lose") note(this.takers, step.thing, id);
        else if (step.do === "finish") note(this.finishers, step.focus, id);
        else if (step.do === "assume") for (const thing of step.things) note(step.gone ? this.refusers : this.askers, thing, id);
      }
    }
    const wanted = new Set([...this.askers.keys()].map((thing) => this.gains.things[thing].slot).filter(Boolean));
    for (const thing of this.refusers.keys()) for (const id of this.bringers.get(thing) ?? []) this.risky.add(id);
    for (const thing of this.askers.keys()) for (const id of this.takers.get(thing) ?? []) this.risky.add(id);
    for (const slot of wanted) for (const thing of places.get(slot!) ?? []) for (const id of this.bringers.get(thing)!) this.risky.add(id);
    for (const thing of this.refusers.keys()) {
      for (const other of places.get(this.gains.things[thing].slot ?? "") ?? []) if (other !== thing) for (const id of this.bringers.get(other)!) note(this.takers, thing, id);
    }
  }

  /** What a focus asks of the nation's spirits before it can be begun. */
  private asks(id: string): (Gain & { do: "assume" })[] {
    return (this.gains.focuses[id] ?? []).filter((step) => step.do === "assume");
  }

  /** The focuses that bring about what this one asks for and isn't so yet. */
  private helpersOf(id: string): string[] {
    const { has } = this.state;
    return this.asks(id).flatMap(({ things, gone }) => {
      if (gone) return things.flatMap((thing) => (has.get(thing) === null ? (this.takers.get(thing) ?? []) : []));
      return things.some((thing) => has.has(thing)) ? [] : things.flatMap((thing) => this.bringers.get(thing) ?? []);
    });
  }

  /** What these steps do, as far as anybody can say now. */
  private *now(steps: readonly Gain[]): IterableIterator<Gain> {
    for (const step of steps) {
      if (step.do !== "choose") yield step;
      else for (const [ask, inner] of step.options) {
        const answer = this.answer(ask);
        if (answer !== false) yield* this.now(inner);
        if (answer) break;
      }
    }
  }

  /** Whether another focus should come first: one that brings about what this
   * one asks for or completes it, or one that can't be done any more after it.
   * Nor is it time for one that another government does. */
  private isEarly(id: string, left: ReadonlyMap<string, FocusEntry>): boolean {
    const isOpen = (other: string) => other !== id && left.has(other) && !this.hangsOn(other, id);
    const { has, ruling } = this.state;
    const { rule, self } = this.gains.dates[id] ?? {};
    if (rule && ruling !== null && !rule.includes(ruling)) return true;
    if (this.helpersOf(id).some(isOpen) || (self && this.finishers.get(id)?.some(isOpen))) return true;
    if (!this.risky.has(id)) return false;
    /** Whether the other one waits for this one in turn. */
    const isAwaited = (other: string) => this.helpersOf(other).some((helper) => helper === id || (left.has(helper) && this.hangsOn(helper, id)));
    const steps = [...this.now(this.gains.focuses[id] ?? [])];
    const given = new Set(steps.flatMap((step) => (step.do === "gain" ? [step.thing] : [])));
    const refused = this.asks(id).flatMap(({ things, gone }) => (gone ? things : []));
    for (const step of steps) {
      if (step.do !== "gain" && step.do !== "lose") continue;
      const { thing } = step;
      // Two that rule each other out for a while: one of them has to be first.
      const isMutual = (other: string) => (refused.includes(thing) && this.bringers.get(thing)?.includes(other)) || (step.do === "gain" && step.days !== undefined && refused.some((one) => this.bringers.get(one)?.includes(other)));
      if (step.do === "gain" && !has.has(thing) && this.refusers.get(thing)?.some((other) => isOpen(other) && !isMutual(other) && !isAwaited(other))) return true;
      for (const lost of step.do === "lose" ? [thing] : this.replacedBy(thing, has)) {
        // Another level of the same will do as well.
        const isOnly = ({ things, gone }: Gain & { do: "assume" }) => !gone && things.includes(lost) && !things.some((other) => other !== lost && (has.has(other) || given.has(other)));
        const usesItUp = (other: string) => this.askers.get(lost)!.includes(id) && this.takers.get(lost)?.includes(other);
        if (has.has(lost) && this.askers.get(lost)?.some((other) => isOpen(other) && !usesItUp(other) && this.asks(other).some(isOnly))) return true;
      }
    }
    return false;
  }

  /** Finds the focuses that start a clock for others: a spirit or a flag that
   * has to go first, or one that has to be up for some days. */
  private wind(left: ReadonlyMap<string, FocusEntry>): void {
    const timed = new Map<string, { id: string; days: number }[]>();
    const add = <T>(map: Map<string, T[]>, key: string, value: T) => void map.set(key, [...(map.get(key) ?? []), value]);
    for (const id of left.keys()) {
      for (const step of everyStep(this.gains.focuses[id] ?? [])) {
        if (step.do === "mark" && !step.gone) add(timed, `flag ${step.flag}`, { id, days: step.days ?? 0 });
        else if (step.do === "gain" && step.days) add(timed, step.thing, { id, days: step.days });
      }
    }
    const places = new Map([...left.keys()].map((id, at) => [id, at]));
    /** Those that could go either way round go as in the tree. */
    const isBefore = (start: string, id: string) => this.hangsOn(id, start) || (!this.hangsOn(start, id) && places.get(start)! < places.get(id)!);
    for (const [id, { needs }] of left) {
      const { after = [], without = [] } = this.gains.dates[id] ?? {};
      const starts = [
        ...after.flatMap(({ flag, days }) => (timed.get(`flag ${flag}`) ?? []).map((start) => ({ id: start.id, days: days + 1 }))),
        ...without.flatMap(({ flag }) => timed.get(`flag ${flag}`) ?? []),
        ...this.asks(id).flatMap(({ things, gone }) => (gone ? things.flatMap((thing) => timed.get(thing) ?? []) : [])),
      ];
      for (const start of starts) if (start.id !== id && start.days > 0 && isBefore(start.id, id)) add(this.clocks, start.id, { id, days: start.days });
      for (const need of needs.flat()) if (left.has(need)) add(this.below, need, id);
    }
  }

  private tail(id: string, tails: Map<string, number>, on = new Set<string>()): number {
    const known = tails.get(id);
    if (known !== undefined) return known;
    if (on.has(id)) return 0;
    on.add(id);
    const daysOf = (other: string) => this.byId.get(other)?.days ?? 0;
    const longest = Math.max(
      0,
      ...(this.clocks.get(id) ?? []).map(({ id: other, days }) => days + daysOf(other) + this.tail(other, tails, on)),
      ...(this.below.get(id) ?? []).map((other) => [daysOf(other), this.tail(other, tails, on)]).map(([days, rest]) => (rest > 0 ? days + rest : 0)),
    );
    on.delete(id);
    tails.set(id, longest);
    return longest;
  }

  /** Focus → the last day to begin it, or one that hangs on it. */
  private deadlines(left: ReadonlyMap<string, FocusEntry>): Map<string, number> {
    const last = new Map<string, number>();
    const note = (id: string, day: number) => {
      const focus = left.get(id);
      if (!focus || day >= (last.get(id) ?? Infinity)) return;
      last.set(id, day);
      for (const group of focus.needs) for (const need of group) if (left.has(need)) note(need, day - (left.get(need)?.days ?? 0));
    };
    for (const id of left.keys()) {
      const { until } = this.gains.dates[id] ?? {};
      if (until) note(id, dayOf(until));
    }
    return last;
  }

  /** The first day a focus can be begun; 0: any. */
  private opens(id: string): number {
    const { from, after, without } = this.gains.dates[id] ?? {};
    const { flags } = this.state;
    const days = (after ?? []).map(({ flag, days: wait }) => (flags.has(flag) ? flags.get(flag)!.since + wait + 1 : 0));
    // One that stays up for good is another matter: it only sets the order.
    const cooled = (without ?? []).map(({ flag, unless }) => (unless && this.state.done.has(unless) ? 0 : (flags.get(flag)?.until ?? 0))).filter(Number.isFinite);
    // Nor before a spirit has run out that it can't be done with.
    const over = this.asks(id).flatMap(({ things, gone }) => (gone ? things.map((thing) => this.state.has.get(thing) ?? 0) : []));
    return Math.max(from ? dayOf(from) + 1 : 0, ...days, ...cooled, ...over);
  }

  /** Whether one focus can only come after the other. */
  private hangsOn(id: string, on: string, seen = new Set<string>()): boolean {
    const key = `${id} ${on}`;
    const known = this.leads.get(key);
    if (known !== undefined) return known;
    if (seen.has(id)) return false;
    seen.add(id);
    const answer = (this.byId.get(id)?.needs ?? []).some((group) => {
      const ways = group.filter((need) => this.picked.has(need));
      return ways.length > 0 && ways.every((need) => need === on || this.hangsOn(need, on, seen));
    });
    this.leads.set(key, answer);
    return answer;
  }

  /** What is due first goes first; what has to wait goes last. */
  private next(all: readonly FocusEntry[], left: ReadonlyMap<string, FocusEntry>, deadlines: ReadonlyMap<string, number>): FocusEntry {
    // "Has not completed focus X": this one comes before X.
    const allowed = all.filter(({ id }) => !this.after.get(id)?.some((first) => left.has(first) && !this.hangsOn(first, id)) && !this.overthrows(id, left));
    const wait = ({ id }: FocusEntry) => Math.max(0, this.opens(id) - this.state.day);
    const due = ({ id }: FocusEntry) => deadlines.get(id) ?? Infinity;
    const isAlone = ({ id }: FocusEntry) => !this.helpersOf(id).some((other) => other !== id && left.has(other) && !this.hangsOn(other, id));
    let free = allowed.filter(({ id }) => !this.isEarly(id, left));
    // None is at its best: at least one that nothing else brings nearer.
    if (free.length === 0) free = allowed.filter(isAlone);
    if (free.length === 0) free = allowed;
    // Rather than wait, one of a government that won't come anyway.
    if (free.length > 0 && free.every((focus) => wait(focus) > 0)) {
      const lone = allowed.filter((focus) => wait(focus) === 0 && this.isLost(focus.id, left));
      if (lone.length > 0) free = lone;
    }
    return (free.length > 0 ? free : all).reduce((best, focus) => {
      const [one, other] = [wait(focus), wait(best)];
      if (one !== other) return one < other ? focus : best;
      if (due(focus) !== due(best) || !this.tails) return due(focus) < due(best) ? focus : best;
      return this.tail(focus.id, this.tails) > this.tail(best.id, this.tails) ? focus : best;
    });
  }

  /** Whether only the government keeps it back, and no focus that is left
   * brings one that would do. */
  private isLost(id: string, left: ReadonlyMap<string, FocusEntry>): boolean {
    const { state } = this;
    const { ruling } = state;
    const rule = this.gains.dates[id]?.rule;
    if (!rule || rule.length === 0 || ruling === null || rule.includes(ruling)) return false;
    for (const other of left.keys()) for (const step of everyStep(this.gains.focuses[other] ?? [])) if (step.do === "rule" && !step.asked && rule.includes(step.ideology)) return false;
    state.ruling = rule[0];
    const isEarly = this.isEarly(id, left);
    state.ruling = ruling;
    return !isEarly;
  }

  /** Whether it brings another party to power while there are focuses left for
   * the one that rules now, which don't need this one. */
  private overthrows(id: string, left: ReadonlyMap<string, FocusEntry>): boolean {
    const { dates, focuses } = this.gains;
    const next = focuses[id]?.findLast((step) => step.do === "rule");
    const { ruling } = this.state;
    if (next?.do !== "rule" || ruling === null || next.ideology === ruling || dates[id]?.rule?.includes(next.ideology)) return false;
    return [...left.keys()].some((other) => {
      const rule = dates[other]?.rule;
      return other !== id && rule !== undefined && rule.includes(ruling) && !rule.includes(next.ideology) && !this.hangsOn(other, id);
    });
  }

  /** `anyway`: another focus completes it, whatever it asks for. */
  private finish(id: string, anyway = false): void {
    if (this.state.done.has(id)) return;
    this.state.done.add(id);
    for (const danger of this.gains.dangers[id] ?? []) this.out.dangers.push({ focus: id, danger });
    const steps = this.gains.focuses[id] ?? [];
    this.run(anyway ? steps.filter((step) => step.do !== "assume" && !("asked" in step && step.asked)) : steps, id);
    this.watch();
  }

  /** Spirits whose days are over by then, and what each leaves behind. */
  private expire(day: number): void {
    const { state } = this;
    // Some give themselves back each time, for good.
    const over = new Set<string>();
    for (;;) {
      const [first] = [...state.has].flatMap(([thing, ends]) => (ends !== null && ends <= day && !over.has(thing) ? [{ thing, ends }] : [])).sort((a, b) => a.ends - b.ends);
      if (!first) return;
      over.add(first.thing);
      state.has.delete(first.thing);
      const now = state.day;
      state.day = first.ends;
      this.leave(first.thing);
      state.day = now;
    }
  }

  private leave(thing: string): void {
    if (this.left.has(thing)) return;
    this.left.add(thing);
    this.run(this.gains.focuses[`after: ${thing}`] ?? [], this.from.get(thing) ?? this.out.focuses.at(-1)?.id ?? "");
  }

  /** Takes away the spirits that end with what the focuses brought about. One
   * whose end is there from the start tells that we have it wrong. */
  private watch(): void {
    for (const thing of [...this.state.has.keys()]) {
      const { ends } = this.gains.things[thing];
      if (!ends) continue;
      const over = this.answer(ends);
      // Unknown at first is no mistake of ours either.
      if (over !== true) this.watched.add(thing);
      else if (this.watched.has(thing)) this.lose(thing);
    }
  }

  private lose(thing: string): void {
    const { state } = this;
    const had = state.has.delete(thing);
    this.taken.add(thing);
    const at = this.passing.findIndex((one) => one.thing === thing && one.since + one.days > state.day);
    if (at >= 0) {
      this.passing[at].days = state.day - this.passing[at].since;
      if (this.passing[at].days + this.passing[at].before <= 0) this.passing.splice(at, 1);
    }
    if (had) this.leave(thing);
  }

  /** One of the same slot makes way for it. */
  private replacedBy(thing: string, among: { keys(): Iterable<string> }): string[] {
    const { slot } = this.gains.things[thing];
    return slot ? [...among.keys()].filter((other) => other !== thing && this.gains.things[other]?.slot === slot) : [];
  }

  /** What a focus asks for is there by then, or gone, without its doing. */
  private assume(things: readonly string[], gone: boolean, focus: string): void {
    const { state, begun, gains } = this;
    const held = things.filter((thing) => state.has.has(thing));
    const say = (thing: string, text: (name: string) => string) => {
      const { name, hidden, slot } = gains.things[thing];
      if (!hidden && !slot) this.out.said.push({ focus, group: "words", lines: [{ depth: 0, text: text(`§Y${name}§!`) }], maybe: true });
    };
    if (gone) {
      if (held.length > 0) this.granted += 1;
      for (const thing of held) {
        state.has.delete(thing);
        // Nobody knows which law it is by then.
        for (const other of [thing, ...this.replacedBy(thing, begun)]) begun.delete(other);
        this.taken.add(thing);
        say(thing, (name) => `Counted as if ${name} is gone by then, which this focus asks for.`);
      }
    } else if (held.length === 0) {
      const [thing] = things;
      this.granted += 1;
      for (const other of this.replacedBy(thing, begun)) begun.delete(other);
      for (const other of this.replacedBy(thing, state.has)) this.lose(other);
      state.has.set(thing, null);
      begun.add(thing);
      say(thing, (name) => `Counted as if you have ${name} by then, which this focus asks for.`);
    }
  }

  private run(steps: readonly Gain[], focus: string): void {
    const { state, out } = this;
    for (const step of steps) {
      switch (step.do) {
        case "lead":
          this.lead(step, focus);
          break;
        case "leave": {
          const parties = step.who ? this.ledBy(step.who) : [step.party ?? state.ruling ?? ""];
          for (const party of parties) {
            this.gone.add(state.who.get(party) ?? "");
            state.who.delete(party);
            state.heads.set(party, new Set());
          }
          break;
        }
        case "gain": {
          if (step.thing.startsWith("trait ")) {
            this.teach(step, true);
            this.from.set(step.thing, focus);
            break;
          }
          const isHeld = state.has.has(step.thing);
          for (const other of this.replacedBy(step.thing, state.has)) this.lose(other);
          state.has.set(step.thing, step.days ? state.day + step.days : null);
          this.from.set(step.thing, focus);
          this.left.delete(step.thing);
          if (step.days) {
            // The same once more only lasts longer, or comes back.
            const known = this.passing.find(({ thing }) => thing === step.thing);
            if (!known) this.passing.push({ thing: step.thing, days: step.days, focus, since: state.day, before: 0 });
            else if (isHeld) known.days = Math.min(known.days, state.day - known.since) + step.days;
            else Object.assign(known, { before: known.before + known.days, since: state.day, days: step.days });
          }
          break;
        }
        case "extend": {
          const ends = state.has.get(step.thing);
          if (typeof ends !== "number") break;
          const days = Math.max(state.day - ends, step.days);
          state.has.set(step.thing, ends + days);
          const known = this.passing.find(({ thing }) => thing === step.thing);
          if (known) known.days += days;
          break;
        }
        case "lose":
          if (step.thing.startsWith("trait ")) this.teach(step, false);
          else this.lose(step.thing);
          break;
        case "assume":
          this.assume(step.things, step.gone === true, focus);
          break;
        case "put": {
          const amount = step.amount - step.from - (out.stats.get(step.stat)?.total ?? 0);
          this.count(step.stat, { focus, amount: step.alone ? this.shared({ stat: step.stat, amount }, focus) : amount });
          break;
        }
        case "add":
          this.count(step.stat, { focus, amount: step.at === undefined ? this.shared(step, focus) : this.fitted(step, focus) });
          break;
        case "set":
          this.write(step.name, this.read(step.value), focus);
          break;
        case "change":
        case "work": {
          this.write(step.name, workOut(step.do === "change" ? "plus" : step.how, this.read(step.name), this.read(step.by)), focus);
          break;
        }
        case "mark":
          if (step.gone) state.flags.delete(step.flag);
          else state.flags.set(step.flag, { since: state.day, until: step.days ? state.day + step.days : Infinity });
          break;
        case "rule":
          state.ruling = step.ideology;
          break;
        case "shorten":
          for (const id of step.focuses) this.shorter.set(id, (this.shorter.get(id) ?? 0) + step.days);
          break;
        case "finish":
          this.finish(step.focus, true);
          break;
        case "say":
          out.said.push({ focus, group: step.group, lines: step.lines, maybe: step.maybe === true });
          break;
        case "choose": {
          const at = step.options.findIndex(([ask]) => this.answer(ask) !== false);
          if (at < 0) break;
          const [ask, inner] = step.options[at];
          if (this.answer(ask)) this.run(inner, focus);
          else {
            if (step.lines) out.said.push({ focus, group: "words", lines: step.lines, maybe: true });
            // Whatever this does to a variable, nobody can say any more what it is.
            for (const [, one] of step.options.slice(at)) for (const name of variablesIn(one)) this.write(name, null, focus);
          }
        }
      }
    }
  }

  /** A party can't lose more than it has, nor win more than there is. What it
   * wins the others lose, each by its size, and the other way round. */
  private shared({ stat, amount }: { stat: number; amount: number }, focus: string): number {
    const { shares = {} } = this.gains.start;
    const partyOf = (id: string) => /^once:popularity (.+)$/.exec(id)?.[1] ?? "";
    const party = partyOf(this.gains.stats[stat].id);
    if (!(party in shares)) return amount;
    const now = (place: number, key: string) => shares[key] + (this.out.stats.get(place)?.total ?? 0);
    const before = now(stat, party);
    const after = Math.min(1, Math.max(0, before + amount));
    if (before < 1 && after !== before) {
      for (const [place, { id }] of this.gains.stats.entries()) {
        const other = partyOf(id);
        if (place === stat || !(other in shares)) continue;
        const lost = now(place, other) * ((1 - after) / (1 - before) - 1);
        if (Math.abs(lost) > 1e-9) this.count(place, { focus, amount: lost });
      }
    }
    return after - before;
  }

  /** As many levels as there is room for in that state. */
  private fitted({ stat, amount, at, room = Infinity }: Gain & { do: "add" }, focus: string): number {
    const place = `${stat} ${at}`;
    const before = this.built.get(place) ?? 0;
    const fit = Math.min(amount, room - before);
    this.built.set(place, before + fit);
    if (amount > 0) {
      const key = `${stat} ${focus}`;
      const known = this.cramped.get(key) ?? { focus, stat, asked: 0, fit: 0 };
      this.cramped.set(key, { ...known, asked: known.asked + amount, fit: known.fit + fit });
    }
    return fit;
  }

  // ---- Who leads, and what they are like.

  private ledBy(who: string): string[] {
    return [...this.state.who].flatMap(([party, leader]) => (leader === who ? [party] : []));
  }

  private lead({ party, traits, who, asked }: Gain & { do: "lead" }, focus: string): void {
    const { state } = this;
    if (asked !== undefined) {
      if (who !== undefined && state.who.get(state.ruling ?? "") === who) return;
      // The party they lead has to be in power, too.
      state.ruling = party;
      this.granted += 1;
      this.out.said.push({ focus, group: "words", lines: [{ depth: 0, text: `Counted as if §Y${asked}§! leads the country by then, which this focus asks for.` }], maybe: true });
      if (state.who.get(party) === who) return;
    }
    const own = new Set(traits);
    for (const [trait, has] of this.people.get(who ?? "") ?? []) if (has) own.add(trait); else own.delete(trait);
    state.heads.set(party, own);
    if (who === undefined) state.who.delete(party);
    else state.who.set(party, who);
    for (const trait of own) this.from.set(trait, focus);
  }

  /** A trait more or less, for a person or for whoever leads a party. */
  private teach({ thing, who, party }: Gain & { do: "gain" | "lose" }, has: boolean): void {
    const { state } = this;
    const place = party ?? state.ruling ?? "";
    const person = who ?? state.who.get(place);
    if (person !== undefined) this.people.set(person, (this.people.get(person) ?? new Map<string, boolean>()).set(thing, has));
    for (const led of person === undefined ? [place] : this.ledBy(person)) {
      const traits = state.heads.get(led) ?? new Set();
      state.heads.set(led, traits);
      if (has) traits.add(thing);
      else traits.delete(thing);
    }
  }

  /** Whether this person leads the country. Null: whoever came after the last
   * one, nobody knows who. */
  private isLeading(who: string): boolean | null {
    const now = this.state.who.get(this.state.ruling ?? "");
    return now !== undefined ? now === who : this.gone.has(who) ? false : null;
  }

  private write(name: string, value: Amount, focus: string): void {
    this.state.values.set(name, value);
    this.touched.add(name);
    this.touchedBy.set(name, focus);
  }

  /** A number, or what is in the variable of that name. */
  private read(amount: Amount): Amount {
    return isName(amount) ? (this.state.values.get(amount) ?? null) : amount;
  }

  private answer(ask: Ask): boolean | null {
    const { state } = this;
    if (ask === null || typeof ask === "boolean") return ask;
    if ("value" in ask) return holds(this.read(ask.value), ask.is, this.read(ask.than));
    if ("has" in ask) {
      if (state.heads.get(state.ruling ?? "")?.has(ask.has)) return true;
      const ends = state.has.get(ask.has);
      return ends !== undefined && (ends === null || ends > state.day);
    }
    if ("focus" in ask) return state.done.has(ask.focus);
    if ("flag" in ask) return (state.flags.get(ask.flag)?.until ?? 0) > state.day;
    if ("leader" in ask) return this.isLeading(ask.leader);
    if ("after" in ask) return state.day > dayOf(ask.after);
    if ("ruling" in ask) return state.ruling === ask.ruling;
    if ("not" in ask) {
      const inner = this.answer(ask.not);
      return inner === null ? null : !inner;
    }
    const all = "all" in ask;
    const answers = (all ? ask.all : ask.any).map((one) => this.answer(one));
    return answers.includes(!all) ? !all : answers.includes(null) ? null : all;
  }

  private count(stat: number, source: Source): void {
    if (source.amount === 0) return;
    const change = this.out.stats.get(stat) ?? { total: 0, passing: 0, from: [] };
    this.out.stats.set(stat, change);
    change[source.days || source.until ? "passing" : "total"] += source.amount;
    const { focus, thing } = source;
    const same = change.from.find((other) => other.focus === focus && other.thing === thing && other.days === source.days && other.until === source.until);
    if (same) same.amount += source.amount;
    else change.from.push(source);
  }

  /** The end against the start. */
  private compare(): void {
    const { gains, state, out } = this;
    const kept = new Set([...[...state.has].filter(([, ends]) => ends === null).map(([thing]) => thing), ...(state.heads.get(state.ruling ?? "") ?? [])]);
    const start = new Set([...this.begun, ...(gains.start.heads[gains.start.ruling ?? ""] ?? [])]);
    const inIt = (value: number | string, at: (name: string) => Amount | undefined): number | null => {
      if (typeof value === "number") return value;
      const known = at(value);
      return typeof known === "number" ? known : null;
    };
    const before = (value: number | string) => inIt(value, (name) => gains.start.values[name]);
    const after = (value: number | string) => inIt(value, (name) => state.values.get(name));
    /** Thing → what of it nobody can add up. */
    const open = new Map<string, { focus: string | undefined; stats: number[] }>();
    const compared = (stat: number, value: number | string, had: boolean, has: boolean, source: Omit<Source, "amount">) => {
      // What nothing on the way touched is as it was.
      if (had && has && (typeof value === "number" || !this.touched.has(value))) return;
      const [now, then] = [has ? after(value) : 0, had ? before(value) : 0];
      if (now !== null && then !== null) return this.count(stat, { ...source, amount: now - then });
      const thing = source.thing!;
      const known = open.get(thing) ?? { focus: source.focus ?? this.touchedBy.get(String(value)), stats: [] };
      open.set(thing, known);
      if (!known.stats.includes(stat)) known.stats.push(stat);
    };
    for (const thing of new Set([...start, ...kept])) {
      const had = start.has(thing);
      const has = kept.has(thing);
      for (const [stat, value] of gains.things[thing].gives) compared(stat, value, had, has, { thing, ...(!had && { focus: this.from.get(thing) }), ...(!had && gains.things[thing].until && { until: true }), ...(!has && { lost: true }) });
    }
    // One that grows without the script saying who brought it is there all the same.
    const used = new Set([...kept, ...this.taken].flatMap((thing) => variablesOf(gains, thing)));
    for (const name of this.touched) {
      if (used.has(name)) continue;
      const thing = Object.keys(gains.things).find((id) => variablesOf(gains, id).includes(name));
      if (!thing) continue;
      for (const [stat, value] of gains.things[thing].gives) if (value === name) compared(stat, value, true, true, { thing });
    }
    for (const { thing, days: last, before: earlier, focus } of this.passing) {
      const days = last + earlier;
      if (!kept.has(thing)) for (const [stat, value] of gains.things[thing].gives) compared(stat, value, false, true, { thing, days, focus });
    }
    for (const [thing, { focus, stats }] of open) {
      const lines = [`§Y${gains.things[thing].name}§! grows and shrinks with the game:`, ...stats.map((stat) => gains.stats[stat].name)];
      out.said.push({ focus: focus ?? out.focuses.at(-1)!.id, group: "words", lines: lines.map((text, at) => ({ depth: at === 0 ? 0 : 1, text })), maybe: true });
    }
    for (const [stat, { total, passing }] of out.stats) if (Math.abs(total) < 1e-9 && Math.abs(passing) < 1e-9) out.stats.delete(stat);
    const shown = (thing: string) => !gains.things[thing].hidden;
    out.gained = [
      ...[...kept].filter((thing) => !start.has(thing) && shown(thing)).map((thing) => ({ thing, focus: this.from.get(thing)!, ...(gains.things[thing].until && { until: true as const }) })),
      ...this.passing.filter(({ thing }) => shown(thing) && !kept.has(thing)).map(({ thing, days, before: earlier, focus }) => ({ thing, days: days + earlier, focus })),
    ];
    out.lost = [...start].filter((thing) => !kept.has(thing) && shown(thing));
  }
}

function everyStep(steps: readonly Gain[]): Gain[] {
  return steps.flatMap((step) => (step.do === "choose" ? step.options.flatMap(([, inner]) => everyStep(inner)) : [step]));
}

function* variablesIn(steps: readonly Gain[]): IterableIterator<string> {
  for (const step of steps) {
    if ("name" in step) yield step.name;
    else if (step.do === "choose") for (const [, inner] of step.options) yield* variablesIn(inner);
  }
}

const variablesOf = (gains: NationGains, thing: string): string[] => gains.things[thing].gives.flatMap(([, value]) => (typeof value === "string" ? [value] : []));
