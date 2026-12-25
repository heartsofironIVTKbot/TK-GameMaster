// A saved map, opened to change it: the same things on the page as for one
// that was just made, but from its own files instead of the mods.
import type { CustomMap, MapCollection, MapFeature } from "../mapReader/customMap.ts";
import type { ListedMap, SavedScenario } from "./savedMap.ts";

/** What the page needs of a map. Pictures are paths in the mod files, or the
 * addresses of a saved map's. */
export type ShownMap = Pick<CustomMap, "date" | "mods" | "map" | "neighbors" | "doubts"> & { nations: Record<string, ShownNation> };

export interface ShownNation {
  name: string;
  leaderName: string;
  flag: string | null;
  portrait: string | null;
  spirits: readonly { icon: string | null }[];
}

export function openSaved({ date, mods, nations }: Pick<ListedMap, "date" | "mods" | "nations">, drawing: MapCollection, scenario: SavedScenario): ShownMap {
  const gameColors = new Map(nations.map(({ tag, gameColor }) => [tag, gameColor]));
  const features = drawing.features.map((feature): MapFeature => {
    const properties = { ...feature.properties, color: gameColors.get(feature.properties.tag) ?? feature.properties.color };
    delete properties.painted;
    return { ...feature, properties };
  });
  const world = { ...drawing, features };
  delete world.water;
  return {
    date, mods, map: world, neighbors: findBordering(features), doubts: [],
    nations: Object.fromEntries(nations.map(({ tag, name }) => {
      const { flagUrl, leader, nationalSpirits } = scenario.nations[tag];
      return [tag, { name, leaderName: leader.name, flag: flagUrl || null, portrait: leader.portraitUrl || null, spirits: nationalSpirits.map(({ iconUrl }) => ({ icon: iconUrl ?? null })) }];
    })),
  };
}

/** Tag → the nations it shares a border with. Both sides of a border are drawn
 * through the same points; a single one is only a corner. */
export function findBordering(features: readonly MapFeature[]): Record<string, string[]> {
  const nations = features.filter((feature) => feature.properties.slot_key !== null);
  const holder = new Map<string, number[]>();
  nations.forEach(({ geometry }, index) => {
    for (const polygon of geometry.coordinates) {
      for (const ring of polygon) {
        for (const [x, y] of ring) {
          const key = `${x},${y}`;
          const others = holder.get(key);
          if (!others) holder.set(key, [index]);
          else if (!others.includes(index)) others.push(index);
        }
      }
    }
  });
  const shared = new Map<number, number>();
  for (const here of holder.values()) for (const one of here) for (const other of here) if (one !== other) shared.set(one * nations.length + other, (shared.get(one * nations.length + other) ?? 0) + 1);
  const bordering: Record<string, string[]> = Object.fromEntries(nations.map(({ properties }) => [properties.tag, []]));
  for (const [pair, points] of shared) if (points > 1) bordering[nations[Math.floor(pair / nations.length)].properties.tag].push(nations[pair % nations.length].properties.tag);
  for (const others of Object.values(bordering)) others.sort();
  return bordering;
}
