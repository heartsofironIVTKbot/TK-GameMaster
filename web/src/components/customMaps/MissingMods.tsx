"use client";

import { CircleAlert, CircleDashed, ExternalLink, FolderSearch, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Spinner } from "@/components/schedule/ui";
import { STEAM_GAME } from "@/lib/modLibrary/libraryTypes";
import { needsFirst } from "@/components/mods/useModUpdates";
import { Note, PathRow, PickButton } from "./parts";
import type { MapMaker, MissingMod } from "./useMapMaker";
import { megabytes } from "./words";

const MODS_FOLDER = `C:\\Program Files (x86)\\Steam\\steamapps\\workshop\\content\\${STEAM_GAME}`;
const steamPage = (id: string) => `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`;
const steamSearch = (name: string) => `https://steamcommunity.com/workshop/browse/?${new URLSearchParams({ appid: String(STEAM_GAME), searchtext: name })}`;

type Tone = "plain" | "work" | "bad";

/** Where a missing mod stands, in a line. `toMods`: the rest is up to the host there. */
function standing({ name, steam, entry, several }: MissingMod, { missing, busy, isAbsent }: MapMaker): { tone: Tone; text: string; toMods?: boolean } {
  if (several && !busy) return { tone: "bad", text: "More than one of your mods has this name. Pick the folder of the right one." };
  switch (entry?.state) {
    case "queued":
    case "checking":
      return { tone: "work", text: "Found on your PC. Looking through it" };
    case "sending":
      return { tone: "work", text: "Found on your PC. Adding it" };
    case "sent":
    case "same":
      return busy ? { tone: "work", text: "Almost there" } : { tone: "bad", text: "GameMaster has it under another name. Switch it on under Mods.", toMods: true };
    case "old":
      return { tone: "bad", text: "Your copy isn't the newest. Open the game's launcher, wait until it has loaded, then add it again." };
    case "failed":
      return { tone: "bad", text: entry.error ?? "That didn't work. Try again." };
    case "unknown":
      return busy ? { tone: "work", text: "Found on your PC. Its turn comes next" } : { tone: "plain", text: "Found on your PC, but not in GameMaster yet." };
    case "ready": {
      if (busy) return { tone: "work", text: "Found on your PC. Adding it next" };
      const first = needsFirst(entry, missing.map((mod) => mod.name));
      if (first) return { tone: "bad", text: `It goes on top of ${first}. Add that one first, then this one follows by itself.` };
      const { noAnswer, steam: known } = entry.checked ?? {};
      if (noAnswer) return { tone: "bad", text: "Found on your PC, but Steam didn't answer. Try again in a moment." };
      if (!known || known.unlisted) return { tone: "bad", text: "Found on your PC, but it isn't public on Steam. Look it over under Mods, then add it there.", toMods: true };
      return { tone: "bad", text: "Found on your PC. Look it over under Mods, then add it there.", toMods: true };
    }
    default:
  }
  if (isAbsent(name) && steam === "none") return { tone: "bad", text: "It isn't among your Steam mods, and Steam shows no mod with this name. If you have it somewhere else, pick its folder." };
  if (isAbsent(name)) return { tone: "bad", text: "It isn't among your Steam mods. Subscribe to it on Steam, open the game's launcher until it has loaded, then add it." };
  if (steam === "asking") return { tone: "work", text: "Looking it up on Steam" };
  if (steam === "none") return { tone: "plain", text: "Not in GameMaster yet, and Steam shows no mod with this name." };
  if (steam === "failed") return { tone: "plain", text: "Not in GameMaster yet. Steam didn't answer just now." };
  return { tone: "plain", text: steam ? `Not in GameMaster yet. ${megabytes(steam.size)} on Steam.` : "Not in GameMaster yet." };
}

