// What an update of a mod changes, worked out by GameMaster itself: which
// nations, in which way, and whether it is so much that its owner should look.
import type { CustomMap } from "../mapReader/customMap.ts";
import type { MapFocuses, NationFocuses } from "../mapReader/focusTexts.ts";
import { suggestNations } from "../customMaps/finishMap.ts";
import { MAX_NEWS, without } from "./libraryTypes.ts";
import { compareMaps, describeChanges, type FieldChange, type MapChanges } from "./mapChanges.ts";

/** In the order they are shown. */
export const TOPICS = ["nation", "statistics", "ideas", "trees", "map"] as const;
export type Topic = (typeof TOPICS)[number];

export interface NationNews {
  tag: string;
  name: string;
  /** Set when the nation wasn't there before, or isn't any more. */
  is?: "new" | "gone";
  topics: Topic[];
  /** In words, one line per change. */
  lines: string[];
}

export interface ModNews {
  nations: NationNews[];
  /** All of it in a few lines. Empty: nothing the site shows is different. */
  lines: string[];
  /** Why the owner should look at it first. */
  big: string[];
}

/** Focus → a short number for everything about it, to tell changed ones. */
export type TreeMarks = Record<string, Record<string, string>>;

const NATION_FIELDS = new Set(["Name", "Leader", "Ruling party", "Party support", "Portrait", "Flag", "Color"]);
const topicOf = (field: string): Topic =>
  NATION_FIELDS.has(field) ? "nation" : field === "Stability" || field === "War support" ? "statistics" : field.startsWith("Spirit ") ? "ideas" : "map";

/** More than this many states changing hands is no small update. */
const MANY_STATES = 25;
/** Of one of the strongest nations, these are noticed by everyone. */
const FACE = new Set(["Name", "Leader", "Flag"]);

/** Two halves of 32 bits: enough to tell two versions of a focus apart. */
function markOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** Where a focus stands doesn't count: one new focus can move them all. */
export const marksOf = (nations: MapFocuses["nations"]): TreeMarks =>
  Object.fromEntries(
    Object.entries(nations).map(([tag, tree]: [string, NationFocuses]) => [
      tag, Object.fromEntries(tree.focuses.map((focus) => [focus.id, markOf(JSON.stringify(without(focus, "x", "y")))])),
    ]),
  );

const count = (amount: number, one: string, many: string) => `${amount.toLocaleString("en")} ${amount === 1 ? one : many}`;
const some = (list: readonly string[]) => (list.length > 5 ? `${list.slice(0, 5).join(", ")} and ${list.length - 5} more` : list.join(", "));

function inWords({ field, before, after }: FieldChange): string {
  if (field.startsWith("Spirit ")) return `${field}: ${after || before}`;
  if (field === "Portrait" || field === "Flag" || field === "Color") return `New ${field.toLowerCase()}`;
  return `${field}: ${before} → ${after}`;
}

/** `trees`: before and after, or null when they weren't touched. `redrawn`:
 * pictures that look different under the same name. */
