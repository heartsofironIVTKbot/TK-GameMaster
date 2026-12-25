"use client";

// A map's focus trees: which nation has one, and fetching it. Those of the
// built-in maps come from scripts/build-focus-trees.mjs and are cached for
// good, as their names change with what is in them. Those of a host's own map,
// and of a built-in map made again since, were saved with it.
import { useEffect, useSyncExternalStore } from "react";
import { isCustomScenario, scenarioOf, type ScenarioId } from "@/data/scenarioData";
import { loadScenarioNations, peekScenarioNations } from "@/data/scenarioNations";
import { pictureAddress, shownPicture, treeAddress } from "@/lib/customMaps/savedMap";
import { fetchSoon } from "@/lib/fetchSoon";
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

interface Trees {
  /** The saved map they are with; null: they came with the site. */
  savedId: string | null;
  tags: TreeIndex;
}

const indexes = new Map<ScenarioId, Trees>();
const listeners = new Set<() => void>();
const loaded = new Map<string, Promise<unknown>>();

/** Milliseconds: after that the trees that came with the site, or "try again". */
const PATIENCE = 10_000;

const SAVED_TREE = /^\/maps\/saved\/([^/]+)\/tree\//;

/** Where the pictures of the tree in `file` are. */
export function focusPictures(file: string): (name: string) => string {
  const id = SAVED_TREE.exec(file)?.[1];
  return id ? (name) => shownPicture(pictureAddress(id, name)) : (name) => `${FOLDER}/icons/${name}.webp`;
}

function setTrees(scenario: ScenarioId, trees: Trees): void {
  indexes.set(scenario, trees);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const shippedTrees = async (scenario: ScenarioId): Promise<Trees> => ({ savedId: null, tags: (await INDEXES[scenario]?.())?.default ?? {} });

async function loadTrees(scenario: ScenarioId): Promise<Trees> {
  const { savedId, trees } = await loadScenarioNations(scenario);
  return savedId && (trees || isCustomScenario(scenario)) ? { savedId, tags: trees?.places ?? {} } : shippedTrees(scenario);
}

/** A built-in map's newest trees can't be had: those that came with the site
 * are better than none. */
function withoutSaved(savedId: string): void {
  for (const [scenario, trees] of indexes) {
    if (trees.savedId === savedId && !isCustomScenario(scenario)) void shippedTrees(scenario).then((shipped) => setTrees(scenario, shipped), () => {});
  }
}

/** Which moment and mods the trees show, where they were saved with the map. */
export function savedNote(scenario: ScenarioId): string | null {
  if (isCustomScenario(scenario)) return peekScenarioNations(scenario)?.trees?.note ?? "";
  return indexes.get(scenario)?.savedId ? (peekScenarioNations(scenario)?.trees?.note ?? null) : null;
}

/** The file of a nation's tree; null while that isn't known, or when it has none. */
export function useFocusFile(scenario: ScenarioId, tag: string): string | null {
  const trees = useSyncExternalStore(subscribe, () => indexes.get(scenario) ?? null, () => null);
  useEffect(() => {
    // Without the list there is no button; the next nation tries again.
    if (!indexes.has(scenario)) loadTrees(scenario).then((found) => setTrees(scenario, found), () => {});
  }, [scenario, tag]);
  const file = trees?.tags[scenarioOf(scenario).tagAliases?.[tag] ?? tag];
  if (!file) return null;
  return trees.savedId ? treeAddress(trees.savedId, file) : `${FOLDER}/${scenario}/${file}.json`;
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
  const loading = (SAVED_TREE.test(file) ? fetchSoon(file, PATIENCE) : fetch(file)).then((response) => {
    if (response.status === 404) throw new TreeIsGone("This page is older than the site's focus trees.");
    if (!response.ok) throw new Error(`The focus tree could not be loaded (${response.status}).`);
    return response.json() as Promise<T>;
  });
  loaded.set(file, loading);
  loading.catch(() => {
    loaded.delete(file);
    const saved = SAVED_TREE.exec(file)?.[1];
    if (saved) withoutSaved(saved);
  });
  return loading;
}
