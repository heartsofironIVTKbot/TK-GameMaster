// Two paths next to each other: which there are to choose from, which numbers
// to show, in what order, and which side has the better one.
import type { PartKind } from "../mapReader/focusParts.ts";
import { formatNumber } from "../mapReader/numbers.ts";
import { dateOf, dayOf, type Change, type DangerKind, type Outcome, type Said, type SayGroup, type Stat, type StatGroup } from "./addUp.ts";
import type { Picked, Picker } from "./pick.ts";
import { focusesIn, SECTION_NAMES } from "./sections.ts";
import type { FocusEntry, FocusPart } from "./types.ts";

/** What one side shows: a path of the list, a whole section, the player's
 * own focuses, or nothing. */
export type Choice = `${PartKind}` | `${PartKind}/${number}` | "own" | "";

export interface ChoiceGroup {
  name: string;
  choices: { value: Choice; name: string; level: number }[];
}

export function choicesOf(parts: readonly FocusPart[]): ChoiceGroup[] {
  return parts.map(({ kind, paths }) => ({
    name: SECTION_NAMES[kind],
    choices: [
      ...paths.map(({ name, level }, index) => ({ value: `${kind}/${index}` as Choice, name, level })),
      { value: kind, name: paths.length > 0 ? `All of ${SECTION_NAMES[kind].toLowerCase()} that fits together` : SECTION_NAMES[kind], level: 0 },
    ],
  }));
}

/** The two someone most likely wants first: the path they are looking at and
 * the one it rules out, or else the first two ways to go in politics. */
export function firstChoices(parts: readonly FocusPart[], looking: { kind: PartKind; path?: number } | null): [Choice, Choice] {
  const part = parts.find(({ kind, paths }) => (looking ? kind === looking.kind : kind === "politics") && paths.length > 1) ?? parts.find(({ paths }) => paths.length > 1);
  if (!part) return [parts[0]?.kind ?? "", parts[1]?.kind ?? ""];
  const { kind, paths } = part;
  const at = looking?.kind === kind ? (looking.path ?? 0) : 0;
  const { level } = paths[at];
  // Next to it means in the same path, on the same level.
  let from = at;
  while (from > 0 && paths[from - 1].level >= level) from -= 1;
  let to = at + 1;
  while (to < paths.length && paths[to].level >= level) to += 1;
  const beside = [...paths.keys()].slice(from, to).filter((index) => index !== at && paths[index].level === level);
  const other = beside.find((index) => index > at) ?? beside.at(-1);
  return [`${kind}/${at}`, other === undefined ? kind : `${kind}/${other}`];
}

/** The focuses of a choice, with everything they need. */
export function pickedBy(choice: Choice, own: ReadonlySet<string>, preferred: readonly string[], { parts, focuses }: { parts: readonly FocusPart[]; focuses: readonly FocusEntry[] }, picker: Picker): Picked {
  if (choice === "") return { focuses: [], forks: [] };
  const [kind, path] = choice.split("/");
  const ids = choice === "own" ? own : focusesIn(parts, { kind: kind as PartKind, ...(path && { path: Number(path) }) }).map((at) => focuses[at].id);
  return picker.possible(picker.withNeeds(ids), new Set(preferred));
}

// ─── Numbers ────────────────────────────────────────────────────────────────

/** What most people ask first, in this order. */
const HEADLINES = [
  "once:building industrial_complex", "once:building arms_factory", "once:building dockyard", "once:building_slots",
  "modifier:industrial_capacity_factory", "modifier:production_speed_buildings_factor", "modifier:consumer_goods_factor", "modifier:consumer_goods_expected_value",
  "modifier:stability_factor", "modifier:war_support_factor", "once:add_political_power", "modifier:political_power_factor", "modifier:political_power_gain",
  "once:add_research_slot", "modifier:research_speed_factor", "modifier:conscription", "modifier:conscription_factor", "once:add_manpower",
  "modifier:army_attack_factor", "modifier:army_defence_factor", "modifier:army_org_factor", "modifier:army_core_attack_factor", "modifier:army_core_defence_factor",
];

export const STAT_GROUPS: readonly [StatGroup, string][] = [
  ["economy", "Economy"], ["buildings", "Buildings"], ["politics", "Politics"], ["research", "Research"], ["army", "Army"], ["navy", "Navy"], ["air", "Air"],
  ["stock", "Equipment"], ["diplomacy", "Diplomacy"], ["occupation", "Occupied land"], ["spies", "Spies"], ["other", "Other"],
];

export const SAY_GROUPS: readonly [SayGroup, string][] = [
  ["war", "War"], ["land", "Land, cores and claims"], ["words", "In the mod's own words"], ["politics", "Politics"], ["units", "Divisions and ships"], ["equipment", "Equipment"],
  ["research", "Research"], ["people", "Leaders and advisors"], ["companies", "Companies"], ["states", "States"], ["diplomacy", "Diplomacy"],
  ["decisions", "Decisions"], ["spies", "Spies"], ["events", "Events"], ["abroad", "Other countries"],
];

export interface Row {
  /** Its place in `stats`. */
  at: number;
  stat: Stat;
  /** One per side; undefined where nothing changes. */
  sides: (Change | undefined)[];
  /** The side with the better one, where that can be said. */
  better: number | null;
  same: boolean;
}

export interface Rows {
  headlines: Row[];
  groups: { group: StatGroup; name: string; rows: Row[] }[];
}

