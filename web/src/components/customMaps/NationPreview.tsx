"use client";

import { useEffect, useState } from "react";
import type { Nation } from "@/lib/mapReader/nations";
import type { MapReader } from "@/lib/mapReader/workerClient";

/** One nation as the live map would show it. Mount it with the tag as key. */
export default function NationPreview({ nation, reader }: { nation: Nation; reader: MapReader }) {
  const [pictures, setPictures] = useState<Record<string, string>>({});

  useEffect(() => {
    const paths = [nation.flag, nation.portrait, ...nation.spirits.map((spirit) => spirit.icon)].filter((path) => path !== null);
    let urls: string[] = [];
    let gone = false;
    // All at once: one redraw instead of one per icon.
    void Promise.all(
      [...new Set(paths)].map(async (path) => [path, await reader.picture(path, path === nation.flag ? 256 : undefined).catch(() => null)] as const),
    ).then((found) => {
      if (gone) return;
      const ready = found.flatMap(([path, picture]) => (picture ? [[path, URL.createObjectURL(picture)] as const] : []));
      urls = ready.map(([, url]) => url);
      setPictures(Object.fromEntries(ready));
    });
    return () => {
      gone = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [nation, reader]);

  /* eslint-disable @next/next/no-img-element -- made in this tab, nothing to optimize */
  const picture = (path: string | null, size: string) => (
    <div className={`${size} shrink-0`}>{path && pictures[path] && <img src={pictures[path]} alt="" className="h-full" />}</div>
  );
  /* eslint-enable @next/next/no-img-element */
  const numbers = (values: Record<string, number>) => Object.entries(values).map(([key, value]) => `${key} ${value}`).join(" · ");
  return (
    <div className="space-y-2">
      <div className="flex gap-3">
        {picture(nation.portrait, "h-40 w-[7.5rem]")}
        <div className="space-y-1">
          {picture(nation.flag, "h-14")}
          <h2 className="text-base font-semibold">{nation.name}</h2>
          <p>{nation.leaderName}</p>
          <p>{nation.ideology.name} {nation.ideology.share}%</p>
          <p>Stability {nation.stability}%, war support {nation.warSupport}%</p>
        </div>
      </div>
      <p>{numbers({ ...nation.industry, ...nation.armedForces })}</p>
      <p>{numbers(nation.resources)}</p>
      <ul className="space-y-2">
        {nation.spirits.map((spirit) => (
          <li key={spirit.id} className="flex gap-2">
            {picture(spirit.icon, "h-10 w-10")}
            <div>
              <p className="font-medium">{spirit.name}</p>
              <p className="text-ink-300">
                {spirit.effects
                  .map((effect) => `${effect.label.trim()} ${effect.percent === true ? `${+(effect.value * 100).toFixed(1)}%` : effect.value}`)
                  .join(", ")}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
