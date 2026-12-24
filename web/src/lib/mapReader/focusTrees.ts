// The national focus trees of a mod: which tree a nation has, which of its
// branches it can see, and where every focus sits. What a focus says and does
// is put into words elsewhere (focusTexts.ts).
import { asText, Block, type Value } from "./block.ts";
import { holds, type Answer, type World } from "./conditions.ts";
import { parseGameFile, type GameFiles } from "./gameFiles.ts";
import type { SaveCountry } from "./saveData.ts";

export interface FocusTree {
  id: string;
  block: Block;
  /** Every focus in it, shared ones included, in file order. */
  focuses: Map<string, Block>;
}

export interface FocusTrees {
  trees: Map<string, FocusTree>;
  /** For every nation no other tree is meant for. */
  standard: FocusTree | null;
  /** Every focus of the mod by its id, for names and positions. */
  all: Map<string, Block>;
  /** Those several nations do together. */
  joint: Set<string>;
  /** The plates a focus's name can sit on, by the name a focus asks for. */
  plates: Map<string, Plates<string>>;
}

/** One picture each for how a focus stands. */
export interface Plates<Picture> {
  /** Can be started now. */
  open: Picture;
  /** Not yet, or not at all. */
  closed: Picture;
  done: Picture;
}
/** Under this name: for every focus that asks for no other. */
export const USUAL_PLATES = "";

export interface PlacedFocus {
  id: string;
  block: Block;
  /** Steps to the right and down from the top left focus. */
  x: number;
  y: number;
  /** All of these groups are needed; within a group, one is enough. */
  needs: string[][];
  /** Focuses that can't be taken together with this one. */
  excludes: string[];
}

export interface NationTree {
  id: string;
  focuses: PlacedFocus[];
  /** Where the game opens the tree, when the mod says so. */
  opensAt: { x: number; y: number } | null;
  /** Focuses the game hides or shows with a condition we can't answer. */
  unsure: string[];
}

const words = (block: Block, key: string): string[] => block.all(key).map((value) => asText(value) ?? "").filter(Boolean);

/** `prerequisite = { focus = A focus = B }`: A or B. */
export const needsOf = (focus: Block): string[][] => focus.blocks("prerequisite").map((group) => words(group, "focus")).filter((group) => group.length > 0);

/** The focuses this one names as ruling it out. */
export const excludedBy = (focus: Block): string[] => focus.blocks("mutually_exclusive").flatMap((group) => words(group, "focus"));

/** The game doesn't mind capitals in keys. */
function inSmallLetters(block: Block): Block {
  const plain = new Block();
  for (const [key, value] of block.entries()) plain.push(key?.toLowerCase() ?? null, value);
  return plain;
}

/** Blocks inside a focus that this file looks into. */
const PARTS = new Set(["prerequisite", "mutually_exclusive", "offset"]);
/** Written twice, both parts of these count. */
const JOINED = new Set([
  "available", "bypass", "cancel", "allow_branch", "completion_reward", "complete_tooltip", "completion_reward_joint_originator", "completion_reward_joint_member",
]);

/** A focus the way the game reads it: of a plain value written twice the last
 * one counts. */
function readFocus(raw: Block): Block {
  const focus = new Block();
  const put = (key: string, value: Value) => {
    const isBlock = value instanceof Block;
    const index = focus.keys.findIndex((known, at) => known === key && focus.values[at] instanceof Block === isBlock);
    if (index < 0 || (isBlock && !JOINED.has(key))) return focus.push(key, value);
    if (!isBlock) return void (focus.values[index] = value);
    const both = new Block();
    for (const part of [focus.values[index] as Block, value]) for (const [inner, entry] of part.entries()) both.push(inner, entry);
    focus.values[index] = both;
  };
  for (const [key, value] of inSmallLetters(raw).entries()) {
    if (key !== null) put(key, value instanceof Block && PARTS.has(key) ? inSmallLetters(value) : value);
  }
  return focus;
}

