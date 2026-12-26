// The page's side of the mod library: see what is in it, and send files to it.
import type { MapState } from "../mapEditions/editionTypes.ts";
import type { ModeMapState } from "../modModes/modeMaps.ts";
import type { ModeCategory } from "../modModes/modMode.ts";
import { LIBRARY_VERSION, type LibraryMod, type ListedVersion, type OwnersView, type SteamFind, type SteamMod } from "./libraryTypes.ts";

const TRIES = 3;
const ADDRESS = `/api/mod-library?v=${LIBRARY_VERSION}`;

/** `status`: the server's answer, e.g. 401 for "log in first". */
export class LibraryError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function readAnswer<T>(answer: Response): Promise<T> {
  const body = (await answer.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!answer.ok || !body) throw new LibraryError(answer.status, body?.error ?? "The mod library could not be reached. Try again.");
  return body;
}

/** Refused for good (no access, there already, full, too much today): asking
 * again is no use. */
const isFinal = (error: unknown) => error instanceof LibraryError && [401, 403, 409, 410, 413, 429, 507].includes(error.status);

export interface LibraryView {
  mods: LibraryMod[];
  /** How the built-in maps stand. */
  maps: MapState[];
  /** The mods that are a game mode of their own, and how their maps stand.
   * `branch`: whose hosts it is for; null: the owner took it off; not there:
   * it is new. */
  modes: (ModeMapState & { branch?: ModeCategory | null })[];
  /** This person's server may update them for everyone. */
  mayMake: boolean;
  /** Only for GameMaster's owner. */
  owner?: OwnersView;
}

export async function fetchLibrary(): Promise<LibraryView> {
  return readAnswer<LibraryView>(await fetch(ADDRESS, { cache: "no-store" }));
}

/** For a mod the library doesn't have. `needs`: Workshop numbers of the mods
 * it goes on top of. */
export async function fetchFromSteam(workshopId: string): Promise<{ mod: SteamMod | null; needs: string[]; /** Steam did not answer. */ noAnswer?: boolean }> {
  return readAnswer(await fetch(`/api/mod-library/steam?id=${workshopId}`, { cache: "no-store" }));
}

/** A mod known only by its name, like those in a save. Null: Steam has none
 * that is called that. */
export async function findModOnSteam(name: string): Promise<SteamFind | null> {
  return (await readAnswer<{ mod: SteamFind | null }>(await fetch(`/api/mod-library/steam?${new URLSearchParams({ name })}`, { cache: "no-store" }))).mod;
}

const send = (address: string, body: unknown) => fetch(address, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

export interface ListedAnswer {
  version: ListedVersion;
  /** Why it doesn't count for every server yet. */
  waiting: { reasons: string[]; onlyHere: boolean } | null;
}

export const listVersion = async (body: unknown) => readAnswer<ListedAnswer>(await send(ADDRESS, body));

export type OwnersAction =
  | { action: "approve" | "decline"; id: string }
  | { action: "undo"; key: string }
  | { action: "parent"; key: string; parent: string | null }
  | { action: "mode"; key: string; branch: ModeCategory | null }
  | { action: "block" | "unblock"; id: string; name: string };

export async function askAsOwner(action: OwnersAction): Promise<void> {
  await readAnswer(await send("/api/mod-library/owner", action));
}

export async function sendPart<T>(address: string, part: Blob): Promise<T> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await part.arrayBuffer()));
  const sha256 = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  for (let attempt = 1; ; attempt++) {
    try {
      return await readAnswer<T>(await fetch(address, { method: "PUT", body: part, headers: { "x-sha256": sha256 } }));
    } catch (error) {
      if (attempt === TRIES || isFinal(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}
