import type { Metadata } from "next";
import ModsPage from "@/components/mods/ModsPage";

export const metadata: Metadata = {
  title: "Mods · GameMaster",
  description: "Keep the mods on GameMaster up to date for every server.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <ModsPage />;
}
