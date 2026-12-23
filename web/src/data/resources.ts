/** A resource as a nation's panel shows it. */
export interface ResourceInfo {
  name: string;
  color: string;
}

/** The game's own seven, in the game's order. */
export const USUAL_RESOURCES: Record<string, ResourceInfo> = {
  oil: { name: "Oil", color: "#38bdf8" },
  aluminum: { name: "Aluminum", color: "#cbd5e1" },
  rubber: { name: "Rubber", color: "#4ade80" },
  tungsten: { name: "Tungsten", color: "#a78bfa" },
  steel: { name: "Steel", color: "#facc15" },
  chromium: { name: "Chromium", color: "#fb7185" },
  coal: { name: "Coal", color: "#71717a" },
};

const MORE_COLORS = ["#2dd4bf", "#fb923c", "#f472b6", "#a3e635", "#818cf8", "#c2a27c"];

/** Colors for a map's resources. The game's own keep theirs, whatever the mod
 * calls them; the mod's own get the ones that are left. */
export function colorResources(names: Readonly<Record<string, string>>): Record<string, ResourceInfo> {
  const taken = new Set(Object.keys(names).map((key) => USUAL_RESOURCES[key]?.color));
  const free = [...Object.values(USUAL_RESOURCES).map(({ color }) => color).filter((color) => !taken.has(color)), ...MORE_COLORS];
  let next = 0;
  return Object.fromEntries(
    Object.entries(names).map(([key, name]) => [key, { name, color: USUAL_RESOURCES[key]?.color ?? free[next++ % free.length] }]),
  );
}
