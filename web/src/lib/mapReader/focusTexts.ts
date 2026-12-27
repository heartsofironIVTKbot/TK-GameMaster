// Everything the focus window shows: a nation's tree with the name, icon,
// description, conditions and effects of every focus. The same for the
// built-in maps and for custom ones, from a save or from the mod files.
import { asText, Block, type Value } from "./block.ts";
import { holds, type World } from "./conditions.ts";
import { plainName, type Definitions } from "./definitions.ts";
import { leaningOf, partsOf, type FocusPart } from "./focusParts.ts";
import { loadSequels, type Sequels } from "./dangers.ts";
import { orderOf } from "./focusOrder.ts";
import { GainNotes, type NationGains } from "./gains.ts";
import { excludedBy, handOutTrees, layOut, loadFocusTrees, needsOf, USUAL_PLATES, type FocusTrees, type Plates } from "./focusTrees.ts";
import type { GameFiles } from "./gameFiles.ts";
import { LineIcons } from "./lineIcons.ts";
import { loadLookups, type Lookups } from "./lookups.ts";
import { NationBuilder } from "./nations.ts";
import type { MapSource } from "./customMap.ts";
import type { SaveCountry, SaveData } from "./saveData.ts";
import { readStartOfGame } from "./startOfGame.ts";
import { pictureOf, withoutIcons } from "./sprites.ts";
import { loadGround, loadStates, type Ground, type StateDefinition } from "./states.ts";
import { stepIn, Tooltip, type TipLine } from "./tooltip.ts";
import { Words } from "./words.ts";

export interface FocusEntry {
  id: string;
  name: string;
  description: string;
  /** Texture path inside the game files. */
  icon: string | null;
  /** Shown instead while the tree's other set of icons is on. */
  alternate?: string;
  /** A picture drawn over the icon, such as a clock. */
  overlay?: string;
  /** Which of the map's plates its name sits on. Not given: the usual ones. */
  plate?: string;
  x: number;
  y: number;
  days: number;
  /** All of these groups are needed; within a group, one is enough. */
  needs: string[][];
  excludes: string[];
  /** The game's search filters, e.g. FOCUS_FILTER_POLITICAL. */
  filters: string[];
  available: TipLine[];
  bypass: TipLine[];
  /** The nation drops it while working on it as soon as these are met. */
  cancel?: TipLine[];
  /** What happens to it, once begun, when what it asks for is gone. Not given:
   * the nation drops it. */
  unmet?: "continues" | "pauses" | "bypassed";
  effects: TipLine[];
  /** Finished in the save. */
  done?: true;
  /** The nation could start it right now. */
  open?: true;
}

/** One of the game's buttons that take you to a part of the tree. */
export interface FocusShortcut {
  name: string;
  /** The focus it goes to. */
  to: string;
  /** How close it looks, 1 being life-size. */
  zoom?: number;
}

export interface NationFocuses {
  tree: string;
  focuses: FocusEntry[];
  shortcuts: FocusShortcut[];
  /** The army, economy, politics … of the tree. */
  parts: FocusPart[];
  /** A second set of icons, such as marks on the historical focuses: what it
   * is called and its own picture. */
  alternates?: { name: string; icon: string | null };
  opensAt: { x: number; y: number } | null;
  /** Set while the save's nation is working on one. */
  current: { id: string; days: number } | null;
  /** Focuses the reader could not be sure should be shown. */
  unsure: string[];
  /** For adding up what several focuses give. Only when asked for. */
  gains?: NationGains;
}

/** What the focus trees of a mod stack need, read once. */
export interface FocusSource {
  trees: FocusTrees;
  look: Lookups;
  /** What focuses can lead to. Only when gains are read. */
  sequels?: Sequels;
}

const USUAL_COST = 10;

