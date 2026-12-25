"use client";

import { FolderDown, ListChecks, RefreshCw } from "lucide-react";
import LibraryGate from "./LibraryGate";
import ModsApp from "./ModsApp";

export default function ModsPage() {
  return (
    <LibraryGate
      page="mods" title="Mods" returnPath="/mods"
      intro="Keep the mods on GameMaster up to date for every server. For hosts and mod developers."
      features={[
        { icon: FolderDown, title: "Drop your mods folder", text: "GameMaster opens only the mods that have an update." },
        { icon: ListChecks, title: "See what changed", text: "Nation by nation: leaders, ideas, focus trees and the map." },
        { icon: RefreshCw, title: "Press Update", text: "Only what is new is sent, so it takes a minute or two." },
      ]}
    >
      {(view) => <ModsApp start={view} />}
    </LibraryGate>
  );
}
