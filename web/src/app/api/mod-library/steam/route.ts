import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { WORKSHOP_ID } from "@/lib/modLibrary/libraryTypes";
import { fetchNeeded, fetchSteamMods, findOnSteam } from "@/lib/modLibrary/steamUpdates";

const MAX_NAME = 200;

/**
 * GET /api/mod-library/steam?id=… — what Steam says about a mod GameMaster
 * doesn't have yet, and which mods it needs.
 * GET /api/mod-library/steam?name=… — the mod that is called this.
 */
export async function GET(request: Request) {
  return libraryRoute(async () => {
    const asked = new URL(request.url).searchParams;
    const name = asked.get("name")?.trim();
    if (name) {
      if (name.length > MAX_NAME) return Response.json({ error: "Not a mod's name" }, { status: 400 });
      try {
        return Response.json({ mod: await findOnSteam(name) }, { headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        console.warn("[mod-library] Steam's search did not answer:", error);
        return Response.json({ error: "Steam didn't answer." }, { status: 502, headers: { "Cache-Control": "no-store" } });
      }
    }
    const id = asked.get("id") ?? "";
    if (!WORKSHOP_ID.test(id)) return Response.json({ error: "Not a Workshop number" }, { status: 400 });
    const [mods, needs] = await Promise.all([
      fetchSteamMods([id]).catch(() => null),
      fetchNeeded(id).catch((): string[] => []),
    ]);
    return Response.json({ mod: mods?.get(id) ?? null, needs, ...(!mods && { noAnswer: true }) }, { headers: { "Cache-Control": "no-store" } });
  });
}