/** In the order the game goes by. */
function whenUnmet(focus: Block): FocusEntry["unmet"] {
  if (focus.text("continue_if_invalid") === "yes") return "continues";
  if (focus.text("bypass_if_unavailable") === "yes") return "bypassed";
  return focus.text("cancel_if_invalid") === "no" ? "pauses" : undefined;
}
/** A name or a description: words only. */
const plainText = (text: string) => withoutIcons(text.replace(/§./g, "")).trim();
const JOINT = [
  ["completion_reward_joint_originator", "For the country that completes it:"],
  ["completion_reward_joint_member", "For the other members:"],
] as const;

export async function openFocusSource(files: GameFiles, withGains = false): Promise<FocusSource> {
  const [trees, look] = await Promise.all([loadFocusTrees(files), loadLookups(files)]);
  return { trees, look, ...(withGains && { sequels: await loadSequels(files, look.scriptedEffects) }) };
}

/** The pictures under the names of these trees' focuses. */
export function platesOf(nations: readonly Pick<NationFocuses, "focuses">[], { trees }: FocusSource, defs: Definitions): MapFocuses["plates"] {
  const used = new Set([USUAL_PLATES, ...nations.flatMap(({ focuses }) => focuses.map(({ plate }) => plate ?? USUAL_PLATES))]);
  const picture = (sprite: string) => pictureOf([sprite], defs);
  return Object.fromEntries(
    [...used].sort().flatMap((name) => {
      const set = trees.plates.get(name);
      return set ? [[name, { open: picture(set.open), closed: picture(set.closed), done: picture(set.done) }]] : [];
    }),
  );
}

/** The focus trees of a whole map. */
export interface MapFocuses {
  /** Tag → its tree. Nations without one are left out. */
  nations: Record<string, NationFocuses>;
  /** Every icon the trees use, as paths inside the game files. */
  icons: string[];
  /** The plates the trees use, by name; "" are the usual ones. */
  plates: Record<string, Plates<string | null>>;
}

/** One nation's tree after the other: all of a big mod's at once take more
 * memory than a browser tab should. Takes the same save and date as
 * buildCustomMap, so the two always belong together. `total`: how many nations
 * will be looked at. `instead`: tag → the id of the tree it gets instead of its
 * own, for a game with its own rules; only those nations are read. */
export async function eachNation(
  source: MapSource, focuses: FocusSource, save: SaveData | null, date: string, instead?: Readonly<Record<string, string>>,
): Promise<{ total: number; trees: Iterable<[tag: string, tree: NationFocuses | null]> }> {
  const { files, defs } = source;
  const states = await loadStates(files, save?.date ?? date);
  const start = save ?? (await readStartOfGame(files, defs, states, date)).save;
  const data = instead ? { ...start, countries: new Map([...start.countries].map(([tag, country]) => [tag, instead[tag] ? { ...country, focusTree: instead[tag] } : country])) } : start;
  const reader = new FocusReader(focuses, defs, data, states, await loadGround(files, states));
  const tags = [...data.countries.keys()].filter((tag) => !instead || instead[tag]).sort();
  function* read(): Iterable<[string, NationFocuses | null]> {
    for (const tag of tags) yield [tag, reader.read(data.countries.get(tag)!)];
  }
  return { total: tags.length, trees: read() };
}

/** Every nation's tree on a map made from `source`. */
export async function readMapFocuses(
  source: MapSource, focuses: FocusSource, save: SaveData | null, date: string, instead?: Readonly<Record<string, string>>,
): Promise<MapFocuses> {
  const nations: Record<string, NationFocuses> = {};
  const icons = new Set<string>();
  for (const [tag, tree] of (await eachNation(source, focuses, save, date, instead)).trees) {
    if (!tree) continue;
    nations[tag] = tree;
    for (const { icon, alternate, overlay } of tree.focuses) for (const picture of [icon, alternate, overlay]) if (picture) icons.add(picture);
    if (tree.alternates?.icon) icons.add(tree.alternates.icon);
  }
  const plates = platesOf(Object.values(nations), focuses, source.defs);
  for (const set of Object.values(plates)) for (const path of Object.values(set)) if (path) icons.add(path);
  return { nations, icons: [...icons].sort(), plates };
}

