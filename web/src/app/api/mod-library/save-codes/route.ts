import { connection } from "next/server";
import { getLibraryStore } from "@/lib/modLibrary/libraryStore";

/**
 * GET /api/mod-library/save-codes  — field number → word, for reading the
 * game's normal (binary) saves. Kept in the private storage and never in the
 * code: the list is not ours to publish.
 *
 * Off on the live site, like the rest of the library.
 */
export async function GET() {
  await connection();
  const codes = await getLibraryStore()?.saveCodes();
  if (!codes) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(codes, { headers: { "Cache-Control": "private, no-store" } });
}
