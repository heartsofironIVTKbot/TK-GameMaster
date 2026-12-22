"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";

/**
 * "Sync name": the player's name on the site becomes their Discord name on
 * the server (POST /api/players/<id>/name-sync). For the player themself, and
 * for Host Management on anyone's record.
 */
export default function NameSyncButton({
  playerId,
  guildId,
  self,
  onSynced,
}: {
  playerId: string;
  /** The profile page's server (the player's own sync); else the host pages' server. */
  guildId?: string;
  self: boolean;
  onSynced: (name: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const sync = async () => {
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(`/api/players/${playerId}/name-sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(guildId ? { guild_id: guildId } : {}),
      });
      const body = (await response.json().catch(() => null)) as { name?: string; changed?: boolean; error?: string } | null;
      if (!response.ok || !body?.name) {
        setNote({ ok: false, text: body?.error ?? "Couldn't sync the name. Try again." });
        return;
      }
      onSynced(body.name);
      setNote({ ok: true, text: body.changed ? `Now ${body.name}` : "Already up to date" });
    } catch {
      setNote({ ok: false, text: "Couldn't reach the website. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={sync}
        disabled={busy}
        className="gm-btn gm-btn-quiet h-7 px-2.5 text-xs"
        title={
          self
            ? "Use your Discord name on this server. Changed it just now? The bot picks it up within 10 minutes."
            : "Set this player's name to their Discord name on this server (the bot picks up changes within 10 minutes)."
        }
      >
        <RefreshCw aria-hidden className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
        {self ? "Sync my name" : "Sync name"}
      </button>
      {note && <span className={`text-xs ${note.ok ? "text-brand-300" : "text-rose-300"}`}>{note.text}</span>}
    </span>
  );
}
