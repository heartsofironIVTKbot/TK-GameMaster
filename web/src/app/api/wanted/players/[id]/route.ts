import { connection } from "next/server";
import { DatabaseConfigError } from "@/lib/db";
import { getHostStatus, hostStatusError } from "@/lib/hostAuth";
import { getWantedPlayer } from "@/lib/wanted";

/**
 * GET /api/wanted/players/<discord id>   (hosts)
 *
 * A player's stars and tier, their Wanted history (with each commend
 * payout's state) and the Wanted games they were in.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!/^\d{5,25}$/.test(id)) return Response.json({ error: "Invalid player id" }, { status: 400 });
  const status = await getHostStatus();
  if (status.status !== "ok") return hostStatusError(status);
  try {
    const player = await getWantedPlayer(id, status.host.guild_id);
    return Response.json({ player }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DatabaseConfigError) return Response.json({ error: error.message }, { status: 503 });
    console.error("[wanted] player failed:", error);
    return Response.json({ error: "Database unavailable" }, { status: 503 });
  }
}
