import { acceptPart } from "@/lib/customMaps/savedMapRequests";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { LibraryRequestError, UploadMeter } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { PART_SIZE } from "@/lib/modLibrary/libraryTypes";

/**
 * GET /api/custom-maps/<id>/map|nations  — what the live map page draws. Like
 *                                          the site's own maps, for anyone who
 *                                          has the (random) id.
 * PUT /api/custom-maps/<id>/pictures-<n> — a map's pictures, before saving it.
 *                          trees-<n>       its focus trees. The answer says
 *                                          where each nation's is now.
 */
type Context = { params: Promise<{ id: string; file: string }> };

const meter = new UploadMeter();

export async function GET(_request: Request, { params }: Context) {
  const { id, file } = await params;
  const store = getSavedMaps();
  const gone = () => Response.json({ error: "No such map" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!store || (file !== "map" && file !== "nations")) return gone();
  try {
    const bytes = (await store.find(id)) && (await store.file(id, file));
    if (!bytes) return gone();
    return new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Encoding": "gzip",
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[custom-maps]", error);
    return Response.json({ error: "This map can't be loaded right now. Try again shortly." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function PUT(request: Request, { params }: Context) {
  const { id, file } = await params;
  return libraryRoute(async (_, user) => {
    const store = getSavedMaps();
    const size = Number(request.headers.get("content-length") ?? NaN);
    if (!store || !(size <= PART_SIZE)) throw new LibraryRequestError(413, "This part of the map is too big");
    const stored = await acceptPart(store, { id: user.id, name: user.name, guildId: user.guildId }, meter, id, file, new Uint8Array(await request.arrayBuffer()));
    return Response.json(stored);
  });
}
