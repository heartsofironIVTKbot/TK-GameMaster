import { findIcon } from "@/lib/customMaps/savedMap";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { getLibraryStore } from "@/lib/modLibrary/libraryStore";

/** GET /api/custom-maps/<id>/picture/<place>  — one flag, portrait or icon of
 * a saved map, or a focus icon, which the mod library keeps for it. Places are
 * written into the map's nations file and focus trees. */
const isWebp = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 4)).toString("latin1") === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString("latin1") === "WEBP";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; place: string }> }) {
  const { id, place } = await params;
  const store = getSavedMaps();
  try {
    const saved = store && (await store.find(id));
    const name = decodeURIComponent(place);
    const icon = saved && findIcon(saved, name);
    const bytes = icon ? await getLibraryStore()?.readFile(icon.fingerprint, icon.name, icon.start, icon.size) : saved && (await store.picture(saved, name));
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
