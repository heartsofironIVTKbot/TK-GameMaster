"use client";

import { CalendarPlus, CircleCheck, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { MAX_NAME } from "@/lib/customMaps/savedMap";
import { Note, ShelfFlag } from "../parts";
import type { MadeMap, MapMaker } from "../useMapMaker";
import { count, day, gameDay } from "../words";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2 text-[13px]">
      <dt className="w-24 shrink-0 text-ink-400">{label}</dt>
      <dd className="min-w-0 flex-1 text-ink-100">{children}</dd>
    </div>
  );
}

/** A name, one last look, and it can be played on. */
export default function FinishStep({
  maker,
  made,
  unchecked,
  onCheck,
  onMods,
  onShowSaved,
}: {
  maker: MapMaker;
  made: MadeMap;
  /** Things on the checklist nobody ticked off. */
  unchecked: number;
  onCheck: () => void;
  onMods: () => void;
  onShowSaved: () => void;
}) {
  const { nations, name, rename, justSaved, saved, store, busy, lacking, editing, untouched } = maker;
  const playable = nations.filter((nation) => nation.playable);
  const majors = playable.filter((nation) => nation.major);
  const replaces = made.replaces?.removable ? made.replaces : null;
  const staying = editing && !editing.removable ? editing : null;
  if (justSaved) {
    return (
      <div id="save-status" className="gm-plate bg-emerald-950/50 p-5 [--line:color-mix(in_oklab,var(--color-emerald-300)_40%,transparent)]">
        <CircleCheck aria-hidden className="h-8 w-8 text-emerald-300" strokeWidth={1.5} />
        <h2 className="gm-title mt-3 break-words text-[28px]">{justSaved.name} is saved</h2>
        <p className="mt-2 text-[13px] text-ink-300">
          {saved?.playable ? "Every host on this server can now pick it under Map when they schedule a game." : "Games on this server can't be played on custom maps yet: they are still being tested."}
        </p>
        <p className="mt-2 text-[13px] text-ink-300">
          {typeof justSaved.trees === "number" ? `Players can open the focus trees of ${count(justSaved.trees, "nation")} on it.` : `It has no focus trees. ${justSaved.trees}${justSaved.older === "stays" && !editing ? " The older map is still there too." : ""}`}
        </p>
        {editing && justSaved.older !== "replaced" && (
          <p className="mt-2 text-[13px] text-ink-300">
            {justSaved.older === "stays" ? "The older one is still on the list too." : "Someone changed or removed the older one in the meantime. Their version may be on the list next to yours."}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {saved?.playable && (
            <Link href="/schedule/new" className="gm-btn gm-btn-primary">
              <CalendarPlus aria-hidden strokeWidth={1.75} /> Schedule a game
            </Link>
          )}
          <button type="button" onClick={onShowSaved} className="gm-btn gm-btn-secondary">
            Look at the saved map
          </button>
        </div>
      </div>
    );
  }
  return (
    <form
      id="save-map" className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && playable.length > 0 && !busy && !(editing && untouched)) store();
      }}
    >
      <h2 className="gm-title text-[26px]">{editing ? "Save the changes" : "Name it and save"}</h2>
      <label className="block">
        <span className="flex items-baseline justify-between text-[13px] font-semibold text-ink-200">
          Name, as players see it
          <span className={`text-xs font-normal tabular-nums ${name.length > MAX_NAME - 8 ? "text-yellow-200" : "text-ink-500"}`}>
            {name.length} of {MAX_NAME}
          </span>
        </span>
        <input className="gm-input mt-1.5 w-full text-[15px]" value={name} maxLength={MAX_NAME} placeholder="For example: Cold War 1949" onChange={(event) => rename(event.target.value)} />
      </label>
      <dl className="gm-cut divide-y divide-ink-800 bg-ink-900 px-3.5 py-1 [--cut:10px]">
        <Fact label="Shows">{gameDay(made.map.date) ?? "The start of the game"}</Fact>
        <Fact label="Mods">{made.map.mods.length > 0 ? made.map.mods.join(", then ") : "None, the plain game"}</Fact>
        <Fact label="Playable">
          {playable.length} of {count(nations.length, "nation")}
        </Fact>
        <Fact label="Majors">
          {majors.length === 0 ? (
            "None"
          ) : (
            <span className="flex flex-wrap gap-x-3 gap-y-1.5">
              {majors.map((nation) => (
                <span key={nation.tag} className="flex items-center gap-1.5">
                  <ShelfFlag shelf={made.pictures} path={made.map.nations[nation.tag].flag} tag={nation.tag} className="h-4 w-6" /> {nation.name}
                </span>
              ))}
            </span>
          )}
        </Fact>
      </dl>
      {!editing && lacking.paths.length > 0 && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>
            {lacking.trees.length > 0
              ? `This map will have no focus trees: the library doesn't have those of ${lacking.trees.join(", ")} yet.`
              : `The focus trees will open, but paths can't be compared: the library has an older copy of ${lacking.paths.join(", ")}.`}{" "}
            <button type="button" onClick={onMods} className="font-semibold underline underline-offset-2">
              Add {lacking.paths.length === 1 ? "it" : "them"} again under Mods
            </button>
          </p>
        </Note>
      )}
      {playable.length === 0 && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>At least one nation has to be playable.</p>
        </Note>
      )}
      {unchecked > 0 && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>
            {count(unchecked, "thing")} on the checklist {unchecked === 1 ? "isn't" : "aren't"} ticked off yet.{" "}
            <button type="button" onClick={onCheck} className="font-semibold underline underline-offset-2">
              Look at {unchecked === 1 ? "it" : "them"}
            </button>
          </p>
        </Note>
      )}
      <Note tone="info" icon={Info}>
        {replaces ? (
          <p>It takes the place of <b className="font-semibold">{replaces.name}</b> from {day(replaces.addedAt)}. Games already scheduled on that one keep it as it was.</p>
        ) : staying ? (
          <p>This becomes a map of yours. <b className="font-semibold">{staying.name}</b> stays on the list too, because {staying.addedBy} saved it.</p>
        ) : (
          <p>Games keep the map as it was when they were scheduled. To change something later, open the saved map and press Change it.</p>
        )}
      </Note>
    </form>
  );
}
