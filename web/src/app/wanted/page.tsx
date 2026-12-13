import type { Metadata } from "next";
import WantedHallApp from "@/components/wanted/WantedHallApp";

export const metadata: Metadata = {
  title: "Wanted Hall of Fame · GameMaster",
  description: "The Wanted games' Hall of Fame: the Most Wanted players, the best bounty hunters, records and every kill.",
};

export default function Page() {
  return <WantedHallApp />;
}
