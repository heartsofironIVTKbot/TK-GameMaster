import { connection } from "next/server";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";

/**
 * GET /api/mod-library/save-codes  — field number → word, for reading the
 * game's normal (binary) saves. Kept in the private storage and never in the
 * code: the list is not ours to publish.
 */
export async function GET() {
  await connection();
  return libraryRoute(async (store) => {
    const codes = await store.saveCodes();
    if (!codes) return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json(codes, { headers: { "Cache-Control": "private, no-store" } });
  });
}
