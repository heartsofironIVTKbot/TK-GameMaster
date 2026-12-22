import type { NextRequest } from "next/server";
import { recordAudit } from "@/lib/auditLog";
import { currentGuildId } from "@/lib/currentGuild";
import { DatabaseConfigError } from "@/lib/db";
import { getHostStatus } from "@/lib/hostAuth";
import { NameSyncError, syncPlayerName } from "@/lib/nameSync";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { createSession, getSession } from "@/lib/session";

/**
 * POST /api/players/<discord_id>/name-sync   body: { guild_id? }
 *
 * The player's name on the site becomes their Discord name on the server
 * (lib/nameSync.ts). The player can sync their own name (on any server
 * they're in: `guild_id`, the profile page's server); Host Management can
 * sync anyone's on the server the host pages work on.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{15,25}$/.test(id)) return Response.json({ error: "Invalid player id" }, { status: 400 });
  const session = await getSession();
  // Only for Host Management (and the preview): a player syncing their own name needn't be a host.
  const status = await getHostStatus().catch(() => null);
  const host = status?.status === "ok" ? status.host : null;
  // The preview has no login: its demo host is the viewer.
  const viewerId = session?.discord_id ?? (isSchedulerDemo() ? (host?.discord_id ?? null) : null);
  if (!viewerId) return Response.json({ error: "Log in with Discord first" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { guild_id?: unknown };
  const self = viewerId === id;
  let guildId: string;
  let actorName = session?.username ?? host?.username ?? "A player";
  if (self) {
    guildId = typeof body.guild_id === "string" && /^\d{5,25}$/.test(body.guild_id) ? body.guild_id : await currentGuildId();
  } else {
    if (!host?.is_staff) {
      return Response.json({ error: "Only Host Management can sync another player's name." }, { status: 403 });
    }
    guildId = host.guild_id;
    actorName = host.display_name || host.username || actorName;
  }
  try {
    const { name, previous } = await syncPlayerName(id, guildId);
    if (name !== previous) {
      void recordAudit({
        guildId,
        category: "reservation",
        action: "nickname_synced",
        summary: self
          ? `${actorName} synced their name with Discord: ${previous ?? "no name"} → ${name}`
          : `${actorName} synced a player's name with Discord: ${previous ?? "no name"} → ${name}`,
        actorId: viewerId,
        actorName,
        targetId: id,
        targetName: name,
        details: { from: previous, to: name },
      });
    }
    // The player's own session carries the name too.
    if (self && session) await createSession({ ...session, ingame_nickname: name });
    return Response.json({ ok: true, name, changed: name !== previous });
  } catch (error) {
    if (error instanceof NameSyncError) return Response.json({ error: error.message }, { status: 409 });
    if (error instanceof DatabaseConfigError) return Response.json({ error: error.message }, { status: 503 });
    console.error("[players] name sync failed:", error);
    return Response.json({ error: "Database unavailable" }, { status: 503 });
  }
}
