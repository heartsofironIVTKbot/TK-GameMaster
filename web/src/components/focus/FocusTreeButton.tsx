"use client";

import { Network } from "lucide-react";
import { useState, type ComponentType } from "react";
import type { ScenarioId } from "@/data/scenarioData";
import { useFocusFile } from "@/lib/focusTrees/source";

interface FocusTreeButtonProps {
  scenarioId: ScenarioId;
  tag: string;
  nation: string;
  flagUrl: string;
  className?: string;
}

type WindowProps = { file: string; nation: string; note: string; flagUrl: string; onClose: () => void };

/** Which moment and mods the trees of a map show. */
const NOTES: Partial<Record<string, string>> = {
  road_to_56: "1 January 1936, with the Roleplay and TommyKay sub-mods",
};

/** Opens the nation's focus tree. Nothing on maps and nations without one. */
export default function FocusTreeButton({ scenarioId, tag, nation, flagUrl, className = "" }: FocusTreeButtonProps) {
  const file = useFocusFile(scenarioId, tag);
  // The window's code comes with the first click: most visitors never need it.
  const [Window, setWindow] = useState<ComponentType<WindowProps> | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!file) return null;

  const show = () => {
    setOpen(true);
    setFailed(false);
    if (Window) return;
    import("./FocusWindow").then(
      (code) => setWindow(() => code.default),
      () => {
        setOpen(false);
        setFailed(true);
      },
    );
  };
  return (
    <>
      <button type="button" className={`gm-btn gm-btn-secondary ${className}`} aria-haspopup="dialog" aria-busy={open && !Window} onClick={show}>
        <Network aria-hidden />
        {failed ? "Try the focus tree again" : "Focus tree"}
      </button>
      {open && Window && <Window key={file} file={file} nation={nation} note={NOTES[scenarioId] ?? ""} flagUrl={flagUrl} onClose={() => setOpen(false)} />}
    </>
  );
}