function Row({ mod, maker, onMods }: { mod: MissingMod; maker: MapMaker; onMods: () => void }) {
  const { name, entry } = mod;
  const steam = typeof mod.steam === "object" ? mod.steam : null;
  const { tone, text, toMods } = standing(mod, maker);
  const isMoving = entry !== null && tone === "work";
  let icon: ReactNode = <CircleDashed aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-yellow-300" strokeWidth={1.75} />;
  if (tone === "work") icon = <Spinner className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" />;
  else if (tone === "bad") icon = <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-yellow-300" strokeWidth={1.75} />;
  return (
    <li className="gm-cut flex items-start gap-2.5 bg-ink-950 px-3 py-2.5 [--cut:9px]">
      {icon}
      <div className="min-w-0 flex-1">
        <p className="break-words text-[13.5px] font-semibold leading-snug text-ink-100">{name}</p>
        <p className={`mt-0.5 text-xs ${tone === "bad" ? "text-yellow-200" : "text-ink-400"}`}>{text}</p>
        {/* Hidden, not gone: a folder window may be open, and answers to its button. */}
        <div className={isMoving ? "hidden" : "mt-2 flex flex-wrap items-center gap-x-3 gap-y-2"}>
          {toMods ? (
            <button type="button" onClick={onMods} className="gm-btn gm-btn-secondary h-8 px-2.5 text-xs [--cut:6px]">
              Go to Mods
            </button>
          ) : (
            <PickButton
              id={`missing-${name}`} folder icon={FolderSearch} label={steam ? "Add it from my PC" : "Pick its folder"} disabled={maker.busy} onWait={maker.setWork} onPick={maker.pickMissing}
              copies={steam ? `${MODS_FOLDER}\\${steam.id}` : undefined} className="gm-btn-secondary h-8 px-2.5 text-xs [--cut:6px]"
            />
          )}
          {mod.steam !== "asking" && (
            <a href={steam ? steamPage(steam.id) : steamSearch(name)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-200 underline underline-offset-2 hover:text-ink-100">
              {steam ? "Subscribe on Steam" : "Search on Steam"} <ExternalLink aria-hidden className="h-3.5 w-3.5" strokeWidth={1.75} />
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

/** What a save was played with and the library lacks, and how to get each. */
export default function MissingMods({ maker, onMods }: { maker: MapMaker; onMods: () => void }) {
  const { missing, updates } = maker;
  if (missing.length === 0) return null;
  const several = missing.length > 1;
  const canPaste = missing.some(({ steam }) => typeof steam === "object");
  return (
    <div id="missing" className="space-y-3">
      <ul className="space-y-1.5">
        {missing.map((mod) => (
          <Row key={mod.name} mod={mod} maker={maker} onMods={onMods} />
        ))}
      </ul>
      {updates.error && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>{updates.error}</p>
        </Note>
      )}
      <div className="space-y-2.5 text-[12.5px] text-ink-300">
        {canPaste && (
          <p>
            <b className="font-semibold text-ink-100">Add it from my PC</b> copies the folder&apos;s address and opens a window. Click the box at the bottom of it, press Ctrl+V, then Enter. If the browser asks
            about uploading the files, say yes: GameMaster only takes what maps need. Each mod has to be added just once.
          </p>
        )}
        <details open={several || undefined} className="text-ink-400">
          <summary className="cursor-pointer font-semibold hover:text-ink-100">{several ? "Add all of them at once" : "Windows can't find the folder"}</summary>
          <div className="mt-2 space-y-2">
            {!several && <p>Then the mod isn&apos;t installed: subscribe to it on Steam first. Or your Steam is on another drive: then drag the folder with all your mods onto this page.</p>}
            {several && <p>Drag the folder with all your mods onto this page. GameMaster only takes what this save needs.</p>}
            <PathRow label={`The folder ${STEAM_GAME} is in here`} path={MODS_FOLDER.slice(0, MODS_FOLDER.lastIndexOf("\\"))} />
          </div>
        </details>
        <p className="text-ink-400">Mods that change nothing on the map, like music or graphics, can be left out.</p>
      </div>
    </div>
  );
}
