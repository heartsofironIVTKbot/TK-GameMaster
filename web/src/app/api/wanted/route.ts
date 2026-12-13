import { DatabaseConfigError } from "@/lib/db";
import { getHostStatus, hostStatusError } from "@/lib/hostAuth";
import { WantedError, applyWantedAction } from "@/lib/wanted";

/**
 * POST /api/wanted   (hosts; docs/wanted-system.md)
 *
 *   {action: "kill", payload: WantedKillPayload}       — record a kill (killer, helpers, losing side)
 *   {action: "adjust", payload: WantedAdjustPayload}   — add or remove stars and/or commends
 *   {action: "set", payload: WantedSetPayload}         — set a player's stars (their starting rating)
 *   {action: "reverse", payload: WantedReversePayload} — undo an entry (a kill as a whole)
 *
 * Every action needs a reason. Stars change at once; commends are queued for
 * the bot as ordinary moderation requests and show as paid once it answers.
 */
export async function POST(request: Request) {
  const status = await getHostStatus();
  if (status.status !== "ok") return hostStatusError(status);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null) return Response.json({ error: "Invalid request" }, { status: 400 });
  try {
    const result = await applyWantedAction(status.host, body as Record<string, unknown>);
    return Response.json(result);
  } catch (error) {
    if (error instanceof WantedError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof DatabaseConfigError) return Response.json({ error: error.message }, { status: 503 });
    console.error("[wanted] action failed:", error);
    return Response.json({ error: "Couldn't save that — try again." }, { status: 500 });
  }
}
