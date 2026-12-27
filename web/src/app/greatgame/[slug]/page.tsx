import { Suspense } from "react";
import GGClient from "@/components/greatgame/GGClient";

/** /greatgame/<event>: the Great Game draft room, and once the teams are locked its live map for everyone (components/greatgame/GGApp.tsx, browser only). */
export default function GreatGamePage() {
  return (
    <Suspense fallback={<div className="min-h-screen w-full" style={{ background: "#0b0618" }} />}>
      <GGClient />
    </Suspense>
  );
}
