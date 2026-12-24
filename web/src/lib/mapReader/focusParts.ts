// Sorts a focus tree the way players talk about it: the army, navy, air and
// economy trees, foreign policy, and politics with the paths a nation has to
// choose between. No mod says this, so it is worked out: from the search
// filters, from what the rewards are about, from what hangs together, and,
// for the ideology of a path, from who the script puts in power.
import { asText, Block } from "./block.ts";
import type { Definitions, Ideology } from "./definitions.ts";
import type { FocusEntry, FocusShortcut } from "./focusTexts.ts";
import { withoutIcons } from "./sprites.ts";

export type Family = Ideology["family"];
export type PartKind = "politics" | "economy" | "army" | "navy" | "air" | "foreign" | "special";

/** One way through a choice: everything that can only be reached this way. */
export interface FocusPath {
  name: string;
  /** Whom it brings or keeps in power, when that is clear. */
  ideology?: Family;
  /** 0, or 1 and more inside the path above it. */
  level: number;
  /** Places in the tree's list of focuses, the one it begins with first. */
  focuses: number[];
}

/** One tree within the tree. */
export interface FocusPart {
  kind: PartKind;
  /** Places in the tree's list of focuses. */
  focuses: number[];
  paths: FocusPath[];
}

/** How much a focus is about each ideology's rule. */
export type Leaning = Partial<Record<Family, number>>;

// ─── Ideologies ─────────────────────────────────────────────────────────────

/** Blocks that still speak about the nation itself. */
const SAME_NATION = /^(if|else|else_if|hidden_effect|random_list|root|and|\d+)$/;

const bare = (text: string) => withoutIcons(text.replace(/§./g, ""));

/** Who comes to power, whose support grows, and who has to rule already. */
export function leaningOf(focus: Block, effects: FocusEntry["effects"], { ideologies, loc }: Pick<Definitions, "ideologies" | "loc">): Leaning {
  const leaning: Leaning = {};
  const add = (ideology: string | undefined, weight: number) => {
    const family = ideology === undefined ? undefined : ideologies.get(ideology)?.family;
    if (family) leaning[family] = (leaning[family] ?? 0) + weight;
  };
  const rewards = (block: Block) => {
    for (const [raw, value] of block.entries()) {
      if (!(value instanceof Block)) continue;
      const key = raw?.toLowerCase() ?? "";
      if (key === "set_politics") add(value.text("ruling_party"), 8);
      else if (key === "add_popularity") {
        const more = value.number("popularity");
        if (more === undefined || more > 0) add(value.text("ideology"), 2);
      } else if (SAME_NATION.test(key)) rewards(value);
    }
  };
  const asked = (block: Block, weight: number) => {
    for (const [raw, value] of block.entries()) {
      const key = raw?.toLowerCase() ?? "";
      if (key === "has_government") add(asText(value), weight);
      else if (value instanceof Block && key === "or") asked(value, weight / Math.max(1, value.size));
      else if (value instanceof Block && SAME_NATION.test(key)) asked(value, weight);
    }
  };
  for (const part of ["completion_reward", "completion_reward_joint_originator", "select_effect"]) rewards(focus.block(part) ?? new Block());
  for (const part of ["available", "allow_branch"]) asked(focus.block(part) ?? new Block(), 4);
  // Spirits and advisors say it in their own words.
  const lines = effects.map(({ text }) => bare(text));
  for (const ideology of ideologies.keys()) {
    const words = loc.get(`${ideology}_drift`);
    if (words && lines.some((line) => line.includes(bare(words)) && /\+/.test(line))) add(ideology, 2);
  }
  return leaning;
}

// ─── What a focus is about ──────────────────────────────────────────────────

type Subject = Exclude<PartKind, "special">;
const SUBJECTS: readonly Subject[] = ["politics", "economy", "army", "navy", "air", "foreign"];
type Scores = Record<Subject, number>;

