import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { acceptFile, checkFileName, LibraryRequestError, readRange, UploadMeter } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { PART_SIZE } from "@/lib/modLibrary/libraryTypes";

/**
 * GET /api/mod-library/<fingerprint>/<file>  — a stored part, or a piece of it
 *                                              (Range: one picture at a time).
 * PUT /api/mod-library/<fingerprint>/<file>  — send a part, before listing the
 *                                              version. `x-sha256`: its hash.
 */
type Context = { params: Promise<{ fingerprint: string; file: string }> };

const meter = new UploadMeter();

export async function GET(request: Request, { params }: Context) {
  const { fingerprint, file } = await params;
  return libraryRoute(async (store) => {
    checkFileName(fingerprint, file);
    const size = await store.fileSize(fingerprint, file);
    if (size === null) return Response.json({ error: "No such file" }, { status: 404 });
    const headers: Record<string, string> = {
      "Accept-Ranges": "bytes",
      // A stored part never changes.
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    };
    const asked = request.headers.get("range");
    const range = asked ? readRange(asked, size) : { start: 0, end: size - 1 };
    if (!range) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const bytes = await store.readFile(fingerprint, file, range.start, range.end - range.start + 1);
    if (asked) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
    return new Response(bytes as Uint8Array<ArrayBuffer>, { status: asked ? 206 : 200, headers });
  });
}

export async function PUT(request: Request, { params }: Context) {
  const { fingerprint, file } = await params;
  return libraryRoute(async (store, user) => {
    // Refused by its stated size, before any of it is read.
    const size = Number(request.headers.get("content-length") ?? NaN);
    if (!(size <= PART_SIZE)) throw new LibraryRequestError(413, "This part is too big");
    const bytes = new Uint8Array(await request.arrayBuffer());
    const inUse = await getSavedMaps()?.iconsInUse();
    await acceptFile(store, { id: user.id, name: user.name, guildId: user.guildId }, meter, fingerprint, file, bytes, request.headers.get("x-sha256"), inUse);
    return Response.json({ ok: true });
  });
}
