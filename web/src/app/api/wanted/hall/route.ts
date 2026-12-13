import { connection } from "next/server";
import { currentGuildId } from "@/lib/currentGuild";
import { DatabaseConfigError } from "@/lib/db";
import { getWantedHall } from "@/lib/wanted";

/**
 * GET /api/wanted/hall   (public, like the map)
 *
 * The viewer's current server's Wanted Hall of Fame: leaderboards (stars,
 * commends collected, kills, assists, times killed), records, and every
 * Wanted game with its kills in order.
 */
export async function GET() {
  await connection();
  try {
    const hall = await getWantedHall(await currentGuildId());
    return Response.json({ hall }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DatabaseConfigError) return Response.json({ error: error.message }, { status: 503 });
    console.error("[wanted] hall failed:", error);
    return Response.json({ error: "Database unavailable" }, { status: 503 });
  }
}