const BY_FILTER: Record<string, Partial<Scores>> = {
  ARMY_XP: { army: 3 }, NAVY_XP: { navy: 3 }, AIR_XP: { air: 3 },
  MILITARY_IMPROVEMENT: { army: 1.5 }, MILITARY_EQUIPMENT: { army: 1.5 }, MILITARY_CHARACTER: { army: 1 }, MANPOWER: { army: 0.5 },
  // Also on every focus with a building slot in it.
  INDUSTRY: { economy: 1.7 }, INDUSTRIAL: { economy: 1.7 }, RESOURCES: { economy: 1.5 }, INTERNATIONAL_TRADE: { economy: 1 },
  STEEL: { economy: 1 }, OIL: { economy: 1 }, ALUMINIUM: { economy: 1 }, RUBBER: { economy: 1 }, TUNGSTEN: { economy: 1 }, CHROMIUM: { economy: 1 },
  POLITICAL: { politics: 2.5 }, STABILITY: { politics: 0.8 }, WAR_SUPPORT: { politics: 0.4 }, POLITICAL_CHARACTER: { politics: 2 },
  INTERNAL_AFFAIRS: { politics: 1.5 }, PROPAGANDA: { politics: 1 },
  ANNEXATION: { foreign: 2.5 }, ALLIANCE: { foreign: 2.5 },
};
/** Filters every nation has that say nothing about the subject. */
const EVERYWHERE = new Set(["RESEARCH", "HISTORICAL", "ESPIONAGE", "COMPLETED_BY_EVENT", "SPECIAL_PROJECTS", "MILITARY_RESEARCH", "MILITARY_MANPOWER"]);
const kindOfFilter = (id: string) => id.replace(/^FOCUS_FILTER_/, "");

/** Words of the rewards and of the name. The first that fits a line counts:
 * a dockyard is about ships before it is about building. */
const BY_WORDS: readonly [Subject, RegExp][] = [
  ["navy", /\b(naval|navy|dockyards?|ships?|shipyards?|shipbuilding|fleets?|convoys?|submarines?|destroyers?|cruisers?|battleships?|carriers?|admirals?|torpedo(es)?|harbou?rs?|sea lanes?|screens?|minesweeping|kriegsmarine)\b/i],
  ["air", /\b(air|aircraft|air ?planes?|airfields?|airframes?|planes?|fighters?|bombers?|bombing|cas|luftwaffe|flights?|flying|pilots?|aces?|avia\w*|aero\w*|aerial|anti-air|flak|wings?|rotorcrafts?|jets?)\b/i],
  ["army", /\b(army|armies|divisions?|infantry|tanks?|armou?r(ed)?|artillery|motorized|mechanized|cavalry|soldiers?|troops?|generals?|field marshals?|forts?|bunkers?|entrenchment|planning|supply|manpower|recruitable|conscription|training time|land|special forces|mountaineers?|marines?|paratroopers?|doctrines?|breakthrough|military)\b/i],
  ["foreign", /\b(war ?goals?|annex\w*|puppets?|factions?|non-aggression|guarantees?|claims?|cores?|opinion|declares? war|alliance|pact|subject|autonomy|volunteers?|influence|leanings|embargo|sanctions?|coerce|war with|independence|becomes free|every other country)\b/i],
  ["politics", /\b(political|stability|war support|ruling|party|parties|leader|elections?|laws?|government|popularity|ideolog\w*|civil war|constitution|parliament|king|monarch\w*|regen(t|cy)|coup|purges?|(communism|fascism|democracy|unaligned|non-aligned)( support)?)\b/i],
  ["economy", /\b(factor(y|ies)|construction|production|consumer|infrastructure|resources?|steel|oil|aluminium|rubber|tungsten|chromium|coal|industr\w*|econom\w*|building slots?|refiner(y|ies)|reactors?|trade|bank\w*|railways?|agricultur\w*)\b/i],
];
const OUTWARD = /\bwar goal against\b|^embargo\b|\bleanings\b|\bbecomes free\b|\bbecomes a (puppet|subject)\b/i;
/** What a mod's own button says about the focus it goes to. */
const BY_BUTTON: readonly [Subject, RegExp][] = [
  ["politics", /^politic/i], ["navy", /navy|naval|fleet/i], ["air", /\bair/i], ["army", /army|military|armed forces|fortification/i], ["economy", /econom|industr/i], ["foreign", /diploma|foreign/i],
];
const subjectOf = (text: string) => BY_WORDS.find(([, words]) => words.test(text))?.[0];

