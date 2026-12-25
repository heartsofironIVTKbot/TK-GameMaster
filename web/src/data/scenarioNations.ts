/**
 * Per-scenario nation data, loaded on demand.
 *
 * Each ``scenarios/*.json`` file (scraped by ``scripts/hoi4_scraper.py``) is
 * its own chunk, fetched only when a page asks for that scenario. Together
 * they are about 17 MB, so bundling them all into one page made phones slow
 * and could crash the tab. The light metadata (labels, map URLs, tag
 * aliases) stays in ``scenarioData.ts``, which has no JSON imports.
 *
 * Use ``useScenarioNations(id)`` in components: it starts the load and
 * re-renders once the data is in. ``getCountryData`` is synchronous and
 * serves the deterministic placeholder until then.
 */

import { useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_SCENARIO,
  buildFallback,
  isCustomScenario,
  placeholderFlag,
  placeholderPortrait,
  scenarioOf,
  type CountryScenarioData,
  type ModeScenarioId,
  type ScenarioId,
} from "./scenarioData";
import { loadShipped, type ScenarioNations } from "./scenarioFiles";
import { shownAddress, shownPicture, type SavedScenario } from "@/lib/customMaps/savedMap";
import { fetchSoon } from "@/lib/fetchSoon";
import { editionOf } from "@/lib/mapEditions/editionOf";

export type { ScenarioNations };

const loaded = new Map<ScenarioId, ScenarioNations>();
const pending = new Map<ScenarioId, Promise<ScenarioNations>>();
const listeners = new Set<() => void>();

/** Milliseconds until the map as it came with the site will do. */
const PATIENCE = 6000;

/** A host's own map, or an edition of a built-in one. Pictures its mods don't
 * have get a stand-in. */
async function loadSaved(id: string, ask: (address: string) => Promise<Response> = fetch): Promise<ScenarioNations> {
  const answer = await ask(`${shownAddress(id)}/nations`);
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  const data = (await answer.json()) as SavedScenario;
  for (const nation of Object.values(data.nations)) {
    nation.flagUrl = shownPicture(nation.flagUrl) || placeholderFlag(nation.tag);
    nation.leader.portraitUrl = shownPicture(nation.leader.portraitUrl) || placeholderPortrait(nation.leader.name, nation.tag);
    for (const spirit of nation.nationalSpirits) if (spirit.iconUrl) spirit.iconUrl = shownPicture(spirit.iconUrl);
  }
  return { ...data, savedId: id };
}

/** The newest edition of a built-in map; whatever goes wrong with that, the
 * map as it came with the site. */
async function loadBuiltIn(id: ModeScenarioId): Promise<ScenarioNations> {
  const edition = await editionOf(id);
  if (edition) {
    try {
      return await loadSaved(edition, (address) => fetchSoon(address, PATIENCE));
    } catch (error) {
      console.warn(`Could not load the newest ${id} nations`, error);
    }
  }
  return loadShipped(id);
}

/** Load (once) and cache a scenario's nations. A failed load can be retried. */
export function loadScenarioNations(id: ScenarioId): Promise<ScenarioNations> {
  const ready = loaded.get(id);
  if (ready) return Promise.resolve(ready);
  const inFlight = pending.get(id);
  if (inFlight) return inFlight;
  const promise = (isCustomScenario(id) ? loadSaved(id.slice("custom:".length)) : loadBuiltIn(id))
    .then((data) => {
      loaded.set(id, data);
      pending.delete(id);
      for (const listener of listeners) listener();
      return data;
    })
    .catch((error: unknown) => {
      pending.delete(id);
      throw error;
    });
  pending.set(id, promise);
  return promise;
}

/** The cached nations for a scenario, or null when not loaded yet. */
export function peekScenarioNations(id: ScenarioId | null | undefined): ScenarioNations | null {
  return id ? loaded.get(id) ?? null : null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A scenario's nations: null until loaded (and for a null id). */
export function useScenarioNations(id: ScenarioId | null | undefined): ScenarioNations | null {
  const data = useSyncExternalStore(
    subscribe,
    () => peekScenarioNations(id),
    () => null,
  );
  useEffect(() => {
    if (!id) return;
    loadScenarioNations(id).catch((error: unknown) => {
      console.warn(`Could not load the ${id} nation data`, error);
    });
  }, [id]);
  return data;
}

/** Resolve the scenario data for a tag: scraped entry first, then defaults.
 *
 * ``tag`` is the MAP feature tag (always the canonical map's). Scenarios
 * whose country tags differ (the modern variants) remap it through
 * ``tagAliases`` before the lookup, so clicking mainland China shows PRC
 * data instead of NV/TFR's Taiwan (CHI) entry. Until the scenario's data has
 * loaded (see ``useScenarioNations``) this returns the placeholder.
 *
 * Pass the hook's result as ``data`` inside a memo so the memo depends on
 * it; without it the module cache is read.
 */
export function getCountryData(
  tag: string,
  name?: string,
  scenario: ScenarioId = DEFAULT_SCENARIO,
  data?: ScenarioNations | null,
): CountryScenarioData {
  const key = scenarioOf(scenario).tagAliases?.[tag] ?? tag;
  const scraped = (data ?? loaded.get(scenario))?.nations[key];
  if (scraped) return scraped;
  return buildFallback(tag, (name ?? key).trim() || tag);
}
