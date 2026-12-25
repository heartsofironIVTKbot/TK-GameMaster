"use client";

import { FileUp, Map as MapIcon, RefreshCw } from "lucide-react";
import dynamic from "next/dynamic";
import LibraryGate, { Opening } from "@/components/mods/LibraryGate";
import { GateScreen } from "@/components/schedule/HostGate";

const TITLE = "Custom maps";

// The map drawing only runs in a browser, and only people let in need it.
const CustomMapsApp = dynamic(() => import("@/components/customMaps/CustomMapsApp"), {
  ssr: false,
  loading: () => (
    <GateScreen page="maps" title={TITLE}>
      <Opening text="Opening the map maker" />
    </GateScreen>
  ),
});

export default function CustomMapsPage() {
  return (
    <LibraryGate
      page="maps" title={TITLE} returnPath="/custom-maps"
      intro="Turn any mod and save game into a live map. For hosts and mod developers on a GameMaster server."
      features={[
        { icon: FileUp, title: "Drop a save", text: "GameMaster reads the nations, leaders and borders out of it." },
        { icon: MapIcon, title: "Get the map", text: "Drawn on your own computer, with a list of things to check." },
        { icon: RefreshCw, title: "Mods are kept for everyone", text: "Each one is added once, and again when it updates on Steam." },
      ]}
    >
      {(view) => <CustomMapsApp start={view} />}
    </LibraryGate>
  );
}
