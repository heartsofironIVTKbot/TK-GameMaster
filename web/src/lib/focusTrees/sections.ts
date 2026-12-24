// The trees within a tree: which focuses belong to the section, path or
// ideology someone picked, and what of it to show first.
import type { Family, FocusPart, FocusPath, PartKind } from "../mapReader/focusParts.ts";
import { boxOf, type Box } from "./layout.ts";
import type { FocusEntry } from "./types.ts";

export const SECTION_NAMES: Record<PartKind, string> = {
  politics: "Politics",
  economy: "Economy",
  army: "Army",
  navy: "Navy",
  air: "Air",
  foreign: "Foreign policy",
  special: "Special",
};

export const IDEOLOGIES: readonly { family: Family; name: string }[] = [
  { family: "democratic", name: "Democratic" },
  { family: "communism", name: "Communist" },
  { family: "fascism", name: "Fascist" },
  { family: "nonAligned", name: "Non-aligned" },
];

/** What of the tree someone wants to see: a section, or a part of it. */
export interface Section {
  kind: PartKind;
  /** Which of the section's paths. */
  path?: number;
  ideology?: Family;
}

export const sameSection = (a: Section | null, b: Section | null) => a?.kind === b?.kind && a?.path === b?.path && a?.ideology === b?.ideology;

/** The lines of a folded list of paths: those inside a path only when it and
 * all around it are unfolded. `holds`: there is something to unfold. */
export function shownPaths(paths: readonly FocusPath[], unfolded: ReadonlySet<number>): { index: number; holds: boolean }[] {
  /** The level below which nothing shows, until the list is back up there. */
  let folded = Infinity;
  return paths.flatMap(({ level }, index) => {
    if (level > folded) return [];
    const holds = (paths[index + 1]?.level ?? 0) > level;
    folded = holds && !unfolded.has(index) ? level : Infinity;
    return [{ index, holds }];
  });
}

/** Whom each focus of the paths is for. What lies inside a path of another
 * ideology belongs to that one. */
function ideologies(paths: readonly FocusPath[]): Map<number, Family> {
  const known = new Map<number, Family>();
  // A path comes before those inside it.
  for (const { ideology, focuses } of paths) if (ideology) for (const at of focuses) known.set(at, ideology);
  return known;
}

/** The ideologies a section has paths for, in their usual order. */
export function ideologiesOf({ paths }: FocusPart) {
  const here = new Set(ideologies(paths).values());
  return IDEOLOGIES.filter(({ family }) => here.has(family));
}

/** The places of a section's focuses, the one it begins with first when that
 * is a single one. */
export function focusesIn(parts: readonly FocusPart[], { kind, path, ideology }: Section): number[] {
  const part = parts.find((one) => one.kind === kind);
  if (!part) return [];
  if (path !== undefined) return part.paths[path]?.focuses ?? [];
  if (ideology) return [...ideologies(part.paths)].filter(([, family]) => family === ideology).map(([at]) => at);
  return part.focuses;
}

/** The biggest piece that hangs together: where to look first, and the focus
 * it begins with. A section can be spread over the whole tree. */
export function mainPiece(focuses: readonly FocusEntry[], among: readonly number[]): { box: Box; top: FocusEntry } | null {
  const left = new Map(among.map((at) => [focuses[at].id, focuses[at]]));
  const next = new Map<string, string[]>();
  for (const { id, needs } of left.values()) {
    for (const before of needs.flat()) {
      if (!left.has(before)) continue;
      next.set(id, [...(next.get(id) ?? []), before]);
      next.set(before, [...(next.get(before) ?? []), id]);
    }
  }
  let most: FocusEntry[] = [];
  for (const [id, focus] of left) {
    left.delete(id);
    const piece = [focus];
    for (const { id: from } of piece) {
      for (const other of next.get(from) ?? []) {
        const more = left.get(other);
        if (!more) continue;
        left.delete(other);
        piece.push(more);
      }
    }
    if (piece.length > most.length) most = piece;
  }
  if (most.length === 0) return null;
  const boxes = most.map(boxOf);
  const box = {
    left: Math.min(...boxes.map((one) => one.left)),
    top: Math.min(...boxes.map((one) => one.top)),
    right: Math.max(...boxes.map((one) => one.right)),
    bottom: Math.max(...boxes.map((one) => one.bottom)),
  };
  return { box, top: most.reduce((first, focus) => (focus.y < first.y ? focus : first)) };
}
