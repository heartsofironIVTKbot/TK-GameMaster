// What the focus window shows. The built-in maps' trees are files made by
// scripts/build-focus-trees.mjs; the reader's own types stay the source.
import type { Plates } from "../mapReader/focusTrees.ts";
import type { FocusPart, FocusPath } from "../mapReader/focusParts.ts";
import type { FocusEntry, NationFocuses } from "../mapReader/focusTexts.ts";
import type { NationGains } from "../mapReader/gains.ts";
import type { TipLine } from "../mapReader/tooltip.ts";

export type { FocusEntry, FocusPart, FocusPath, Plates, TipLine };

/** The game's search filters, such as Industry. Its picture may be missing. */
export interface FocusFilter {
  id: string;
  name: string;
  icon: string | null;
}

/** The small icons inside the texts, all in one picture. */
export interface TextIcons {
  sheet: string;
  /** Width and height of the whole picture. */
  size: [number, number];
  /** Icon → where it is in there: x, y, width, height, and how high it is shown. */
  places: Record<string, [number, number, number, number, number]>;
}

/** One nation's tree. Every picture is a name that `picture` of the source
 * the tree came from turns into an address. */
export interface FocusTree extends Omit<NationFocuses, "gains"> {
  /** The name of the file that says what its focuses add up to. Without one,
   * its paths can't be compared. */
  gains?: string;
  /** The plates under the names; "" are the usual ones. */
  plates: Record<string, Plates<string | null>>;
  /** Those the tree uses, the most used first. */
  filterList: FocusFilter[];
  /** Those the tree's texts use. */
  textIcons: TextIcons;
}

/** What a nation's focuses add up to: a file of its own. */
export interface FocusGains extends NationGains {
  textIcons: TextIcons;
}
