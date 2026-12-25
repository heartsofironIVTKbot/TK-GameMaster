"use client";

// A map's focus trees: which nation has one, and fetching it. Those of the
// built-in maps come from scripts/build-focus-trees.mjs and are cached for
// good, as their names change with what is in them. Those of a host's own map
// were saved with it.
import { useEffect, useState } from "react";
import { isCustomScenario, scenarioOf, type ScenarioId } from "@/data/scenarioData";
import { loadScenarioNations, peekScenarioNations } from "@/data/scenarioNations";
import { pictureAddress, treeAddress } from "@/lib/customMaps/savedMap";
import type { FocusGains, FocusTree } from "./types";

/** Tag → the name of its file. */
type TreeIndex = Record<string, string>;

const FOLDER = "/maps/focus";
/** Every map that comes with the site. */
const INDEXES: Partial<Record<string, () => Promise<{ default: TreeIndex }>>> = {
  vanilla_1936: () => import("@/data/focusTrees/vanilla_1936.json"),
  road_to_56: () => import("@/data/focusTrees/road_to_56.json"),
  road_to_56_tk: () => import("@/data/focusTrees/road_to_56_tk.json"),
  kaiserreich: () => import("@/data/focusTrees/kaiserreich.json"),
  modern_md: () => import("@/data/focusTrees/modern_md.json"),
  modern_nv: () => import("@/data/focusTrees/modern_nv.json"),
  modern_tfr: () => import("@/data/focusTrees/modern_tfr.json"),
  tfb: () => import("@/data/focusTrees/tfb.json"),
  oak: () => import("@/data/focusTrees/oak.json"),
  horst: () => import("@/data/focusTrees/horst.json"),
  bffu: () => import("@/data/focusTrees/bffu.json"),
  old_world_blues: () => import("@/data/focusTrees/old_world_blues.json"),
  equestria: () => import("@/data/focusTrees/equestria.json"),
  lord_of_the_rings: () => import("@/data/focusTrees/lord_of_the_rings.json"),
};

/** Whether any nation of this map has a tree. */
export const mapHasTrees = (scenario: ScenarioId) => scenario in INDEXES;

const indexes = new Map<string, TreeIndex>();
const loaded = new Map<string, Promise<unknown>>();

const CUSTOM_TREE = /^\/api\/custom-maps\/([^/]+)\/tree\//;

/** Where the pictures of the tree in `file` are. */
export function focusPictures(file: string): (name: string) => string {
  const id = CUSTOM_TREE.exec(file)?.[1];
  return id ? (name) => pictureAddress(id, name) : (name) => `${FOLDER}/icons/${name}.webp`;
}

const customTrees = async (scenario: ScenarioId) => ({ default: (await loadScenarioNations(scenario)).trees?.places ?? {} });

/** What a custom map says about its trees, once the page has one of them. */
export const customNote = (scenario: ScenarioId): string | null => (isCustomScenario(scenario) ? (peekScenarioNations(scenario)?.trees?.note ?? "") : null);

/** The file of a nation's tree; null while that isn't known, or when it has none. */
export function useFocusFile(scenario: ScenarioId, tag: string): string | null {
  const [index, setIndex] = useState<{ scenario: string; tags: TreeIndex } | null>(null);
  useEffect(() => {
    const load = isCustomScenario(scenario) ? () => customTrees(scenario) : INDEXES[scenario];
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
  if (!file) return null;
  return isCustomScenario(scenario) ? treeAddress(scenario.slice("custom:".length), file) : `${FOLDER}/${scenario}/${file}.json`;
}

/** The site has newer trees than this page knows: only loading the page again helps. */
export class TreeIsGone extends Error {}

/** A tree, kept once it is here. A failed one can be asked for again. */
export const loadFocusTree = (file: string) => load<FocusTree>(file);

/** What the focuses of the tree in `file` add up to: next to it. */
export const loadFocusGains = (file: string, name: string) => load<FocusGains>(file.replace(/[^/]*$/, `${name}.json`));

function load<T>(file: string): Promise<T> {
  const known = loaded.get(file);
  if (known) return known as Promise<T>;
  const loading = fetch(file).then((response) => {
    if (response.status === 404) throw new TreeIsGone("This page is older than the site's focus trees.");
    if (!response.ok) throw new Error(`The focus tree could not be loaded (${response.status}).`);
    return response.json() as Promise<T>;
  });
  loaded.set(file, loading);
  loading.catch(() => loaded.delete(file));
  return loading;
}
