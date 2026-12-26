import type { Metadata } from "next";
import { Suspense } from "react";
import GGBets from "@/components/greatgame/bets/GGBets";
import { brush, digit } from "../fonts";
import "../front.css";
import "./bets.css";

export const metadata: Metadata = {
  title: "Great Game bets · GameMaster",
  description: "Bet your commends or Merit on the team you think wins The Great Game 2026.",
  robots: { index: false, follow: false },
};

/** /greatgame/bets: back a team with your points (components/greatgame/bets). */
export default function GreatGameBetsPage() {
  return (
    <div className={`${brush.variable} ${digit.variable}`}>
      <Suspense fallback={<div className="ggf" />}>
        <GGBets />
      </Suspense>
    </div>
  );
}
