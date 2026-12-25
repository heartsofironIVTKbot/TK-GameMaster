// The kinds of mods, in the same words everywhere. The bot says the same in
// its mods posts and has the same list (bot.py.py, KNOWN_MODS): keep them
// identical.

export type ModKind = "main" | "sub" | "addon";

/** What add-ons go on top of. Other values are a mod's Workshop number or
 * library key, "game" for the plain game, and null for a main mod. */
export const ANY_MOD = "any";

/** `text`: about one of them. `many`: under a heading over several. */
export const KINDS: Record<ModKind, { label: string; plural: string; text: string; many: string }> = {
  main: {
    label: "Main mod", plural: "Main mods",
    text: "Changes the whole game: its own nations, focus trees and often its own map. You play with one at a time.",
    many: "They change the whole game: their own nations, focus trees and often their own map. You play with one at a time.",
  },
  sub: {
    label: "Sub-mod", plural: "Sub-mods",
    text: "Made for one other mod, to change it or add to it. It only works together with that mod.",
    many: "They are made for one other mod, to change it or add to it. They only work together with that mod.",
  },
  addon: {
    label: "Add-on", plural: "Add-ons",
    text: "Brings something extra, like new nations or events. It isn't tied to one mod, so it can go with any of them, or with the plain game.",
    many: "They bring something extra, like new nations or events. They aren't tied to one mod, so they can go with any of them, or with the plain game.",
  },
};

export const kindOf = (parent: string | null): ModKind => (parent === null ? "main" : parent === ANY_MOD ? "addon" : "sub");

export interface KnownMod {
  name: string;
  parent: string | null;
  /** Where the list doesn't have what it goes on top of. */
  parentName?: string;
}

/** By Workshop number: what the modes' usual lists have, and mods that don't
 * say themselves what they are. */
export const KNOWN_MODS: Readonly<Record<string, KnownMod>> = {
  "820260968": { name: "The Road to 56", parent: null },
  "2790635823": { name: "The Road to 56 RP", parent: "820260968" },
  "3342783457": { name: "TommyKay R56RP Submod", parent: "2790635823" },
  "1521695605": { name: "Kaiserreich", parent: null },
  "3820086060": { name: "Kaiserreich FFA", parent: "1521695605" },
  "2777392649": { name: "Millennium Dawn", parent: null },
  "1827273767": { name: "Novum Vexillum", parent: null },
  "3350890356": { name: "The Fire Rises", parent: null },
  "3780172444": { name: "TFR MP Submod", parent: "3350890356" },
  "2559317737": { name: "Their Finest Bruh", parent: null },
  "3642935694": { name: "Their Finest Cope", parent: "2559317737" },
  "2566601386": { name: "Hearts of Oak 2", parent: null },
  "3516496049": { name: "Horstorical Multiplayer 2", parent: null },
  "3765324616": { name: "BFFU 2", parent: null },
  "2265420196": { name: "Old World Blues", parent: null },
  "1826643372": { name: "Equestria at War", parent: null },
  "1314446921": { name: "Lord of the Rings Mod", parent: null },
  "3274762952": { name: "Releasable RP States", parent: ANY_MOD },
  "1186201730": { name: "Doomsday series: Zombies", parent: ANY_MOD },
  "2220318569": { name: "Doomsday series: Leviathan", parent: ANY_MOD },
  "3820476687": { name: "Doomsday series: Core", parent: ANY_MOD },
};

/** Said the same way in lists. `parentName`: null when it isn't known. */
export const kindText = (kind: ModKind, parentName: string | null): string =>
  kind === "sub" && parentName ? `${KINDS.sub.label} of ${parentName}` : KINDS[kind].label;

const workshopIdOf = (link: string) => (/steamcommunity\.com/i.test(link) ? /[?&]id=(\d{5,12})(?!\d)/.exec(link)?.[1] : undefined);

export interface ListedKind {
  /** Workshop number. */
  id: string;
  kind: ModKind;
  text: string;
  /** The mod it needs, when that isn't on the list. */
  lacks: string | null;
}

/** The kind of each mod on a game's list. Null: GameMaster doesn't know it. */
export function kindsOn(list: readonly { name: string; link: string }[], known: Readonly<Record<string, KnownMod>> = KNOWN_MODS): (ListedKind | null)[] {
  const names = new Map(list.map(({ name, link }) => [workshopIdOf(link) ?? "", name.trim()]));
  return list.map(({ link }) => {
    const id = workshopIdOf(link) ?? "";
    const mod = known[id];
    if (!mod) return null;
    const kind = kindOf(mod.parent);
    if (kind !== "sub") return { id, kind, text: kindText(kind, null), lacks: null };
    const parent = mod.parent === "game" ? "the plain game" : known[mod.parent!]?.name ?? mod.parentName ?? null;
    return { id, kind, text: kindText(kind, names.get(mod.parent!) || parent), lacks: mod.parent === "game" || names.has(mod.parent!) ? null : parent };
  });
}
