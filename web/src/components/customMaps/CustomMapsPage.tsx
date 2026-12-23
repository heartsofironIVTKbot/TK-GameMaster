"use client";

import { FileUp, Lock, Map as MapIcon, RefreshCw, WifiOff, Wrench } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { GateMessage, GateScreen, LoginScreen } from "@/components/schedule/HostGate";
import { Spinner } from "@/components/schedule/ui";
import { fetchLibrary, LibraryError } from "@/lib/modLibrary/libraryClient";
import type { LibraryMod } from "@/lib/modLibrary/libraryTypes";

const TITLE = "Custom maps";

function Opening({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 text-ink-300">
      <Spinner className="h-5 w-5 text-brand-400" />
      <span className="text-sm font-semibold">{text}…</span>
    </div>
  );
}

// The map drawing only runs in a browser, and only people let in need it.
const CustomMapsApp = dynamic(() => import("@/components/customMaps/CustomMapsApp"), {
  ssr: false,
  loading: () => (
    <GateScreen page="maps" title={TITLE}>
      <Opening text="Opening the map maker" />
    </GateScreen>
  ),
});

/** Not HostGate: mod developers may come in too. The server decides. */
export default function CustomMapsPage() {
  const [mods, setMods] = useState<LibraryMod[] | null>(null);
  const [error, setError] = useState<LibraryError | null>(null);

  useEffect(() => {
    let gone = false;
    fetchLibrary()
      .then((found) => !gone && setMods(found))
      .catch((reason: unknown) => !gone && setError(reason instanceof LibraryError ? reason : new LibraryError(0, "")));
    return () => {
      gone = true;
    };
  }, []);

  if (mods) return <CustomMapsApp start={mods} />;
  if (error?.status === 401) {
    return (
      <LoginScreen
        page="maps"
        title={TITLE}
        intro="Turn any mod and save game into a live map. For hosts and mod developers on a GameMaster server."
        features={[
          { icon: FileUp, title: "Drop a save", text: "GameMaster reads the nations, leaders and borders out of it." },
          { icon: MapIcon, title: "Get the map", text: "Drawn on your own computer, with a list of things to check." },
          { icon: RefreshCw, title: "Mods are kept for everyone", text: "Each one is added once, and again when it updates on Steam." },
        ]}
        returnPath="/custom-maps"
        note="Logged in but can't get in? Ask Host Management for a Host or Developer role, then try again in a few minutes."
      />
    );
  }
  return (
    <GateScreen page="maps" title={TITLE}>
      {!error ? (
        <Opening text="Opening the mod library" />
      ) : error.status === 403 ? (
        <GateMessage
          icon={Lock}
          title="Hosts and mod developers only"
          text="Custom maps are for members with a Host or Developer role. If you were just given one, try again in a few minutes."
        />
      ) : error.status === 404 ? (
        <GateMessage icon={Wrench} title="Not switched on yet" text="Custom maps are still being built." />
      ) : (
        <GateMessage icon={WifiOff} title="Can't reach the mod library" text={error.message || "Check your connection and reload the page."} />
      )}
    </GateScreen>
  );
}
