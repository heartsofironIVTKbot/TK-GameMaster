import { connection } from "next/server";
import { getLibraryStore } from "@/lib/modLibrary/libraryStore";
import { getLibraryUser } from "@/lib/modLibrary/libraryUser";

/**
 * GET /api/custom-maps/access — whether the menu lists the Custom maps page
 * for this visitor. The page itself is checked on its own (libraryRoute.ts).
 */
export async function GET() {
  await connection();
  let allowed = false;
  try {
    allowed = getLibraryStore() !== null && (await getLibraryUser()).status === "ok";
  } catch (error) {
    console.error("[custom-maps] access look-up failed:", error);
  }
  return Response.json({ allowed }, { headers: { "Cache-Control": "no-store" } });
}
