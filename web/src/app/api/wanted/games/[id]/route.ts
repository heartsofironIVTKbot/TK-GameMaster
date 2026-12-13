import { connection } from "next/server";
import { DatabaseConfigError } from "@/lib/db";
import { getHostStatus } from "@/lib/hostAuth";
import { gameGuildOf } from "@/lib/scheduleStore";
import { getWantedBoard } from "@/lib/wanted";

/**
 * GET /api/wanted/games/<game id>
 *
 * A Wanted game's board: every reserved nation's stars, bounty and what's
 * left of it. Public, like the map. Hosts of that game's server also get the
 * players' own stars and the roster (the kill form). 404 = not a Wanted game.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!/^\d{5,25}$/.test(id)) return Response.json({ error: "Invalid game id" }, { status: 400 });
  try {
    const [status, gameGuild] = await Promise.all([getHostStatus(), gameGuildOf(id)]);
    const host = status.status === "ok" ? status.host : null;
    const guildId = gameGuild ?? host?.guild_id ?? null;
    if (guildId === null) return Response.json({ error: "Not a Wanted game" }, { status: 404 });
    const forHost = Boolean(host && host.guild_id === guildId);
    const board = await getWantedBoard(id, guildId, forHost);
    if (!board) return Response.json({ error: "Not a Wanted game" }, { status: 404 });
    return Response.json({ board, host: forHost }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DatabaseConfigError) return Response.json({ error: error.message }, { status: 503 });
    console.error("[wanted] board failed:", error);
    return Response.json({ error: "Database unavailable" }, { status: 503 });
  }
}
