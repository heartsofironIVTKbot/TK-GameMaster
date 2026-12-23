import { connection } from "next/server";
import { acceptVersion, LibraryRequestError } from "@/lib/modLibrary/libraryRequests";
import { getLibraryStore } from "@/lib/modLibrary/libraryStore";
import { groupVersions } from "@/lib/modLibrary/libraryTypes";
import { fetchSteamDates } from "@/lib/modLibrary/steamUpdates";
import { TtlCache } from "@/lib/ttlCache";

/**
 * GET  /api/mod-library  — every mod in the library, with its versions and
 *                          whether Steam has a newer one.
 * POST /api/mod-library  — list a version whose files were all sent.
 *
 * Off on the live site until it checks who may add mods.
 */
const steamDates = new TtlCache<Map<string, number>>(60 * 60 * 1000, 20);

export async function GET() {
  await connection();
  const store = getLibraryStore();
  if (!store) return Response.json({ error: "Not found" }, { status: 404 });
  const versions = await store.versions();
  const ids = [...new Set(versions.flatMap(({ workshopId }) => workshopId ?? []))].sort();
  // Steam being down only means no update notes for now.
  const dates = await steamDates.get(ids.join(), () => fetchSteamDates(ids)).catch(() => new Map<string, number>());
  return Response.json({ mods: groupVersions(versions, dates) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const store = getLibraryStore();
  if (!store) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    return Response.json({ version: await acceptVersion(store, await request.json().catch(() => null)) });
  } catch (error) {
    if (error instanceof LibraryRequestError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
