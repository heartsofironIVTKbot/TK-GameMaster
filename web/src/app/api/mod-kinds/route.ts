import { connection } from "next/server";
import { readModKinds } from "@/lib/modLibrary/kindsTable";

/** GET /api/mod-kinds — which mods are main mods, sub-mods or add-ons, for
 * the mod lists of games. Players see those too, so anyone may ask: it only
 * has names and Workshop numbers. */
export async function GET() {
  await connection();
  return Response.json({ mods: await readModKinds() }, { headers: { "Cache-Control": "private, max-age=300" } });
}
