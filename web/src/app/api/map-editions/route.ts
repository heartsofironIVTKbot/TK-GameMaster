import { connection } from "next/server";
import { readLiveIds } from "@/lib/mapEditions/liveEditions";

/** GET /api/map-editions — built-in maps made again from newer mods, and under
 * which id each is saved (/api/custom-maps/<id>/nations). For every visitor of
 * a map; those not named here are as they came with the site. */
export async function GET() {
  await connection();
  return Response.json(await readLiveIds(), { headers: { "Cache-Control": "public, max-age=60" } });
}
