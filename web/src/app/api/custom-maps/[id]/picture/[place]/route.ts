import { getSavedMaps } from "@/lib/customMaps/savedMapStore";

/** GET /api/custom-maps/<id>/picture/<place>  — one flag, portrait or icon of
 * a saved map. Places are written into the map's nations file. */
const isWebp = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 4)).toString("latin1") === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString("latin1") === "WEBP";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; place: string }> }) {
  const { id, place } = await params;
  const store = getSavedMaps();
  try {
    const saved = store && (await store.find(id));
    const bytes = saved && (await store.picture(saved, decodeURIComponent(place)));
    // Sent by a browser once: only ever handed out as a picture.
    if (!bytes || !isWebp(bytes)) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: { "Cache-Control": "public, max-age=31536000, immutable", "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    console.error("[custom-maps]", error);
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
