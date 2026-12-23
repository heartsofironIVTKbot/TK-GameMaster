import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CustomMapLab from "@/components/lab/CustomMapLab";

// Test bench for reading maps out of mods and saves: dev only, never linked.
export const metadata: Metadata = {
  title: "Custom map lab · GameMaster",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <CustomMapLab />;
}
