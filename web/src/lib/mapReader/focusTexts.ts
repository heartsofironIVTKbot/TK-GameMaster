// Everything the focus window shows: a nation's tree with the name, icon,
// description, conditions and effects of every focus. The same for the
// built-in maps and for custom ones, from a save or from the mod files.
import { asText, Block, type Value } from "./block.ts";
import { holds, type World } from "./conditions.ts";
import type { Definitions } from "./definitions.ts";
import { handOutTrees, layOut, loadFocusTrees, type FocusTrees } from "./focusTrees.ts";
import type { GameFiles } from "./gameFiles.ts";
import { loadLookups, type Lookups } from "./lookups.ts";
import { NationBuilder } from "./nations.ts";
import type { MapSource } from "./customMap.ts";
import type { SaveCountry, SaveData } from "./saveData.ts";
import { readStartOfGame } from "./startOfGame.ts";
import { loadStates, type StateDefinition } from "./states.ts";
import { Tooltip, type TipLine } from "./tooltip.ts";
import { Words } from "./words.ts";

export interface FocusEntry {
  id: string;
  name: string;
  description: string;
  /** Texture path inside the game files. */
  icon: string | null;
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
  effects: TipLine[];
  /** Finished in the save. */
  done?: true;
}

export interface NationFocuses {
  tree: string;
  focuses: FocusEntry[];
  opensAt: { x: number; y: number } | null;
  /** Set while the save's nation is working on one. */
  current: { id: string; days: number } | null;
  /** Focuses the reader could not be sure should be shown. */
  unsure: string[];
}

/** What the focus trees of a mod stack need, read once. */
export interface FocusSource {
  trees: FocusTrees;
  look: Lookups;
}

const USUAL_COST = 10;
const COLORS = /§./g;
const JOINT = [
  ["completion_reward_joint_originator", "For the country that completes it:"],
  ["completion_reward_joint_member", "For the other members:"],
] as const;

export async function openFocusSource(files: GameFiles): Promise<FocusSource> {
  const [trees, look] = await Promise.all([loadFocusTrees(files), loadLookups(files)]);
  return { trees, look };
}

/** The focus trees of a whole map. */
export interface MapFocuses {
  /** Tag → its tree. Nations without one are left out. */
  nations: Record<string, NationFocuses>;
  /** Every icon the trees use, as paths inside the game files. */
  icons: string[];
}

/** Every nation's tree on a map made from `source`. Takes the same save and
 * date as buildCustomMap, so the two always belong together. */
export async function readMapFocuses(source: MapSource, focuses: FocusSource, save: SaveData | null, date: string): Promise<MapFocuses> {
  const { files, defs } = source;
  const states = await loadStates(files, save?.date ?? date);
  const data = save ?? (await readStartOfGame(files, defs, states, date)).save;
  const reader = new FocusReader(focuses, defs, data, states);
  const nations: Record<string, NationFocuses> = {};
  const icons = new Set<string>();
  for (const tag of [...data.countries.keys()].sort()) {
    const tree = reader.read(data.countries.get(tag)!);
    if (!tree) continue;
    nations[tag] = tree;
    for (const { icon } of tree.focuses) if (icon) icons.add(icon);
  }
  return { nations, icons: [...icons].sort() };
}

export class FocusReader {
  /** Kinds of script there were no words for → how often. */
  readonly missing = new Map<string, number>();
  private readonly world: World;
  private readonly source: FocusSource;
  private readonly names: NationBuilder;
  private readonly given: ReturnType<typeof handOutTrees>;
  private readonly stateNames: Map<number, string>;

  constructor(source: FocusSource, defs: Definitions, save: SaveData, states: ReadonlyMap<number, StateDefinition>) {
    this.source = source;
    // Copies: which tree a nation gets depends on the mods, and the same save
    // may be read again with others.
    const countries = new Map([...save.countries].map(([tag, country]) => [tag, { ...country }]));
    this.world = { save: { ...save, countries }, defs, states, constants: source.look.constants };
    this.names = new NationBuilder(this.world.save, defs, new Map());
    this.given = handOutTrees(this.world, source.trees);
    this.stateNames = new Map([...states.values()].map((state) => [state.id, state.name]));
  }

  /** Null when the mod has no tree for this nation. */
  read({ tag }: Pick<SaveCountry, "tag">): NationFocuses | null {
    const { world, source } = this;
    const country = world.save.countries.get(tag);
    const tree = this.given.get(tag);
    if (!country || !tree) return null;
    const { focuses, opensAt, unsure } = layOut(tree, country, world, source.trees);
    if (focuses.length === 0) return null;
    const tip = new Tooltip(world, country, this.names.nameOf, this.stateNames);
    const words = new Words(tip, source.look);
    const entries = focuses.map(({ id, block, x, y, needs, excludes }): FocusEntry => {
      const names = block.text("text") ?? id;
      const plain = (key: string) => tip.alone(key)?.replace(COLORS, "");
      const conditions = (key: string) => words.conditions(block.block(key) ?? new Block());
      const done = country.focuses.has(id);
      return {
        id,
        name: plain(names) || plain(id) || tip.nameFor(id),
        description: plain(`${names}_desc`) ?? plain(`${id}_desc`) ?? "",
        icon: this.icon(block, country),
        x,
        y,
        days: Math.round((block.number("cost") ?? USUAL_COST) * world.defs.rules.focusPointDays),
        needs,
        excludes,
        filters: (block.block("search_filters")?.items() ?? []).map((filter) => asText(filter) ?? "").filter(Boolean),
        available: conditions("available"),
        bypass: conditions("bypass"),
        effects: this.effects(block, done, words),
        ...(done && { done: true as const }),
      };
    });
    for (const [kind, count] of words.missing) this.missing.set(kind, (this.missing.get(kind) ?? 0) + count);
    return { tree: tree.id, focuses: entries, opensAt, current: entries.some(({ id }) => id === country.currentFocus?.id) ? country.currentFocus : null, unsure };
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
    return lines;
  }

  /** `icon = GFX_x`, `icon = { GFX_x = { conditions } GFX_y = yes }` for the
   * first that applies, or `icon = { trigger = { … } value = GFX_x }`. */
  private icon(focus: Block, country: SaveCountry): string | null {
    const { files, sprites } = this.world.defs;
    const applies = (rule: Value | undefined) =>
      rule instanceof Block ? holds(rule, country, this.world, 0, { root: country.tag, prev: country.tag }) === true : asText(rule) !== "no";
    const names = focus.all("icon").flatMap((option) => {
      if (!(option instanceof Block)) return asText(option) ?? [];
      const one = option.text("value");
      if (one) return applies(option.block("trigger")) ? one : [];
      return [...option.entries()].flatMap(([name, rule]) => (name !== null && applies(rule) ? name : []));
    });
    for (const name of names) {
      for (const sprite of [name, `GFX_${name}`]) {
        const texture = sprites.get(sprite);
        const found = texture ? files.findImage(texture) : null;
        if (found) return found;
      }
    }
    const unknown = sprites.get("GFX_goal_unknown");
    return unknown ? files.findImage(unknown) : null;
  }
}
