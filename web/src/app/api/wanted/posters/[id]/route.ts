import { connection } from "next/server";
import { currentGuildId } from "@/lib/currentGuild";
import { DatabaseConfigError } from "@/lib/db";
import { gameGuildOf } from "@/lib/scheduleStore";
import { getWantedPoster } from "@/lib/wanted";

/**
 * GET /api/wanted/posters/<discord id>[?game=<game id>]   (public, like the map)
 *
 * A player's Wanted poster: their own stars (no tier name), bounties
 * collected, kills, assists, times killed and kills by nation. `poster: null`
 * when they've never been in Wanted. `game` reads that game's server;
 * without it, the viewer's current server.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!/^\d{5,25}$/.test(id)) return Response.json({ error: "Invalid player id" }, { status: 400 });
  const game = new URL(request.url).searchParams.get("game") ?? "";
  try {
    const guildId = (/^\d{5,25}$/.test(game) ? await gameGuildOf(game) : null) ?? (await currentGuildId());
    const poster = await getWantedPoster(id, guildId);
    return Response.json({ poster }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DatabaseConfigError) return Response.json({ error: error.message }, { status: 503 });
    console.error("[wanted] poster failed:", error);
    return Response.json({ error: "Database unavailable" }, { status: 503 });
  }
}
