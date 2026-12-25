// What is different between two versions of a map, in words a host can check:
// shown before a mod update replaces the map players see.
import type { CustomMap } from "../mapReader/customMap.ts";
import type { Nation } from "../mapReader/nations.ts";

export interface FieldChange {
  field: string;
  before: string;
  after: string;
}

export interface MapChanges {
  newNations: { tag: string; name: string }[];
  goneNations: { tag: string; name: string }[];
  /** States that belong to someone else now: the owners' names, and their tags. */
  states: { id: number; name: string; before: string; after: string; from: string | null; to: string | null }[];
  newStates: { id: number; name: string; owner: string; to: string | null }[];
  goneStates: { id: number; name: string }[];
  nations: { tag: string; name: string; changes: FieldChange[] }[];
  /** Nations drawn differently although they hold the same states. */
  redrawn: string[];
}

const NOBODY = "nobody";

const LABELS: Record<string, string> = {
  civilianFactories: "Civilian factories",
  militaryFactories: "Military factories",
  navalDockyards: "Naval dockyards",
  divisions: "Divisions",
  fieldManpower: "Soldiers in the field",
  totalWarships: "Warships",
  totalAircraft: "Aircraft",
};

const label = (key: string) => LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ");

function compareNations(before: Nation, after: Nation, redrawn: ReadonlySet<string>): FieldChange[] {
  const changes: FieldChange[] = [];
  const compare = (field: string, old: string | number | null, now: string | number | null) => {
    if (old !== now) changes.push({ field, before: String(old ?? "none"), after: String(now ?? "none") });
  };
  compare("Name", before.name, after.name);
  compare("Leader", before.leaderName || null, after.leaderName || null);
  compare("Ruling party", before.ideology.name, after.ideology.name);
  compare("Party support", `${before.ideology.share}%`, `${after.ideology.share}%`);
  compare("Stability", `${before.stability}%`, `${after.stability}%`);
  compare("War support", `${before.warSupport}%`, `${after.warSupport}%`);
  for (const group of ["industry", "armedForces", "resources"] as const) {
    const [old, now] = [before[group], after[group]] as unknown as Record<string, number>[];
    for (const key of new Set([...Object.keys(old), ...Object.keys(now)])) compare(label(key), old[key] ?? 0, now[key] ?? 0);
  }
  for (const [field, old, now] of [["Portrait", before.portrait, after.portrait], ["Flag", before.flag, after.flag]] as const) {
    if (old === now && now && redrawn.has(now)) changes.push({ field, before: "", after: "redrawn" });
    else compare(field, old, now);
  }

  const spirits = new Map(before.spirits.map((spirit) => [spirit.id, spirit]));
  for (const spirit of after.spirits) {
    const old = spirits.get(spirit.id);
    spirits.delete(spirit.id);
    if (!old) changes.push({ field: "Spirit added", before: "", after: spirit.name });
    else if (JSON.stringify(old) !== JSON.stringify(spirit)) changes.push({ field: "Spirit changed", before: old.name, after: spirit.name });
  }
  for (const spirit of spirits.values()) changes.push({ field: "Spirit removed", before: spirit.name, after: "" });
  return changes;
}

/** `redrawn`: pictures that look different under the same name. */
export function compareMaps(before: CustomMap, after: CustomMap, redrawn: ReadonlySet<string> = new Set()): MapChanges {
  const changes: MapChanges = { newNations: [], goneNations: [], states: [], newStates: [], goneStates: [], nations: [], redrawn: [] };
  const entry = ({ tag, name }: Nation) => ({ tag, name });
  const nameIn = (map: CustomMap, tag: string | null) => (tag ? map.nations[tag]?.name ?? tag : NOBODY);

  changes.newNations = Object.values(after.nations).filter((nation) => !before.nations[nation.tag]).map(entry);
  changes.goneNations = Object.values(before.nations).filter((nation) => !after.nations[nation.tag]).map(entry);

  /** Nations whose land changed for a reason already listed. */
  const moved = new Set<string | null>();
  for (const [id, state] of Object.entries(after.states)) {
    const old = before.states[id];
    if (old?.owner === state.owner) continue;
    moved.add(state.owner);
    if (!old) changes.newStates.push({ id: Number(id), name: state.name, owner: nameIn(after, state.owner), to: state.owner });
    else {
      moved.add(old.owner);
      changes.states.push({ id: Number(id), name: state.name, before: nameIn(before, old.owner), after: nameIn(after, state.owner), from: old.owner, to: state.owner });
    }
  }
  for (const [id, state] of Object.entries(before.states)) {
    if (after.states[id]) continue;
    moved.add(state.owner);
    changes.goneStates.push({ id: Number(id), name: state.name });
  }

  const drawn = new Map(before.map.features.map((feature) => [feature.properties.tag, feature]));
  for (const feature of after.map.features) {
    const { tag, name, color } = feature.properties;
    const old = drawn.get(tag);
    const nation = after.nations[tag];
    if (!old || !nation || !before.nations[tag]) continue;
    const fields = compareNations(before.nations[tag], nation, redrawn);
    if (old.properties.color !== color) fields.push({ field: "Color", before: old.properties.color, after: color });
    if (fields.length > 0) changes.nations.push({ tag, name, changes: fields });
    if (!moved.has(tag) && JSON.stringify(old.geometry) !== JSON.stringify(feature.geometry)) changes.redrawn.push(name);
  }
  return changes;
}

const count = (amount: number, one: string, many: string) => `${amount.toLocaleString("en")} ${amount === 1 ? one : many}`;
const names = (list: readonly string[]) => (list.length > 5 ? `${list.slice(0, 5).join(", ")} and ${list.length - 5} more` : list.join(", "));

/** The short version, one line per kind of change. Empty: nothing changed. */
export function describeChanges(changes: MapChanges): string[] {
  const lines: string[] = [];
  const add = (list: readonly string[], one: string, many: string) => {
    if (list.length > 0) lines.push(`${count(list.length, one, many)}: ${names(list)}`);
  };
  add(changes.newNations.map(({ name }) => name), "new nation", "new nations");
  add(changes.goneNations.map(({ name }) => name), "nation is gone", "nations are gone");
  add(changes.states.map((state) => `${state.name} (${state.before} → ${state.after})`), "state changed owner", "states changed owner");
  add(changes.newStates.map((state) => state.name), "new state", "new states");
  add(changes.goneStates.map((state) => state.name), "state is gone", "states are gone");
  add(changes.redrawn, "nation has new borders", "nations have new borders");
  const kinds = new Map<string, string[]>();
  for (const { name, changes: fields } of changes.nations) {
    for (const field of new Set(fields.map((change) => change.field))) kinds.set(field, [...(kinds.get(field) ?? []), name]);
  }
  for (const [field, nations] of kinds) lines.push(`${field}: ${names(nations)}`);
  return lines;
}