export async function loadFocusTrees(files: GameFiles): Promise<FocusTrees> {
  const trees = new Map<string, FocusTree>();
  const all = new Map<string, Block>();
  const shared = new Map<string, Block>();
  const joint = new Set<string>();
  const plates: FocusTrees["plates"] = new Map();
  let standard: FocusTree | null = null;
  // By name, whichever mod a file is from: when two trees want a nation
  // equally the game takes the first (Persia in Road to 56).
  for (const bytes of await files.readAll(files.list("common/national_focus", ".txt"))) {
    for (const [key, raw] of parseGameFile(bytes).entries()) {
      if (!(raw instanceof Block)) continue;
      const kind = key?.toLowerCase();
      if (kind === "shared_focus" || kind === "joint_focus") {
        const block = readFocus(raw);
        const id = block.text("id");
        if (!id) continue;
        shared.set(id, block);
        if (kind === "joint_focus") joint.add(id);
        all.set(id, block);
      } else if (kind === "focus_tree") {
        const block = inSmallLetters(raw);
        const id = block.text("id");
        if (!id) continue;
        const tree: FocusTree = { id, block, focuses: new Map() };
        for (const focus of block.blocks("focus").map(readFocus)) {
          const name = focus.text("id");
          if (!name) continue;
          tree.focuses.set(name, focus);
          all.set(name, focus);
        }
        trees.set(id, tree);
        if (block.text("default") === "yes") standard = tree;
      } else if (kind === "style") {
        const block = inSmallLetters(raw);
        const set = { open: block.text("available") ?? "", closed: block.text("unavailable") ?? "", done: block.text("completed") ?? "" };
        const name = block.text("name");
        if (name) plates.set(name, set);
        if (block.text("default") === "yes") plates.set(USUAL_PLATES, set);
      }
    }
  }
  // A tree names the first focus of a shared branch; everything that hangs
  // below it comes along.
  const below = new Map<string, string[]>();
  for (const [id, focus] of shared) {
    for (const parent of needsOf(focus).flat()) below.set(parent, [...(below.get(parent) ?? []), id]);
  }
  for (const { block, focuses } of trees.values()) {
    const waiting = [...words(block, "shared_focus"), ...words(block, "joint_focus")];
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      const focus = shared.get(id);
      if (!focus || focuses.has(id)) continue;
      focuses.set(id, focus);
      waiting.push(...(below.get(id) ?? []));
    }
  }
  return { trees, standard, all, joint, plates };
}

/** Answered for the nation that looks at its own tree. */
const asks = (rule: Block, country: SaveCountry, world: World): Answer => holds(rule, country, world, 0, { root: country.tag, prev: country.tag });

/** `{ factor = 0 modifier = { add = 10 tag = GER } }` → 10 for Germany. */
function weigh(rule: Block, country: SaveCountry, world: World): number {
  let weight = rule.number("factor") ?? rule.number("base") ?? 0;
  for (const modifier of rule.blocks("modifier")) {
    const conditions = new Block();
    for (const [key, value] of modifier.entries()) if (key !== "add" && key !== "factor") conditions.push(key, value);
    // When it depends on who asks, the plain answer is better than none.
    if ((asks(conditions, country, world) ?? holds(conditions, country, world)) !== true) continue;
    weight += modifier.number("add") ?? 0;
    weight *= modifier.number("factor") ?? 1;
  }
  return weight;
}

/** Which tree every nation has. Written down with the nations too, because
 * branches ask who has which tree. */
export function handOutTrees(world: World, known: FocusTrees): Map<string, FocusTree> {
  const given = new Map<string, FocusTree>();
  for (const [tag, country] of world.save.countries) {
    const tree = treeOf(country, world, known);
    if (tree) given.set(tag, tree);
  }
  for (const [tag, tree] of given) world.save.countries.get(tag)!.focusTree = tree.id;
  return given;
}

/** The one the save or the mod's day-one instructions name, otherwise the
 * one that wants the nation most. When two want it equally the game takes the
 * one it loaded first (seen in a day-one save, six pairs out of six). */
function treeOf(country: SaveCountry, world: World, { trees, standard }: FocusTrees): FocusTree | null {
  const named = country.focusTree ? trees.get(country.focusTree) : undefined;
  if (named) return named;
  let best: FocusTree | null = null;
  let most = 0;
  for (const tree of trees.values()) {
    const rule = tree.block.block("country");
    const weight = rule ? weigh(rule, country, world) : 0;
    if (weight > most) [best, most] = [tree, weight];
  }
  return best ?? standard;
}

