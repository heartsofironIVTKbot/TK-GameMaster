// Which edition of a built-in map this page shows. Asked once per page.
import type { MapWithTrees } from "../mapVersions.ts";

/** A map must never wait long for this: it can do without. */
const PATIENCE = 4000;

let asked: Promise<Partial<Record<MapWithTrees, string>>> | null = null;

async function ask(): Promise<Partial<Record<MapWithTrees, string>>> {
  try {
    const answer = await fetch("/api/map-editions", { signal: AbortSignal.timeout(PATIENCE) });
    return answer.ok ? await answer.json() : {};
  } catch {
    return {};
  }
}

/** The id it is saved under; null: the map as it came with the site. */
export async function editionOf(map: MapWithTrees): Promise<string | null> {
  asked ??= ask();
  return (await asked)[map] ?? null;
}