export class FocusReader {
  /** Kinds of script there were no words for → how often. */
  readonly missing = new Map<string, number>();
  private readonly world: World;
  private readonly source: FocusSource;
  private readonly icons: LineIcons;
  private readonly names: NationBuilder;
  private readonly given: ReturnType<typeof handOutTrees>;
  private readonly stateNames: Map<number, string>;

  constructor(source: FocusSource, defs: Definitions, save: SaveData, states: ReadonlyMap<number, StateDefinition>, ground: Ground) {
    this.source = source;
    this.icons = new LineIcons(defs, source.look);
    // Copies: which tree a nation gets depends on the mods, and the same save
    // may be read again with others.
    const countries = new Map([...save.countries].map(([tag, country]) => [tag, { ...country }]));
    this.world = { save: { ...save, countries }, defs, states, ...ground, constants: source.look.constants };
    this.names = new NationBuilder(this.world.save, defs, new Map());
    this.given = handOutTrees(this.world, source.trees);
    this.stateNames = new Map([...states.values()].map((state) => [state.id, state.name]));
  }

  /** Null when the mod has no tree for this nation. */
  read({ tag }: Pick<SaveCountry, "tag">): NationFocuses | null {
    const { source } = this;
    const country = this.world.save.countries.get(tag);
    const tree = this.given.get(tag);
    if (!country || !tree) return null;
    const tip = new Tooltip(this.world, country, this.names.nameOf, this.stateNames);
    const words = new Words(tip, source.look, this.icons);
    // This one also knows which country a word such as SOU stands for.
    const { world } = tip;
    const { focuses, opensAt, unsure } = layOut(tree, country, world, source.trees);
    if (focuses.length === 0) return null;
    const set = tree.block.text("alternate_icon_set");
    const entries = focuses.map(({ id, block, x, y, needs, excludes }): FocusEntry => {
      const names = block.text("text") ?? id;
      const plain = (key: string) => plainText(tip.alone(key) ?? "") || undefined;
      const conditions = (key: string) => stepIn(words.asked(block.block(key) ?? new Block()));
      const done = country.focuses.has(id);
      const overlay = this.picture(block, "overlay", country, world);
      const plate = block.text("text_icon");
      const open = !done && this.mayStart(block, excludes, country) && words.meets(block.block("available") ?? new Block());
      // Without a name for the second set, the game never shows it.
      const alternate = set && this.picture(block, "alternate_icon", country, world);
      const cancel = conditions("cancel");
      const unmet = whenUnmet(block);
      return {
        id,
        name: plain(names) || plain(id) || plainText(tip.nameFor(id)) || plainName(id),
        description: plain(`${names}_desc`) ?? plain(`${id}_desc`) ?? "",
        icon: this.picture(block, "icon", country, world) ?? pictureOf(["GFX_goal_unknown"], world.defs),
        ...(alternate && { alternate }),
        ...(overlay && { overlay }),
        ...(plate && source.trees.plates.has(plate) && { plate }),
        x,
        y,
        days: Math.round((block.number("cost") ?? USUAL_COST) * world.defs.rules.focusPointDays),
        needs,
        excludes,
        filters: [...new Set((block.block("search_filters")?.items() ?? []).map((filter) => asText(filter) ?? "").filter(Boolean))],
        available: conditions("available"),
        bypass: conditions("bypass"),
        ...(cancel.length > 0 && { cancel }),
        ...(unmet && { unmet }),
        effects: stepIn(this.effects(block, done, words)),
        ...(done && { done: true as const }),
        ...(open && { open: true as const }),
      };
    });
    for (const [kind, count] of words.missing) this.missing.set(kind, (this.missing.get(kind) ?? 0) + count);
    const shortcuts = this.shortcuts(tree.block, country, new Set(entries.map(({ id }) => id)), world);
    const notes = source.sequels && new GainNotes(words, focuses.map(({ block }) => block), source.sequels, source.trees.joint);
    if (notes) for (const [at, { id, block }] of focuses.entries()) notes.read(id, block, entries[at].effects);
    const parts = partsOf({
        focuses: entries,
        shortcuts,
        leanings: focuses.map(({ block }, at) => leaningOf(block, entries[at].effects, world.defs)),
        ruling: world.defs.ideologies.get(country.rulingParty ?? "")?.family,
        joint: source.trees.joint,
        filterName: (id) => plainText(world.defs.loc.get(id) ?? "") || undefined,
      });
    return {
      tree: tree.id,
      focuses: entries,
      shortcuts,
      parts,
      ...(set && entries.some(({ alternate }) => alternate) && { alternates: { name: plainText(world.defs.loc.get(set) ?? tip.nameFor(set)), icon: pictureOf([set], world.defs) } }),
      opensAt,
      current: entries.some(({ id }) => id === country.currentFocus?.id) ? country.currentFocus : null,
      unsure,
      ...(notes && { gains: notes.whole(orderOf(entries, focuses.map(({ block }) => block), parts, notes)) }),
    };
  }