/** Too small to be more than the way computers count. */
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export function rowsOf(stats: readonly Stat[], outcomes: readonly Outcome[]): Rows {
  const used = new Set(outcomes.flatMap((outcome) => [...outcome.stats.keys()]));
  const rows = [...used].sort((a, b) => a - b).map((at): Row => {
    const sides = outcomes.map((outcome) => outcome.stats.get(at));
    const [one, two] = [sides[0]?.total ?? 0, sides[1]?.total ?? 0];
    const way = /[+-]/.exec(stats[at].format ?? "")?.[0];
    const same = near(one, two) && near(sides[0]?.passing ?? 0, sides[1]?.passing ?? 0);
    const better = outcomes.length < 2 || !way || near(one, two) ? null : one > two === (way === "+") ? 0 : 1;
    return { at, stat: stats[at], sides, better, same };
  });
  const headlines = HEADLINES.flatMap((id) => rows.filter(({ stat }) => stat.id === id));
  const top = new Set(headlines);
  return {
    headlines,
    groups: STAT_GROUPS.map(([group, name]) => ({ group, name, rows: rows.filter((row) => row.stat.group === group && !top.has(row)) })).filter((one) => one.rows.length > 0),
  };
}

/** A number as the game writes it; "Yes" for what is there or not. */
export function amountText(amount: number, { format }: Stat): string {
  if (format) return formatNumber(near(amount, 0) ? 0 : amount, format);
  return amount > 0 ? "§GYes§!" : amount < 0 ? "§RNo longer§!" : "No";
}

/** What is quoted, by subject. Of what both sides do only when `all`. */
export function saidOf(outcomes: readonly Outcome[], all: boolean): { group: SayGroup; name: string; sides: Said[][] }[] {
  const [one, two] = outcomes.map(({ focuses }) => new Set(focuses.map(({ id }) => id)));
  const kept = outcomes.map(({ said }) => said.filter(({ focus, maybe }) => !maybe && (all || !two || !(one.has(focus) && two.has(focus)))));
  return SAY_GROUPS.map(([group, name]) => ({ group, name, sides: kept.map((said) => said.filter((one) => one.group === group)) })).filter(({ sides }) => sides.some(({ length }) => length > 0));
}

// ─── Time ───────────────────────────────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "18 October 1940": `days` after the nation's start. */
export function dateAfter(start: string | null, days: number): string | null {
  if (!start) return null;
  const { year, month, day } = dateOf(dayOf(start) + days);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const many = (count: number, one: string) => `${count.toLocaleString("en")} ${one}${count === 1 ? "" : "s"}`;

/** "4 years and 9 months"; days alone while that is short. */
export function spanOf(days: number): string {
  if (days < 60) return many(days, "day");
  const months = Math.round(days / (365 / 12));
  const [years, rest] = [Math.floor(months / 12), months % 12];
  return [years > 0 && many(years, "year"), rest > 0 && many(rest, "month")].filter(Boolean).join(" and ");
}

// ─── Dangers ────────────────────────────────────────────────────────────────

/** The worst first. A war of one's own making comes last. */
export const DANGERS: Record<DangerKind, { rank: number; sure: (who?: string) => string; maybe: (who?: string) => string }> = {
  annexed: { rank: 0, sure: (who = "another country") => `Your country is annexed by ${who}`, maybe: (who = "another country") => `Your country can be annexed by ${who}` },
  civilWar: { rank: 1, sure: () => "Starts a civil war", maybe: () => "Can start a civil war" },
  puppet: { rank: 2, sure: (who = "another country") => `You become a puppet of ${who}`, maybe: (who = "another country") => `You can become a puppet of ${who}` },
  attacked: { rank: 3, sure: (who = "Another country") => `${who} turns against you`, maybe: (who = "Another country") => `${who} can attack you` },
  land: { rank: 4, sure: (who) => `You lose land${who ? `: ${who}` : ""}`, maybe: (who) => `You can lose land${who ? `: ${who}` : ""}` },
  warning: { rank: 5, sure: (who = "") => who, maybe: (who = "") => who },
  war: { rank: 6, sure: (who) => `Puts you at war${who ? ` with ${who}` : ""}`, maybe: (who) => `Can lead to war${who ? ` with ${who}` : ""}` },
};

export interface DangerLine {
  text: string;
  /** Serious enough to stand out. */
  grave: boolean;
  /** Focus → the event or decision it comes through. */
  from: { focus: string; through?: string }[];
}

/** Each danger once, with every focus that brings it. */
export function dangersOf({ dangers }: Outcome): DangerLine[] {
  const lines = new Map<string, DangerLine & { rank: number }>();
  const torn = dangers.some(({ danger }) => danger.what === "civilWar");
  for (const { focus, danger } of dangers) {
    const { rank, sure, maybe } = DANGERS[danger.what];
    const text = danger.sure ? sure(danger.who) : maybe(danger.who);
    const line = lines.get(text) ?? { text, rank, grave: danger.what !== "war" && !(danger.what === "warning" && torn), from: [] };
    if (!line.from.some((one) => one.focus === focus)) line.from.push({ focus, ...(danger.through && { through: danger.through }) });
    lines.set(text, line);
  }
  return [...lines.values()].sort((a, b) => a.rank - b.rank).map(({ text, grave, from }) => ({ text, grave, from }));
}
