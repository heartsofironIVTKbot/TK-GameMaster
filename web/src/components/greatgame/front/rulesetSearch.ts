import type { GGRule, GGRuleGroup, GGRulePart } from "../ggRuleset.ts";

/**
 * The ruleset with its numbers, and the search over it (GGRuleset.tsx). Kept
 * apart from the page so the tests can use it (tests/ggRuleset.test.mjs).
 */

export type NumberedRule = GGRule & { n: number };
export type NumberedGroup = Omit<GGRuleGroup, "rules"> & { rules?: NumberedRule[] };
export type NumberedPart = Omit<GGRulePart, "groups"> & { groups: NumberedGroup[]; first: number | null; last: number | null };

/** Every part with its rules numbered straight through, 1 to the last. */
export function numberedParts(parts: GGRulePart[]): NumberedPart[] {
  let n = 0;
  return parts.map((part) => {
    const before = n;
    const groups = part.groups.map((group) => ({ ...group, rules: group.rules?.map((rule) => ({ ...rule, n: ++n })) }));
    return { ...part, groups, first: n > before ? before + 1 : null, last: n > before ? n : null };
  });
}

/** What is compared: lower case, without bold marks, straight quotes. */
const plain = (text: string) => text.replaceAll("**", "").replace(/[‘’]/g, "'").toLowerCase();

/** The words looked for; "rule 41" and "#41" are the number 41. */
export function searchWords(query: string): string[] {
  return plain(query)
    .replace(/\brule\s+(?=\d)/g, "")
    .replaceAll("#", "")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Only what has every word of the search. A word in a group's heading counts
 * for all of that group ("navy" shows the whole Navy group); a number finds
 * the rule with that number as well.
 */
export function searchRuleset(parts: NumberedPart[], query: string): NumberedPart[] {
  const words = searchWords(query);
  if (words.length === 0) return parts;
  return parts
    .map((part) => ({
      ...part,
      groups: part.groups.flatMap((group): NumberedGroup[] => {
        const heading = plain(group.title);
        const has = (text: string, n?: number) => {
          const all = plain(text);
          return words.every((word) => heading.includes(word) || all.includes(word) || word === String(n));
        };
        const rules = group.rules?.filter((rule) => has([rule.text, ...(rule.sub ?? [])].join(" "), rule.n));
        const points = group.points?.filter((point) => has(point));
        const boosts = group.boosts?.filter((row) => has([row.nation, row.start, row.boost ?? "none", row.total].join(" ")));
        const dates = group.dates
          ?.map((entry) => ({ ...entry, points: entry.points.filter((point) => has(`${entry.date} ${point}`)) }))
          .filter((entry) => entry.points.length > 0);
        return rules?.length || points?.length || boosts?.length || dates?.length ? [{ ...group, rules, points, boosts, dates }] : [];
      }),
    }))
    .filter((part) => part.groups.length > 0);
}

/** How many rules, points and table rows are in there. */
export function countEntries(parts: NumberedPart[]): number {
  let count = 0;
  for (const part of parts)
    for (const group of part.groups)
      count += (group.rules?.length ?? 0) + (group.points?.length ?? 0) + (group.boosts?.length ?? 0) + (group.dates?.reduce((sum, entry) => sum + entry.points.length, 0) ?? 0);
  return count;
}

/** A text in pieces: bold where the document has it, `hit` where a searched word stands. */
export function pieces(text: string, words: string[]): { text: string; bold: boolean; hit: boolean }[] {
  const out: { text: string; bold: boolean; hit: boolean }[] = [];
  const marks = words.filter((word) => word.length > 1).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("'", "['‘’]"));
  const find = marks.length > 0 ? new RegExp(`(${marks.join("|")})`, "gi") : null;
  text.split("**").forEach((run, i) => {
    // With one capturing group, split() puts the hits at the odd places.
    (find ? run.split(find) : [run]).forEach((piece, j) => {
      if (piece) out.push({ text: piece, bold: i % 2 === 1, hit: j % 2 === 1 });
    });
  });
  return out;
}