function scoresOf(focus: FocusEntry): Scores {
  const scores: Scores = { politics: 0, economy: 0, army: 0, navy: 0, air: 0, foreign: 0 };
  for (const filter of focus.filters) {
    for (const [subject, weight] of Object.entries(BY_FILTER[kindOfFilter(filter)] ?? {})) scores[subject as Subject] += weight;
  }
  const named = subjectOf(focus.name);
  if (named) scores[named] += 2;
  // Going for another country is what such a focus is for, whatever else it gives.
  if (focus.effects.some(({ text }) => OUTWARD.test(bare(text)))) scores.foreign += 3;
  // Factories come with nearly everything; the rest says what they are for.
  const bonus = focus.effects.map(({ text }) => bare(text)).filter((text) => /research/i.test(text)).map(subjectOf);
  if ([named, ...bonus].some((subject) => subject === "army" || subject === "navy" || subject === "air")) scores.economy /= 2;
  // Amounts and bonuses, not the conditions in between. Together they weigh
  // as much as one good filter, however long the list.
  const lines = focus.effects.filter(({ text }) => /£|\d/.test(text)).map(({ text }) => subjectOf(bare(text))).filter((subject) => subject !== undefined);
  for (const subject of lines) scores[subject] += 3 / Math.max(3, lines.length);
  return scores;
}

// ─── What hangs together ────────────────────────────────────────────────────

/** A tree whose focuses know their places in the list. */
class Graph {
  readonly focuses: readonly FocusEntry[];
  readonly place: ReadonlyMap<string, number>;
  /** Before and after each focus. */
  readonly next: number[][];
  private readonly through = new Map<number, number[]>();

  constructor(focuses: readonly FocusEntry[]) {
    this.focuses = focuses;
    this.place = new Map(focuses.map(({ id }, at) => [id, at]));
    this.next = focuses.map(() => []);
    focuses.forEach(({ needs }, at) => {
      for (const before of new Set(needs.flat().map((id) => this.place.get(id)!))) {
        this.next[at].push(before);
        this.next[before].push(at);
      }
    });
  }

  /** Everything that can only be reached through a focus, itself first. */
  reachedThrough(root: number): number[] {
    const before = this.through.get(root);
    if (before) return before;
    const known = new Map<number, boolean>([[root, true]]);
    const only = (at: number): boolean => {
      const answer = known.get(at);
      if (answer !== undefined) return answer;
      // For mods whose focuses need each other in a circle.
      known.set(at, false);
      const found = this.focuses[at].needs.some((group) => group.every((id) => only(this.place.get(id)!)));
      known.set(at, found);
      return found;
    };
    const all = [root, ...[...this.focuses.keys()].filter((at) => at !== root && only(at))];
    this.through.set(root, all);
    return all;
  }

  /** The pieces that hang together among those `same` says belong together. */
  *pieces(among: Iterable<number>, same: (a: number, b: number) => boolean): IterableIterator<number[]> {
    const left = new Set(among);
    for (const start of left) {
      left.delete(start);
      const piece = [start];
      for (const at of piece) for (const other of this.next[at]) if (left.has(other) && same(start, other)) {
        left.delete(other);
        piece.push(other);
      }
      yield piece;
    }
  }
}

/** Each focus takes its subject partly from its neighbors: a research bonus
 * in the middle of the tank branch belongs to the army. */
