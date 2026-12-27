import { getState, SLUG_RE } from "@/lib/greatGame/store";
import { PAGE_RE, watch } from "@/lib/greatGame/watching";

/**
 * POST /api/greatgame/<event>/viewers {page}
 * An open map says it's still open (useWatching); the answer is how many are.
 * Anyone's page counts, logged in or not. Nothing is saved.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as { page?: unknown } | null;
  if (typeof body?.page !== "string" || !PAGE_RE.test(body.page)) return Response.json({ error: "Which page is this?" }, { status: 400, headers });
  if (!SLUG_RE.test(slug) || !(await getState(slug).catch(() => null))) return Response.json({ error: "No such event." }, { status: 404, headers });
  return Response.json({ count: watch(slug, body.page, request.headers.get("cf-connecting-ip")) }, { headers });
}
