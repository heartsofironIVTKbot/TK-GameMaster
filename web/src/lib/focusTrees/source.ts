"use client";

// The built-in maps' focus trees: which nation has one, and fetching it. The
// files come from scripts/build-focus-trees.mjs and are cached for good, as
// their names change with what is in them.
import { useEffect, useState } from "react";
import { scenarioOf, type ScenarioId } from "@/data/scenarioData";
import type { FocusTree } from "./types";

/** Tag → the name of its file. */
type TreeIndex = Record<string, string>;

const FOLDER = "/maps/focus";
/** The maps that have trees so far. */
const INDEXES: Partial<Record<string, () => Promise<{ default: TreeIndex }>>> = {
  road_to_56: () => import("@/data/focusTrees/road_to_56.json"),
};

const indexes = new Map<string, TreeIndex>();
const trees = new Map<string, Promise<FocusTree>>();

/** Where a picture of a tree is. */
export const focusPicture = (name: string) => `${FOLDER}/icons/${name}.webp`;

/** The file of a nation's tree; null while that isn't known, or when it has none. */
export function useFocusFile(scenario: ScenarioId, tag: string): string | null {
  const [index, setIndex] = useState<{ scenario: string; tags: TreeIndex } | null>(null);
  useEffect(() => {
    const load = INDEXES[scenario];
    if (!load || indexes.has(scenario)) return;
    let gone = false;
    load().then(
      ({ default: tags }) => {
        indexes.set(scenario, tags);
        if (!gone) setIndex({ scenario, tags });
      },
      // Without the list there is no button; the next nation tries again.
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [scenario, tag]);
  const tags = indexes.get(scenario) ?? (index?.scenario === scenario ? index.tags : undefined);
  const file = tags?.[scenarioOf(scenario).tagAliases?.[tag] ?? tag];
  return file ? `${FOLDER}/${scenario}/${file}.json` : null;
}

/** The site has newer trees than this page knows: only loading the page again helps. */
export class TreeIsGone extends Error {}

/** A tree, kept once it is here. A failed one can be asked for again. */
export function loadFocusTree(file: string): Promise<FocusTree> {
  const known = trees.get(file);
  if (known) return known;
  const loading = fetch(file).then((response) => {
    if (response.status === 404) throw new TreeIsGone("This page is older than the site's focus trees.");
    if (!response.ok) throw new Error(`The focus tree could not be loaded (${response.status}).`);
    return response.json() as Promise<FocusTree>;
  });
  trees.set(file, loading);
  loading.catch(() => trees.delete(file));
  return loading;
}