function subjectsOf(graph: Graph, buttons: ReadonlyMap<number, string>): { subjects: Subject[]; also: (Subject | undefined)[] } {
  const { focuses, next } = graph;
  const own = focuses.map(scoresOf);
  for (const [at, name] of buttons) {
    const said = BY_BUTTON.find(([, words]) => words.test(name))?.[0];
    if (said) own[at][said] += 8;
  }
  let scores = own;
  for (let round = 0; round < 12; round++) {
    scores = own.map((mine, at) => {
      const sum = { ...mine };
      for (const other of next[at]) for (const subject of SUBJECTS) sum[subject] += (0.75 * scores[other][subject]) / next[at].length;
      return sum;
    });
  }
  const subjects = scores.map((mine) => SUBJECTS.reduce((most, subject) => (mine[subject] > mine[most] ? subject : most)));
  // A few in the middle of something else are part of it.
  for (let round = 0; round < 3; round++) {
    for (const island of [...graph.pieces(focuses.keys(), (a, b) => subjects[a] === subjects[b])]) {
      if (island.length >= 4) continue;
      // Unless they are plainly about something else.
      if (island.length > 1 && island.every((at) => own[at][subjects[at]] >= 4)) continue;
      const around = countOf(island.flatMap((at) => next[at].map((other) => subjects[other])).filter((subject) => subject !== subjects[island[0]]));
      if (around[0]) for (const at of island) subjects[at] = around[0][0];
    }
  }
  // Politics that is as much about something else, such as the New Deal, is
  // looked for there too.
  const also = scores.map((mine, at) => {
    if (subjects[at] !== "politics") return undefined;
    const second = SUBJECTS.slice(1).reduce((most, subject) => (mine[subject] > mine[most] ? subject : most));
    return own[at][second] >= ALSO.own && mine[second] >= mine.politics * ALSO.share ? second : undefined;
  });
  for (const piece of graph.pieces(also.keys(), (a, b) => also[a] !== undefined && also[a] === also[b])) {
    if (piece.length < ALSO.size) for (const at of piece) also[at] = undefined;
  }
  return { subjects, also };
}
/** What a political focus needs to be in a second section: signs of its own,
 * nearly as many around it as for politics, and company. */
const ALSO = { own: 1.5, share: 0.55, size: 4 };

