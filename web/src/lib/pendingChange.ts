import { coopPromotions } from "@/lib/coopPromote";
import { reservationLookup } from "@/lib/reservationMatch";
import type { LobbyReservation } from "@/lib/types";

/**
 * A player's own click (reserve, switch, leave), shown on their map while the
 * server saves it. It lies over the lobby as the server last sent it, so it
 * goes by itself the moment the server shows something else for this player,
 * and never covers another player's nation. Client-safe, pure.
 */

export interface PendingChange {
  threadId: string;
  kind: "reserve" | "switch" | "leave";
  userId: string;
  /** What the player held when they clicked. */
  from: string[];
  /** The nation they want, and their entry on it. Null: leaving. */
  to: { nation: { tag: string; slot_key?: string | null; name: string }; entry: LobbyReservation } | null;
  /** The nation the server keeps for them until it's saved (their 30-second hold). */
  held: string | null;
}

/** The slots a player holds. */
export function slotsOf(reservations: readonly LobbyReservation[], userId: string): string[] {
  return reservations.filter((entry) => String(entry.user_id) === userId).map((entry) => entry.slot_key).sort();
}

/** The server still shows this player where they were when they clicked. */
export function notYetSaved(reservations: readonly LobbyReservation[], change: PendingChange): boolean {
  return slotsOf(reservations, change.userId).join("\u0000") === [...change.from].sort().join("\u0000");
}

/** The server's lobby is as the player wanted it. */
export function isDone(reservations: readonly LobbyReservation[], change: PendingChange): boolean {
  if (!change.to) return slotsOf(reservations, change.userId).length === 0;
  return String(reservationLookup(reservations).main(change.to.nation)?.user_id ?? "") === change.userId;
}

/** The lobby as it will be once the change is saved (the same rules as /api/reserve). */
export function withChange(reservations: LobbyReservation[], change: PendingChange): LobbyReservation[] {
  if (!notYetSaved(reservations, change)) return reservations;
  const others = reservations.filter((entry) => String(entry.user_id) !== change.userId);
  // Someone else was faster: show that.
  if (change.to && reservationLookup(others).main(change.to.nation)) return reservations;
  // Leaving a nation: its first co-op takes over.
  const taken = new Map(others.map((entry) => [entry.slot_key, String(entry.user_id)]));
  const moved = new Map(coopPromotions(taken, change.from).map((move) => [move.from, move.to]));
  const list = moved.size ? others.map((entry) => ({ ...entry, slot_key: moved.get(entry.slot_key) ?? entry.slot_key })) : others;
  return change.to ? [...list, change.to.entry] : list;
}
