/**
 * The nation data files that come with the site, one per map, and what is in
 * them. No React in here: the server reads them too (lib/mapEditions).
 */
import type { SavedTrees } from "@/lib/customMaps/savedMap";
import type { ResourceInfo } from "./resources";
import type { CountryScenarioData, IdeologyInfo, ModeScenarioId } from "./scenarioData";

export interface ScenarioNations {
  /** Scraped nations keyed by the scenario's own country tag. */
  nations: Record<string, CountryScenarioData>;
  /** Ruling-party registry (scraped ``common/ideologies``): names + colours
      for the ideology wheel. Absent on legacy datasets: the drawer falls
      back to the four vanilla families. */
  ideologies?: Record<string, IdeologyInfo>;
  /** The map's own resources. Absent: the game's usual seven. */
  resources?: Record<string, ResourceInfo>;
  /** Custom maps and other worlds bring their capitals; the others are in mapCapitals.json. */
  capitals?: Record<string, number[]>;
  /** Focus trees that are stored with the nations; those that come with the site
   * are in data/focusTrees. */
  trees?: SavedTrees;
  /** Tags of nations the newest version of the map's mods no longer has. */
  gone?: string[];
  /** Where these were loaded from, when that is a saved map. */
  savedId?: string;
}

type JsonModule = { default: unknown };

// One literal import per file, so the bundler makes one chunk per scenario.
const LOADERS: Record<ModeScenarioId, () => Promise<JsonModule>> = {
  vanilla_1936: () => import("./scenarios/vanilla_1936.json"),
  road_to_56: () => import("./scenarios/road_to_56.json"),
  road_to_56_tk: () => import("./scenarios/road_to_56_tk.json"),
  kaiserreich: () => import("./scenarios/kaiserreich.json"),
  modern_md: () => import("./scenarios/modern_md.json"),
  modern_nv: () => import("./scenarios/modern_nv.json"),
  modern_tfr: () => import("./scenarios/modern_tfr.json"),
  tfb: () => import("./scenarios/tfb.json"),
  oak: () => import("./scenarios/oak.json"),
  horst: () => import("./scenarios/horst.json"),
  bffu: () => import("./scenarios/bffu.json"),
  old_world_blues: () => import("./scenarios/old_world_blues.json"),
  equestria: () => import("./scenarios/equestria.json"),
  lord_of_the_rings: () => import("./scenarios/lord_of_the_rings.json"),
};

/** The files are ``{ nations, ideologies }``, other worlds also have resources
 * and capitals; older datasets are flat tag maps. */
function normalise(raw: unknown): ScenarioNations {
  const data = raw as Partial<ScenarioNations>;
  if (data && typeof data === "object" && data.nations && typeof data.nations === "object") {
    return { ...data, nations: data.nations };
  }
  return { nations: (raw ?? {}) as Record<string, CountryScenarioData> };
}

/** A built-in map's nations as they came with the site. */
export const loadShipped = async (id: ModeScenarioId): Promise<ScenarioNations> => normalise((await LOADERS[id]()).default);
