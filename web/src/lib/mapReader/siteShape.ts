// Turns a finished map into exactly what the live map page already loads:
// the outline file, the nation data and the capitals.
import { colorResources, type ResourceInfo } from "../../data/resources.ts";
import type { CountryScenarioData, IdeologyInfo } from "../../data/scenarioData.ts";
import type { CustomMap, MapCollection } from "./customMap.ts";

/** Every map on the site is this wide, whatever size the mod's picture is. */
const SITE_WIDTH = 1408;
/** Open on the nations when they are further than this off the middle. */
const OFF_MIDDLE = 0.04;

export interface SiteMap {
  map: MapCollection;
  scenario: { nations: Record<string, CountryScenarioData>; ideologies: Record<string, IdeologyInfo>; resources: Record<string, ResourceInfo> };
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
  const { width, height } = custom.size;
  const middle = middleOfNations(custom.map);
  const offMiddle = middle && Math.max(Math.abs(middle[0] / width - 0.5), Math.abs(middle[1] / height - 0.5)) > OFF_MIDDLE;
  return {
    map: {
      type: "FeatureCollection",
      world_bounds: [0, 0, ...place([width, height])],
      ...(offMiddle && { open_at: place(middle) }),
      features: custom.map.features.map((feature) => ({
        ...feature,
        geometry: {
          type: "MultiPolygon",
          coordinates: feature.geometry.coordinates.map((polygon) => polygon.map((ring) => ring.map(place))),
        },
      })),
    },
    scenario: { nations, ideologies: custom.ideologies, resources: colorResources(custom.resources) },
    capitals: Object.fromEntries(Object.entries(custom.capitals).map(([tag, point]) => [tag, place(point)])),
  };
}

/** The middle of the land that belongs to someone. A mod about one part of
 * its world leaves the rest empty. */
function middleOfNations({ features }: MapCollection): [number, number] | null {
  let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { properties, geometry } of features) {
    if (properties.slot_key === null) continue;
    for (const [outline] of geometry.coordinates) {
      for (const [x, y] of outline) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
    }
  }
  return left < right ? [(left + right) / 2, (bottom + top) / 2] : null;
}
