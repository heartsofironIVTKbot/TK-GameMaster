import { UsedUpError } from "./bucket.ts";
import { LibraryRequestError } from "./libraryRequests.ts";
import { getLibraryStore, type LibraryStore } from "./libraryStore.ts";
import { getLibraryUser, type LibraryUser } from "./libraryUser.ts";

/** Every library address goes through here: 404 while the library is off,
 * and nothing at all for anyone but hosts and mod developers. */
export async function libraryRoute(work: (store: LibraryStore, user: LibraryUser) => Promise<Response>): Promise<Response> {
  const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
  const store = getLibraryStore();
  if (!store) return refuse(404, "Not found");
  try {
    const who = await getLibraryUser();
    if (who.status === "anonymous") return refuse(401, "Log in with Discord first.");
    if (who.status === "no_access") return refuse(403, "Only hosts and mod developers can use the mod library.");
    return await work(store, who.user);
  } catch (error) {
    if (error instanceof LibraryRequestError) return refuse(error.status, error.message);
    console.error("[mod-library]", error);
    if (error instanceof UsedUpError) return refuse(503, "The mod library has reached its limit for today. It works again after midnight UTC.");
    return refuse(503, "The mod library can't be reached right now. Try again shortly.");
  }
}
