import type { Metadata } from "next";
import ExplorePage from "@/components/explore/ExplorePage";

export const metadata: Metadata = {
  title: "Explore maps · GameMaster",
  description: "Look around every map and announced game: nations, leaders and focus trees, without a timer.",
};

export default function Page() {
  return <ExplorePage />;
}
