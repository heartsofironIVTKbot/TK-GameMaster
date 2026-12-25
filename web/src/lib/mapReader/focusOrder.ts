// What the tree's picture doesn't show: focuses that only a condition keeps
// apart ("has not completed focus X"), those that have to come before others,
// and paths no single game has both of.
import { asText, Block, type Value } from "./block.ts";
import type { FocusPart } from "./focusParts.ts";
import type { FocusEntry } from "./focusTexts.ts";
import type { Demand } from "./gains.ts";
import { writeText } from "./textFormat.ts";

export interface FocusOrder {
  /** Pairs of which a nation can only do one. */
  rivals: [string, string][];
  /** The first focuses of paths that go different ways: another ideology, or
   * the opposite of what the other asks for. */
  sides: [string, string][];
  /** Focus → those it can't come after. */
  before: Record<string, string[]>;
  /** Focus → what else has to be done first: one of each group. */
  needs?: Record<string, string[][]>;
}

/** What has to be so, and what must not be, as far as it is said outright. */
interface Asked {
  yes: Set<string>;
  no: Set<string>;
}

function askedOf(rule: Block, not = false, asked: Asked = { yes: new Set(), no: new Set() }): Asked {
  for (const [raw, value] of rule.entries()) {
    const key = raw?.toLowerCase() ?? "";
    if (key === "tooltip") continue;
    if (value instanceof Block) {
      // Several inside a NOT: none of them.
      if (key === "not") {
        if (!not) askedOf(value, true, asked);
        continue;
      }
      if (/^(and|hidden_trigger|custom_trigger_tooltip)$/.test(key) && (!not || value.size === 1 || key !== "and")) {
        askedOf(value, not, asked);
        continue;
      }
      if (key === "or") {
        if (not) askedOf(value, true, asked);
        continue;
      }
    }
    const isNo = asText(value) === "no";
    (not !== isNo ? asked.no : asked.yes).add(`${key}=${isNo ? "yes" : words(value)}`);
  }
  return asked;
}

/** What a condition demands, taken apart. */
export interface Demands {
  demandsOf(id: string): Iterable<Demand>;
  demandsIn(rule: Block): Iterable<Demand>;
}

/** The focuses a condition asks for, one of each group. */
function neededIn(demands: Iterable<Demand>, source: Demands): string[][] {
  return [...demands].flatMap(([key, value, no]): string[][] => {
    if (no) return [];
    if (!(value instanceof Block)) return key === "has_completed_focus" ? [[asText(value) ?? ""]] : [];
    if (key !== "or") return [];
    const ways = [...value.entries()].filter(([name]) => name?.toLowerCase() !== "tooltip").map(([name, inner]) => {
      const one = new Block();
      one.push(name, inner);
      return neededIn(source.demandsIn(one), source);
    });
    // Unless something else would do as well.
    return ways.length > 0 && ways.every(({ length }) => length === 1) ? [ways.flat(2)] : [];
  });
}

const words = (value: Value): string => (value instanceof Block ? writeText(value).replace(/\s+/g, " ") : (asText(value) ?? ""));

export function orderOf(focuses: readonly FocusEntry[], blocks: readonly Block[], parts: readonly FocusPart[], demands: Demands): FocusOrder {
  const place = new Map(focuses.map(({ id }, at) => [id, at]));
  const asked = blocks.map((block) => askedOf(block.block("available") ?? new Block()));
  const notAfter = asked.map(({ no }, at) => new Set([...no].flatMap((what) => {
    const other = /^has_completed_focus=(.*)$/.exec(what)?.[1];
    return other !== undefined && other !== focuses[at].id && place.has(other) ? [place.get(other)!] : [];
  })));

  /** What the picture shows and what only the conditions say. */
  const needs = focuses.map((focus) => [...focus.needs]);
  const more: Record<string, string[][]> = {};
  const leadsTo = (from: number, to: number, seen = new Set<number>()): boolean => {
    if (from === to) return true;
    if (seen.has(to)) return false;
    seen.add(to);
    return needs[to].some((group) => group.length === 1 && leadsTo(from, place.get(group[0])!, seen));
  };
  const isAgainst = (one: number, other: number) => focuses[one].excludes.includes(focuses[other].id) || focuses[other].excludes.includes(focuses[one].id);
  focuses.forEach(({ id: own }, at) => {
    for (const group of neededIn(demands.demandsOf(own), demands)) {
      const known = [...new Set(group)].filter((id) => place.has(id));
      if (known.some((id) => leadsTo(place.get(id)!, at))) continue;
      // Nobody can do one that rules this one out or that comes after it.
      const able = known.filter((id) => !isAgainst(place.get(id)!, at) && !leadsTo(at, place.get(id)!));
      if (able.length === 0) continue;
      needs[at].push(able);
      (more[focuses[at].id] ??= []).push(able);
    }
  });

  /** A focus and all that surely comes before it. */
  const known = new Map<number, Set<number>>();
  const upTo = (at: number): Set<number> => {
    const before = known.get(at);
    if (before) return before;
    const all = new Set([at]);
    known.set(at, all);
    for (const group of needs[at]) if (group.length === 1) for (const one of upTo(place.get(group[0])!)) all.add(one);
    return all;
  };

  const rivals = new Map<string, [string, string]>();
  const before: Record<string, string[]> = {};
  notAfter.forEach((others, at) => {
    for (const other of others) {
      // This one comes first; if the other can't come after what leads here,
      // there is no order that works.
      if ([...upTo(at)].some((one) => notAfter[other].has(one))) {
        const pair = [Math.min(at, other), Math.max(at, other)].map((one) => focuses[one].id) as [string, string];
        rivals.set(pair.join(), pair);
      } else (before[focuses[at].id] ??= []).push(focuses[other].id);
    }
  });

  /** All that can come before a focus, by whichever way. */
  const above = (at: number): Set<number> => {
    const all = new Set([at]);
    for (const one of all) for (const id of needs[one].flat()) all.add(place.get(id)!);
    return all;
  };

  const sides: FocusOrder["sides"] = [];
  const isOpposite = (a: Asked, b: Asked) => [...a.yes].some((what) => b.no.has(what)) || [...a.no].some((what) => b.yes.has(what));
  for (const { paths } of parts) {
    /** Whom a path is for; while that is open, whom the paths inside are for. */
    const familiesOf = (at: number) => {
      const end = paths.findIndex(({ level }, index) => index > at && level <= paths[at].level);
      const own = paths[at].ideology;
      return new Set(own ? [own] : paths.slice(at + 1, end < 0 ? undefined : end).flatMap(({ ideology }) => ideology ?? []));
    };
    paths.forEach((path, at) => {
      for (let to = at + 1; to < paths.length && paths[to].level >= path.level; to += 1) {
        if (paths[to].level > path.level) continue;
        const [one, two] = [path.focuses[0], paths[to].focuses[0]];
        const [ours, theirs] = [familiesOf(at), familiesOf(to)];
        const differ = ours.size > 0 && theirs.size > 0 && ![...ours].some((family) => theirs.has(family));
        // What one can grow out of is not against it.
        if (above(one).has(two) || above(two).has(one)) continue;
        if (differ || isOpposite(asked[one], asked[two])) sides.push([focuses[one].id, focuses[two].id]);
      }
    });
  }
  return { rivals: [...rivals.values()], sides, before, ...(Object.keys(more).length > 0 && { needs: more }) };
}
