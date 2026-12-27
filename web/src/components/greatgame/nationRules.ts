import { numberedParts } from "./front/rulesetSearch.ts";
import { GG_RULESET } from "./ggRuleset.ts";

/**
 * What the ruleset says about one nation, for the nation drawer on the map:
 * its factory boost and every rule or draft point about it. All of it is read
 * from the ruleset itself (ggRuleset.ts), so the two can't disagree.
 */

export interface NationBoost {
  /** What the nation gets on top ("7 civs 4 mils"); null: it's on the list, without a boost. */
  boost: string | null;
  start: string;
  total: string;
}

export interface NationRule {
  /** The rule's number in the ruleset; null for a draft point (those have none). */
  n: number | null;
  /** `**word**` is bold. */
  text: string;
}

export interface NationRules {
  boost: NationBoost | null;
  rules: NationRule[];
}

/**
 * Sentences that are about more nations than the one whose heading they stand
 * under (or stand under none): a piece of the sentence, and the nations' tags.
 */
export const MENTIONS: { has: string; tags: string[] }[] = [
  { has: "Austria can only be chosen by", tags: ["AUS", "GER"] },
  { has: "Manchuria can only be chosen by", tags: ["MAN", "JAP"] },
  { has: "Yugoslavia can only be chosen by", tags: ["YUG", "ITA"] },
  { has: "annexing Manchukuo and Mengkukuo", tags: ["JAP", "MAN", "MEN"] },
  { has: "Sudetenland and annexation", tags: ["CZE", "ENG", "FRA"] },
  { has: "Allowed to declare on **Yugo**", tags: ["YUG"] },
  { has: "**Ethiopian** Exile", tags: ["ETH"] },
  { has: "Allowed to declare on China", tags: ["CHI"] },
];

/** A heading's own rules read "Must be allowed to…": for the other nations it has to say whose rule it is. */
const NAMES: Record<string, string> = { GER: "Germany", ITA: "Italy", JAP: "Japan" };

const groups = numberedParts(GG_RULESET).flatMap((part) => part.groups);

export function nationRules(tag: string): NationRules {
  const row = groups.flatMap((group) => group.boosts ?? []).find((entry) => entry.flag === tag);
  const rules: NationRule[] = [];
  const mentioned = (text: string) => MENTIONS.some((entry) => entry.tags.includes(tag) && text.includes(entry.has));
  for (const group of groups) {
    for (const text of group.points ?? []) if (mentioned(text)) rules.push({ n: null, text });
    for (const rule of group.rules ?? []) {
      if (group.flag === tag) rules.push({ n: rule.n, text: rule.text });
      else if (mentioned(rule.text)) rules.push({ n: rule.n, text: group.flag && NAMES[group.flag] ? `**${NAMES[group.flag]}:** ${rule.text}` : rule.text });
    }
  }
  return { boost: row ? { boost: row.boost, start: row.start, total: row.total } : null, rules };
}

/** "29 civs – 23 mils" as "29 civs and 23 mils". */
export function factories(text: string): string {
  return text.replace(/\s*[–-]\s*/g, " and ");
}

/** "7 civs 4 mils" as "+7 civs, +4 mils". */
export function boostText(boost: string): string {
  return boost.replace(/(\d+) (\w+)/g, "+$1 $2").replace(/ \+/g, ", +");
}
