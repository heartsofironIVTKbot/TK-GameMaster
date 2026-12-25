"use client";

import dynamic from "next/dynamic";

// The map needs the browser, and so does reading what the address asks for.
const ExploreMaps = dynamic(() => import("./ExploreMaps"), {
  ssr: false,
  loading: () => <div className="flex h-screen w-screen items-center justify-center bg-[#0f1d21] text-zinc-400">Loading map…</div>,
});

export default function ExplorePage() {
  return <ExploreMaps />;
}
