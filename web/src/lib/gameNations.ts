import { botNationName } from "@/lib/botNation";
import { nationLists, readGameMap, slotOnMap, type NationLists } from "@/lib/customMaps/gameMap";
import { moderationOptions } from "@/lib/playerIndex";

export interface GameNations {
  /** Null while the bot's lists can't be read. */
  lists: NationLists | null;
  /** The bot's name for a nation of the live map (co-op endings stay). Null:
   * it isn't playable in this game. */
  slotOf(tag: string | null, slot: string): string | null;
}

/** A game's nations: its own map's, else its mode's. */
export async function gameNations(guildId: string | undefined, mode: string | null, customMap: unknown): Promise<GameNations> {
  const map = readGameMap(customMap);
  if (map) return { lists: nationLists(map), slotOf: (tag, slot) => slotOnMap(map, tag, slot) };
  const lists = (await moderationOptions(guildId).catch(() => null))?.mode_nations?.[mode ?? ""] ?? null;
  return { lists, slotOf: (tag, slot) => botNationName(lists, tag, slot) };
}