export function makeNews(before: CustomMap, after: CustomMap, trees: [TreeMarks, TreeMarks] | null, redrawn: ReadonlySet<string> = new Set()): ModNews {
  const changes = compareMaps(before, after, redrawn);
  const rows = new Map<string, NationNews>();
  const row = (tag: string) => {
    let found = rows.get(tag);
    if (!found) rows.set(tag, (found = { tag, name: (after.nations[tag] ?? before.nations[tag])?.name ?? tag, topics: [], lines: [] }));
    return found;
  };
  const note = (tag: string, topic: Topic, line?: string) => {
    const nation = row(tag);
    if (!nation.topics.includes(topic)) nation.topics.push(topic);
    if (line) nation.lines.push(line);
  };
  for (const { tag } of changes.newNations) Object.assign(row(tag), { is: "new" });
  for (const { tag } of changes.goneNations) Object.assign(row(tag), { is: "gone" });
  for (const { tag, changes: fields } of changes.nations) for (const field of fields) note(tag, topicOf(field.field), inWords(field));
  for (const { tag, gained, lost } of landOf(changes)) {
    note(tag, "map", [gained.length > 0 && `Gets ${some(gained)}`, lost.length > 0 && `Loses ${some(lost)}`].filter(Boolean).join(". "));
  }

  const lists = { fresh: [] as string[], other: [] as string[], gone: [] as string[], whole: [] as string[] };
  for (const tag of trees ? Object.keys(trees[1]) : []) {
    if (!after.nations[tag]) continue;
    const [old = {}, now] = [trees![0][tag], trees![1][tag]];
    const ids = Object.keys(now);
    const fresh = ids.filter((id) => !(id in old)).length;
    const other = ids.filter((id) => id in old && old[id] !== now[id]).length;
    const gone = Object.keys(old).filter((id) => !(id in now)).length;
    if (fresh + other + gone === 0) continue;
    const { name } = row(tag);
    const words = [fresh > 0 && count(fresh, "new focus", "new focuses"), other > 0 && count(other, "focus changed", "focuses changed"), gone > 0 && count(gone, "focus is gone", "focuses are gone")];
    note(tag, "trees", words.filter(Boolean).join(", "));
    // A nation that got a tree of its own instead of the one it shared.
    if (fresh > 0 && ids.length === fresh) lists.whole.push(`${name} (${fresh})`);
    else if (fresh > 0) lists.fresh.push(`${name} (${fresh})`);
    if (other > 0) lists.other.push(`${name} (${other})`);
    if (gone > 0 && ids.length !== fresh) lists.gone.push(`${name} (${gone})`);
  }
  const about = (text: string, list: string[]) => (list.length > 0 ? [`${text}: ${some(list)}`] : []);
  const lines = [
    ...describeChanges(changes),
    ...about("Whole new focus trees", lists.whole), ...about("New focuses", lists.fresh), ...about("Changed focuses", lists.other), ...about("Focuses gone", lists.gone),
  ];

  const majors = new Set(suggestNations(before).flatMap(({ tag, major }) => (major ? [tag] : [])));
  const big = [
    ...(changes.goneNations.length > 0 ? [`${count(changes.goneNations.length, "nation disappears", "nations disappear")}: ${some(changes.goneNations.map(({ name }) => name))}.`] : []),
    ...(changes.states.length + changes.goneStates.length > MANY_STATES ? [`${changes.states.length + changes.goneStates.length} states change owner or disappear.`] : []),
    ...changes.nations.flatMap(({ tag, name, changes: fields }) => {
      const face = majors.has(tag) ? fields.filter(({ field }) => FACE.has(field)).map(({ field }) => field.toLowerCase()) : [];
      return face.length > 0 ? [`${name}, one of the strongest nations, gets a new ${face.join(" and ")}.`] : [];
    }),
  ];
  const order = (nation: NationNews) => (nation.is ? 0 : 1);
  return {
    nations: [...rows.values()].sort((a, b) => order(a) - order(b) || b.topics.length - a.topics.length || a.name.localeCompare(b.name))
      .map((nation) => ({ ...nation, topics: TOPICS.filter((topic) => nation.topics.includes(topic)) })),
    lines: lines.slice(0, MAX_NEWS),
    big: big.length > 5 ? [...big.slice(0, 4), `And ${big.length - 4} more changes like that.`] : big,
  };
}

/** Who got and who lost which states. */
function landOf({ states, newStates }: MapChanges): { tag: string; gained: string[]; lost: string[] }[] {
  const land = new Map<string, { gained: string[]; lost: string[] }>();
  const add = (tag: string | null, side: "gained" | "lost", name: string) => {
    if (!tag) return;
    if (!land.has(tag)) land.set(tag, { gained: [], lost: [] });
    land.get(tag)![side].push(name);
  };
  for (const { name, from, to } of states) {
    add(from, "lost", name);
    add(to, "gained", name);
  }
  for (const { name, to } of newStates) add(to, "gained", name);
  return [...land].map(([tag, sides]) => ({ tag, ...sides }));
}
