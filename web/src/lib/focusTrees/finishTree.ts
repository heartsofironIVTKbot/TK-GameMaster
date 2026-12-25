// From the reader's tree to what the focus window loads. Used for the built-in
// maps (scripts/build-focus-trees.mjs) and for hosts' own maps (makeTrees.ts).
import type { Definitions } from "../mapReader/definitions.ts";
import type { MapFocuses, NationFocuses } from "../mapReader/focusTexts.ts";
import { pictureOf, TEXT_ICON } from "../mapReader/sprites.ts";
import type { FocusFilter, FocusTree, TextIcons } from "./types.ts";

/** Icons in a line of text are at most this high, so that lines stay lines. */
const LINE_ICON = 20;
const SHEET_WIDTH = 480;
/** Longer than this and empty: only there to stretch the game's own tooltip. */
const LONGEST_SPACE = 60;

export interface Finishing {
  defs: Definitions;
  plates: MapFocuses["plates"];
  /** What a picture of the mod is called on the site; null when it can't be shown. */
  named: (texture: string | null | undefined) => string | null;
}

/** The game's search filters a tree uses, the most used first. */
function filtersOf({ focuses }: Pick<NationFocuses, "focuses">, { defs, named }: Finishing): FocusFilter[] {
  const uses = new Map<string, number>();
  for (const { filters } of focuses) for (const id of filters) uses.set(id, (uses.get(id) ?? 0) + 1);
  return [...uses]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    // Without a name it isn't one of the game's list either.
    .filter(([id]) => defs.loc.get(id))
    .map(([id]) => ({ id, name: defs.loc.get(id)!.replace(/§./g, ""), icon: named(pictureOf([id], defs)) }));
}

/** Everything but the icons inside its texts. `gains`: the name of the file
 * with what its focuses add up to. */
export function finishTree(nation: Omit<NationFocuses, "gains">, gains: string | undefined, finishing: Finishing): Omit<FocusTree, "textIcons"> {
  const { named, plates } = finishing;
  const focuses = nation.focuses.map(({ overlay, alternate, ...focus }) => {
    const [other, over] = [named(alternate), named(overlay)];
    return { ...focus, icon: named(focus.icon), ...(other && { alternate: other }), ...(over && { overlay: over }) };
  });
  const own = new Set(["", ...focuses.map(({ plate }) => plate ?? "")]);
  const ownPlates = Object.fromEntries(
    Object.entries(plates).filter(([name]) => own.has(name)).map(([name, set]) => [name, { open: named(set.open), closed: named(set.closed), done: named(set.done) }]),
  );
  return {
    ...nation, ...(gains !== undefined && { gains }), focuses,
    ...(nation.alternates && { alternates: { ...nation.alternates, icon: named(nation.alternates.icon) } }),
    plates: ownPlates, filterList: filtersOf(nation, finishing),
  };
}

/** The icons "£{name}" and "£{strip|3}" in a text, each once: name, or name|3. */
export const textIconsIn = (text: string): string[] =>
  [...new Set([...text.matchAll(TEXT_ICON)].map(([, name, frame]) => (frame ? `${name}|${frame}` : name)))].sort();

/** An icon cut out of its picture: `width` and `height` as kept, `shown` how
 * high it is drawn. */
export interface CutIcon {
  id: string;
  width: number;
  height: number;
  shown: number;
}

/** How large an icon of `width` × `height` is kept: at most twice the dots it
 * is shown with, enough for sharp screens. An empty one that is only there to
 * stretch the game's tooltip shrinks to a dot. */
export function sizeOfIcon(id: string, width: number, height: number, isEmpty: boolean): CutIcon {
  const shown = Math.min(height, LINE_ICON);
  const kept = Math.min(height, LINE_ICON * 2);
  const wide = Math.max(1, Math.round((width * kept) / height));
  return isEmpty && (wide * shown) / kept > LONGEST_SPACE ? { id, width: 1, height: 1, shown: 1 } : { id, width: wide, height: kept, shown };
}

/** Where each icon goes in the one picture they all share. */
export function arrangeIcons<T extends CutIcon>(icons: readonly T[]): { size: TextIcons["size"]; places: TextIcons["places"]; spots: { icon: T; left: number; top: number }[] } {
  const places: TextIcons["places"] = {};
  let [x, y, row] = [0, 0, 0];
  const spots = [...icons].sort((a, b) => b.height - a.height || (a.id < b.id ? -1 : 1)).map((icon) => {
    if (x + icon.width > SHEET_WIDTH) [x, y, row] = [0, y + row + 1, 0];
    places[icon.id] = [x, y, icon.width, icon.height, icon.shown];
    const spot = { icon, left: x, top: y };
    // A dot apart, so that none shows a bit of the next.
    x += icon.width + 1;
    row = Math.max(row, icon.height);
    return spot;
  });
  return { size: [SHEET_WIDTH, y + row], places, spots };
}

/** Of a sheet's places only those a text needs. */
export function iconsOf(ids: readonly string[], sheet: string, size: TextIcons["size"], places: TextIcons["places"]): TextIcons {
  return { sheet, size, places: Object.fromEntries(ids.filter((id) => places[id]).map((id) => [id, places[id]])) };
}
