import { useEffect, useState } from "react";
import { KNOWN_MODS, type KnownMod } from "@/lib/modKinds";

type Kinds = Readonly<Record<string, KnownMod>>;
let asked: Promise<Kinds> | null = null;

/** Asked once per visit. Without an answer, the usual mods still have a kind. */
function askForKinds(): Promise<Kinds> {
  asked ??= fetch("/api/mod-kinds")
    .then(async (response) => (response.ok ? ((await response.json()) as { mods: Kinds }).mods : Promise.reject(new Error(String(response.status)))))
    .catch(() => {
      asked = null;
      return KNOWN_MODS;
    });
  return asked;
}

/** What each mod is, by Workshop number. `wanted`: off for lists of rules. */
export function useModKinds(wanted = true): Kinds {
  const [kinds, setKinds] = useState<Kinds>(KNOWN_MODS);
  useEffect(() => {
    if (!wanted) return;
    let isGone = false;
    void askForKinds().then((answer) => {
      if (!isGone) setKinds(answer);
    });
    return () => {
      isGone = true;
    };
  }, [wanted]);
  return kinds;
}
