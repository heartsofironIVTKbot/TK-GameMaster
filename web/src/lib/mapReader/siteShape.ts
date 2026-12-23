// Turns a finished map into exactly what the live map page already loads:
// the outline file, the nation data and the capitals.
import type { CountryScenarioData, IdeologyInfo } from "../../data/scenarioData.ts";
import type { CustomMap, MapCollection } from "./customMap.ts";

/** Every map on the site is this wide, whatever size the mod's picture is. */
const SITE_WIDTH = 1408;

export interface SiteMap {
  map: MapCollection;
  scenario: { nations: Record<string, CountryScenarioData>; ideologies: Record<string, IdeologyInfo> };
  capitals: Record<string, [number, number]>;
}

/** Stand-ins for nations whose flag or portrait the mod does not have. */
export interface MissingPictures {
  flag: (tag: string) => string;
  portrait: (leaderName: string, tag: string) => string;
}

/** `urlOf` says where a game picture is served. */
export function toSiteMap(custom: CustomMap, urlOf: (gamePath: string) => string, missing: MissingPictures): SiteMap {
  const scale = SITE_WIDTH / custom.size.width;
  // Three decimals keep every corner exact at the usual size.
  const place = ([x, y]: readonly [number, number]): [number, number] => [+(x * scale).toFixed(3), +(y * scale).toFixed(3)];

  const nations: Record<string, CountryScenarioData> = {};
  for (const [tag, nation] of Object.entries(custom.nations)) {
    nations[tag] = {
      name: nation.name,
      tag,
      flagUrl: nation.flag ? urlOf(nation.flag) : missing.flag(tag),
      leader: {
        name: nation.leaderName,
        portraitUrl: nation.portrait ? urlOf(nation.portrait) : missing.portrait(nation.leaderName, tag),
      },
      ideology: {
        name: nation.ideology.name,
        rulingPartyShare: nation.ideology.share,
        // Parties without any support are listed too, at 0%.
        breakdown: Object.fromEntries(Object.keys(custom.ideologies).map((key) => [key, nation.ideology.breakdown[key] ?? 0])),
      },
      stability: nation.stability,
      warSupport: nation.warSupport,
      nationalSpirits: nation.spirits.map(({ icon, ...spirit }) => (icon ? { ...spirit, iconUrl: urlOf(icon) } : spirit)),
      industry: nation.industry,
      resources: nation.resources,
      armedForces: nation.armedForces,
    };
  }
  return {
    map: {
      type: "FeatureCollection",
      features: custom.map.features.map((feature) => ({
        ...feature,
        geometry: {
          type: "MultiPolygon",
          coordinates: feature.geometry.coordinates.map((polygon) => polygon.map((ring) => ring.map(place))),
        },
      })),
    },
    scenario: { nations, ideologies: custom.ideologies },
    capitals: Object.fromEntries(Object.entries(custom.capitals).map(([tag, point]) => [tag, place(point)])),
  };
}
