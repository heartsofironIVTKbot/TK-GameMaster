import type { Metadata } from "next";
import CustomMapsPage from "@/components/customMaps/CustomMapsPage";

export const metadata: Metadata = {
  title: "Custom maps · GameMaster",
  description: "Live maps from any mod and save game, for hosts and mod developers.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <CustomMapsPage />;
}