/** The most common first. */
function countOf<T>(items: Iterable<T>): [T, number][] {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

// ─── The paths ──────────────────────────────────────────────────────────────

/** A choice is worth a name of its own when its biggest side has this many
 * focuses, and shows its sides that have this many. */
const CHOICE = { biggest: 10, side: 4 };
/** The same for what only its ideology sets apart. */
const TURN = { size: 7, weight: 3 };
/** This much of what says so has to agree; in doubt no ideology is named. */
const CLEAR = 0.7;
/** This much of a path says what the path is. */
const MOST = 0.75;

/** Of a group: whom it is for, how much says so, and how clear that is. A
 * focus the rest hangs below counts for more than one at the very end. */
function rulerOf(graph: Graph, leanings: readonly Leaning[], among: readonly number[]): { family?: Family; weight: number; share: number } {
  const sum = new Map<Family, number>();
  let all = 0;
  for (const at of among) {
    for (const [family, plain] of Object.entries(leanings[at]) as [Family, number][]) {
      const weight = plain * (0.3 + 0.7 * Math.min(1, graph.reachedThrough(at).length / among.length));
      sum.set(family, (sum.get(family) ?? 0) + weight);
      all += weight;
    }
  }
  const [first] = [...sum].sort((a, b) => b[1] - a[1]);
  return first ? { family: first[0], weight: first[1], share: first[1] / all } : { weight: 0, share: 0 };
}

interface Side {
  root: number;
  own: number[];
  /** The sides of one choice have the same. */
  choice: number;
}

/** The sides of every choice that is worth a name: a big one, or one between
 * ideologies. */
function choicesOf(graph: Graph, familyOf: (among: readonly number[]) => Family | undefined): Side[] {
  const { focuses, place } = graph;
  const sides: Side[] = [];
  const seen = new Set<number>();
  focuses.forEach(({ excludes }, start) => {
    if (excludes.length === 0 || seen.has(start)) return;
    seen.add(start);
    const group = [start];
    for (const at of group) for (const id of focuses[at].excludes) {
      const other = place.get(id)!;
      if (!seen.has(other)) {
        seen.add(other);
        group.push(other);
      }
    }
    const all = group.map((root) => ({ root, own: graph.reachedThrough(root), choice: start })).filter(({ own }) => own.length >= CHOICE.side);
    if (all.length < 2) return;
    const families = new Set(all.map(({ own }) => familyOf(own)).filter((family) => family !== undefined));
    if (families.size > 1 || all.some(({ own }) => own.length >= CHOICE.biggest)) sides.push(...all);
  });
  return sides;
}

export interface PartsInput {
  focuses: readonly FocusEntry[];
  shortcuts: readonly FocusShortcut[];
  /** In the order of the focuses. */
  leanings: readonly Leaning[];
  /** Who rules when the tree is opened. */
  ruling: Family | undefined;
  /** Focuses several nations do together. */
  joint: ReadonlySet<string>;
  /** What the game calls a filter. */
  filterName: (id: string) => string | undefined;
}

/** Buttons that say no more than which section they go to. */
const WHOLE_SECTION = /^(the )?(politics|economy|industry|diplomacy|navy|air ?force|(land )?army|armed forces|air and navy|military( doctrine)?)$/i;
/** What a button of the mod calls its target: "Politics: Coup Hitler". */
const POLITICS = /^politic(s|al)?\s*:\s*/i;
const PARTS: readonly PartKind[] = ["politics", "economy", "army", "navy", "air", "foreign", "special"];

export function partsOf({ focuses, shortcuts, leanings, ruling, joint, filterName }: PartsInput): FocusPart[] {
  const graph = new Graph(focuses);
  const { place } = graph;
  const button = new Map(shortcuts.map(({ to, name }) => [place.get(to)!, name]));
  const { subjects, also } = subjectsOf(graph, button);
  const kinds: PartKind[] = [...subjects];
  for (const [id, at] of place) if (joint.has(id)) kinds[at] = "special";

  const clear = (among: readonly number[], least = 1, share = CLEAR) => {
    const ruler = rulerOf(graph, leanings, among);
    return ruler.weight >= Math.max(least, among.length / 8) && ruler.share >= share ? ruler.family : undefined;
  };
  const choices = choicesOf(graph, clear);
  // Not ruled out by anything, yet clearly for one ideology: the first focus
  // of such a branch. Whether that is news depends on what it is inside of.
  const isTurn = (root: number) => {
    const own = graph.reachedThrough(root);
    return own.length >= TURN.size && clear(own, TURN.weight);
  };
  const turns = [...focuses.keys()].filter((root) => !choices.some((side) => side.root === root) && isTurn(root)).map((root): Side => ({ root, own: graph.reachedThrough(root), choice: -1 - root }));
  const all = [...choices, ...turns];

  const kindOfChoice = new Map<number, PartKind>();
  for (const choice of new Set(all.map((side) => side.choice))) {
    const mine = all.filter((side) => side.choice === choice);
    const named = mine.map(({ root }) => button.get(root) ?? "");
    if (choice < 0 || named.some((name) => POLITICS.test(name))) kindOfChoice.set(choice, "politics");
    // "Colonies: Imperialism": a tree of its own, whatever its rewards are.
    else if (named.some((name) => name.includes(": "))) {
      kindOfChoice.set(choice, "special");
      for (const at of mine.flatMap(({ own }) => own)) kinds[at] = "special";
    }
    else if (mine.some(({ own }) => rulerOf(graph, leanings, own).weight >= 4)) kindOfChoice.set(choice, "politics");
    else kindOfChoice.set(choice, countOf(mine.flatMap(({ own }) => own.map((at) => kinds[at])))[0][0]);
  }

  const parts = new Map<PartKind, FocusPart>(PARTS.map((kind) => [kind, { kind, focuses: [], paths: [] }]));
  kinds.forEach((kind, at) => {
    parts.get(kind)!.focuses.push(at);
    const second = also[at];
    if (second && kind === "politics") parts.get(second)!.focuses.push(at);
  });
  for (const part of parts.values()) {
    const mine = all.filter(({ choice }) => kindOfChoice.get(choice) === part.kind);
    /** The next ones inside, without those further in. */
    const nextIn = (parent: Side | null, among: readonly Side[]) => {
      const within = among.filter((side) => side !== parent && (!parent || parent.own.includes(side.root)));
      return within.filter((side) => !within.some((other) => other !== side && other.own.includes(side.root))).sort((a, b) => focuses[a.root].x - focuses[b.root].x);
    };
    const listed = new Set<number>();
    const ideologyOf = (side: Side, around: Family | undefined): Family | undefined => {
      const inner = nextIn(side, mine.filter(({ choice }) => choice >= 0));
      const further = inner.map((other) => ideologyOf(other, undefined));
      const families = new Set(further.filter((family) => family !== undefined));
      // Still open: the next choice decides.
      if (families.size > 1) return undefined;
      if (side.choice < 0) return clear(side.own);
      // What it is until then, leaving out what turns to somebody else on
      // the way, unless that is most of it.
      const turned = nextIn(side, turns).filter(({ own }) => own.length < side.own.length * MOST);
      const inside = new Set([...inner, ...turned].flatMap(({ own }) => own));
      const own = clear(side.own.filter((at) => !inside.has(at)));
      if (own && (families.size === 0 || families.has(own))) return own;
      // Or what all that follows has in common.
      const all = new Set([...further, ...turned.map((turn) => clear(turn.own))]);
      if (!own && all.size === 1 && !all.has(undefined)) return [...all][0];
      // Nothing says that somebody else takes over.
      const { family, weight } = rulerOf(graph, leanings, side.own);
      return weight < 1 || (family === around && families.size === 0) ? around : undefined;
    };
    const list = (parent: Side | null, level: number, around: Family | undefined) => {
      for (const side of nextIn(parent, mine)) {
        // Behind two of them at once.
        if (listed.has(side.root)) continue;
        listed.add(side.root);
        const ideology = part.kind === "politics" ? ideologyOf(side, around) : undefined;
        // The same as what is around it, or no clear turn: not a path of its own.
        if (parent && side.own.length > parent.own.length * 0.9 ? !ideology || ideology === around || !around : side.choice < 0 && (!ideology || ideology === around)) {
          list(side, level, around);
          continue;
        }
        const said = button.get(side.root);
        const name = said?.includes(":") ? said.replace(POLITICS, "") : focuses[side.root].name;
        part.paths.push({ name, ...(ideology && { ideology }), level, focuses: side.own });
        list(side, level + 1, ideology);
      }
    };
    list(null, 0, ruling);
    const here = new Set(part.focuses);
    // The mod's other buttons, such as "The Fight For Iran": what of them is
    // in this section, unless that is a handful or nearly all of it.
    for (const [at, name] of button) {
      if (kinds[at] !== part.kind || WHOLE_SECTION.test(name) || part.paths.some(({ focuses: [first] }) => first === at)) continue;
      const own = graph.reachedThrough(at).filter((one) => here.has(one));
      if (own.length >= CHOICE.side && own.length < here.size * MOST) part.paths.push({ name: name.replace(POLITICS, ""), level: 0, focuses: own });
    }
    part.focuses = [...new Set([...part.focuses, ...part.paths.flatMap(({ focuses: own }) => own)])].sort((a, b) => a - b);
  }

  // Trees several nations do together, and a nation's own mechanics.
  const special = parts.get("special")!;
  for (const piece of graph.pieces([...place].filter(([id]) => joint.has(id)).map(([, at]) => at), () => true)) {
    const first = piece.reduce((top, at) => (focuses[at].y < focuses[top].y ? at : top));
    special.paths.push({ name: focuses[first].name, level: 0, focuses: [first, ...piece.filter((at) => at !== first)] });
  }
  for (const [id] of countOf(focuses.flatMap(({ filters }) => filters))) {
    const kind = kindOfFilter(id);
    const name = filterName(id);
    if (!name || kind in BY_FILTER || EVERYWHERE.has(kind)) continue;
    const own = [...focuses.keys()].filter((at) => focuses[at].filters.includes(id));
    if (own.length >= 5 && own.length < focuses.length / 2) special.paths.push({ name, level: 0, focuses: own });
  }
  special.focuses = [...new Set(special.paths.flatMap(({ focuses: own }) => own))].sort((a, b) => a - b);
  return [...parts.values()].filter((part) => part.focuses.length > 0 || part.paths.length > 0);
}