/** What the nation sees when it opens its tree. */
export function layOut(tree: FocusTree, country: SaveCountry, world: World, { all }: FocusTrees): NationTree {
  const { focuses } = tree;
  const find = (id: string) => focuses.get(id) ?? all.get(id);
  const unsure = new Set<string>();

  // A branch the nation may not take is hidden with everything that can only
  // be reached through it.
  const hidden = new Map<string, boolean>();
  const isHidden = (id: string): boolean => {
    const known = hidden.get(id);
    if (known !== undefined) return known;
    // For mods whose focuses need each other in a circle.
    hidden.set(id, false);
    const focus = focuses.get(id)!;
    const rule = focus.block("allow_branch");
    const answer = rule ? asks(rule, country, world) : true;
    if (answer === null) unsure.add(id);
    const gone =
      answer === false ||
      needsOf(focus).some((group) => {
        const here = group.filter((parent) => focuses.has(parent));
        return here.length > 0 && here.every(isHidden);
      });
    // Finished ones too: mods swap a finished focus for the next one that way.
    hidden.set(id, gone);
    return gone;
  };

  /** Where a block says it is, moved by those of its offsets that apply. */
  const spotOf = (block: Block | undefined): { x: number; y: number } => {
    const spot = { x: block?.number("x") ?? 0, y: block?.number("y") ?? 0 };
    for (const offset of block?.blocks("offset") ?? []) {
      const rule = offset.block("trigger");
      if (rule && asks(rule, country, world) !== true) continue;
      spot.x += offset.number("x") ?? 0;
      spot.y += offset.number("y") ?? 0;
    }
    return spot;
  };
  const places = new Map<string, { x: number; y: number }>();
  const place = (id: string): { x: number; y: number } => {
    const known = places.get(id);
    if (known) return known;
    const focus = find(id);
    const spot = spotOf(focus);
    places.set(id, spot);
    const anchor = focus?.text("relative_position_id");
    if (anchor && anchor !== id && find(anchor)) {
      const { x, y } = place(anchor);
      spot.x += x;
      spot.y += y;
    }
    return spot;
  };

  const shown = [...focuses].filter(([id]) => !isHidden(id));
  const visible = new Set(shown.map(([id]) => id));
  const left = Math.min(...shown.map(([id]) => place(id).x));
  const top = Math.min(...shown.map(([id]) => place(id).y));

  // One side naming the other is enough for both to be ruled out.
  const excludes = new Map<string, Set<string>>();
  const ruleOut = (id: string, other: string) => excludes.set(id, (excludes.get(id) ?? new Set()).add(other));
  for (const [id, focus] of shown) {
    for (const other of excludedBy(focus)) {
      if (!visible.has(other) || other === id) continue;
      ruleOut(id, other);
      ruleOut(other, id);
    }
  }

  const start = tree.block.block("initial_show_position");
  const startFocus = start?.text("focus");
  let opensAt: NationTree["opensAt"] = null;
  if (start) {
    const moved = spotOf(start);
    const from = startFocus && find(startFocus) ? place(startFocus) : null;
    // `focus` says where, its offsets still count.
    if (from) opensAt = { x: from.x + moved.x, y: from.y + moved.y };
    else if (start.get("x") !== undefined || start.get("y") !== undefined) opensAt = moved;
  }
  if (opensAt && shown.length > 0) opensAt = { x: opensAt.x - left, y: opensAt.y - top };

  return {
    id: tree.id,
    focuses: shown.map(([id, block]) => {
      const { x, y } = place(id);
      return {
        id,
        block,
        x: x - left,
        y: y - top,
        needs: needsOf(block).map((group) => group.filter((parent) => visible.has(parent))).filter((group) => group.length > 0),
        excludes: [...(excludes.get(id) ?? [])],
      };
    }),
    opensAt,
    unsure: [...unsure].filter((id) => visible.has(id)),
  };
}
