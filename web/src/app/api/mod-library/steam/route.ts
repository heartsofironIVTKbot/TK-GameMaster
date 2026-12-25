import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { WORKSHOP_ID, type SteamMod } from "@/lib/modLibrary/libraryTypes";
import { fetchNeeded, fetchSteamMods } from "@/lib/modLibrary/steamUpdates";

/**
 * GET /api/mod-library/steam?id=… — what Steam says about a mod GameMaster
 * doesn't have yet, and which mods it needs.
 */
export async function GET(request: Request) {
  return libraryRoute(async () => {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!WORKSHOP_ID.test(id)) return Response.json({ error: "Not a Workshop number" }, { status: 400 });
    const [mod, needs] = await Promise.all([
      fetchSteamMods([id]).then((mods) => mods.get(id) ?? null).catch((): SteamMod | null => null),
      fetchNeeded(id).catch((): string[] => []),
    ]);
    return Response.json({ mod, needs }, { headers: { "Cache-Control": "no-store" } });
  });
}
