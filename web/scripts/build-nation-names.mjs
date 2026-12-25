// The nations drawn on each built-in map, by the mod's own tags, with the names
// players reserve them by. Taken from the outlines, so run this after those
// change (from web\):
//
//   node scripts/build-nation-names.mjs
//
// Writes src/data/nationNames.json. Maps made again from the mod library
// (src/lib/mapEditions) keep exactly these nations and names.
import fs from "node:fs";
import path from "node:path";
import { MAPS, nationsOnMap, web } from "./builtInMaps.mjs";

const names = Object.fromEntries(
  Object.keys(MAPS).map((map) => [map, Object.fromEntries([...nationsOnMap(map)].filter(([, name]) => name !== "Void").sort(([a], [b]) => (a < b ? -1 : 1)))]),
);
const lines = Object.entries(names).map(([map, nations]) => ` ${JSON.stringify(map)}: ${JSON.stringify(nations)}`);
fs.writeFileSync(path.join(web, "src/data/nationNames.json"), `{\n${lines.join(",\n")}\n}\n`);
console.log(Object.entries(names).map(([map, nations]) => `${map} ${Object.keys(nations).length}`).join(", "));
