import { getSavedMaps } from "@/lib/customMaps/savedMapStore";

/** GET /api/custom-maps/<id>/tree/<place>.json  — one nation's focus tree on a
 * saved map, or what its focuses add up to. Places are written into the map's
 * nations file. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; place: string }> }) {
  const { id, place } = await params;
  const store = getSavedMaps();
  try {
    const saved = store && (await store.find(id));
    const bytes = saved && (await store.tree(saved, decodeURIComponent(place).replace(/\.json$/, "")));
    if (!bytes) return Response.json({ error: "No such focus tree" }, { status: 404, headers: { "Cache-Control": "no-store" } });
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
    return Response.json({ error: "This focus tree can't be loaded right now. Try again shortly." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
