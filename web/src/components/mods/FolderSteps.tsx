"use client";

import { FolderPlus } from "lucide-react";
import type { ReactNode } from "react";
import { PathRow, PickButton } from "@/components/customMaps/parts";
import type { ModUpdates, UploadKind } from "./useModUpdates";

const STEAM = "C:\\Program Files (x86)\\Steam\\steamapps\\";

/** Where Steam keeps them. `lost`: for a Steam on another drive. */
const FOLDERS: Record<UploadKind, { name: string; path: string; before: string; lost: string }> = {
  mods: {
    name: "394360", path: `${STEAM}workshop\\content`,
    before: "Open the game's launcher once and wait until it has loaded. Then Steam has your newest mods.",
    lost: "Go up two folders from there and drag the folder workshop onto this page.",
  },
  game: {
    name: "Hearts of Iron IV", path: `${STEAM}common`,
    before: "Check in Steam that the game is updated and that every DLC is installed.",
    lost: "Go up one folder from there and drag the folder Hearts of Iron IV onto this page.",
  },
};

function Step({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center bg-ink-800 text-[11.5px] font-semibold tabular-nums text-ink-200">{number}</span>
      <div className="min-w-0 flex-1 space-y-1.5 text-[13px] text-ink-200">{children}</div>
    </li>
  );
}

/** How to get a folder from Steam onto this page, for someone who never did. */
export default function FolderSteps({ kind, updates }: { kind: UploadKind; updates: ModUpdates }) {
  const { busy, setWork, pick } = updates;
  const { name, path, before, lost } = FOLDERS[kind];
  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        <Step number={1}>
          <p>{before}</p>
        </Step>
        <Step number={2}>
          <p>Copy this, paste it into the address bar of Windows Explorer and press Enter.</p>
          <PathRow label="Where it is" path={path} />
        </Step>
        <Step number={3}>
          <p>
            Drag the folder <b className="font-semibold text-ink-100">{name}</b> from there onto this page.
          </p>
        </Step>
      </ol>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PickButton
          key={kind} id="folder" folder icon={FolderPlus} label={kind === "game" ? "Pick the game's folder instead" : "Pick the mods folder instead"} disabled={busy}
          onWait={setWork} onPick={(files) => pick(files, kind)}
        />
        <details className="text-xs text-ink-400">
          <summary className="cursor-pointer font-semibold hover:text-ink-100">The folder isn&apos;t there</summary>
          <p className="mt-1">Your Steam is on another drive. In Steam, right-click Hearts of Iron IV, choose Manage, then Browse local files. {lost}</p>
        </details>
      </div>
    </div>
  );
}