  private shortcuts(tree: Block, country: SaveCountry, shown: ReadonlySet<string>, world: World): FocusShortcut[] {
    return tree.blocks("shortcut").flatMap((block) => {
      const [name, to, zoom] = [block.text("name"), block.text("target"), block.number("scroll_wheel_factor")];
      if (!name || !to || !shown.has(to)) return [];
      const rule = block.block("trigger");
      if (rule && holds(rule, country, world, 0, { root: country.tag, prev: country.tag }) === false) return [];
      const text = this.world.defs.loc.get(name);
      return text ? [{ name: text, to, ...(zoom && { zoom }) }] : [];
    });
  }

  private effects(focus: Block, done: boolean, words: Words): TipLine[] {
    // What the game shows once it is finished; some mods leave it empty.
    const after = done ? focus.block("complete_tooltip") : undefined;
    const lines = words.effects(after?.size ? after : (focus.block("completion_reward") ?? new Block()));
    // Focuses several countries do together.
    for (const [part, title] of JOINT) {
      const rewards = words.effects(focus.block(part) ?? new Block(), { ...words.start, depth: 1 });
      if (rewards.length > 0) lines.push({ depth: 0, text: title }, ...rewards);
    }
    return this.icons.dress(lines);
  }

  /** Everything before it is finished and nothing rules it out. When its
   * conditions are met too, the game lights it up. */
  private mayStart(focus: Block, excludes: string[], country: SaveCountry): boolean {
    const done = (id: string) => country.focuses.has(id);
    // A finished one counts even when the tree hides it by now.
    const needs = needsOf(focus).map((group) => group.filter((id) => this.source.trees.all.has(id))).filter((group) => group.length > 0);
    return needs.every((group) => group.some(done)) && ![...excludes, ...excludedBy(focus)].some(done);
  }

  /** `icon = GFX_x`, `icon = { GFX_x = { conditions } GFX_y = yes }` for the
   * first that applies, or `icon = { trigger = { … } value = GFX_x }`. The
   * same for `overlay` and `alternate_icon`. */
  private picture(focus: Block, key: "icon" | "overlay" | "alternate_icon", country: SaveCountry, world: World): string | null {
    const applies = (rule: Value | undefined) =>
      rule instanceof Block ? holds(rule, country, world, 0, { root: country.tag, prev: country.tag }) === true : asText(rule) !== "no";
    const names = focus.all(key).flatMap((option) => {
      if (!(option instanceof Block)) return asText(option) ?? [];
      const one = option.text("value");
      if (one) return applies(option.block("trigger")) ? one : [];
      return [...option.entries()].flatMap(([name, rule]) => (name !== null && applies(rule) ? name : []));
    });
    return pictureOf(names, this.world.defs);
  }
}
