"use client";

import { memo, useMemo, type MouseEvent } from "react";
import type { CustomMap, MapFeature } from "@/lib/mapReader/customMap";

function outline(feature: MapFeature, height: number): string {
  return feature.geometry.coordinates
    .flat()
    .map((ring) => "M" + ring.map(([x, y]) => `${x} ${height - y}`).join("L") + "Z")
    .join("");
}

/** The world itself. It is drawn once per map: the selected nation's outline
 * sits in a layer of its own, so a click never redraws every coast. */
const World = memo(function World({ map, onSelect }: { map: CustomMap; onSelect: (tag: string) => void }) {
  const { width, height } = map.size;
  const pick = (event: MouseEvent) => {
    const tag = (event.target as Element).getAttribute("data-tag");
    if (tag) onSelect(tag);
  };
  return (
    <svg id="map" viewBox={`0 0 ${width} ${height}`} className="block w-full bg-[#1b2a3a] will-change-transform" onClick={pick}>
      {map.map.features.map((feature) => (
        <path
          key={feature.properties.tag} data-tag={feature.properties.tag} d={outline(feature, height)} fill={feature.properties.color}
          fillRule="evenodd" stroke="#000" className="cursor-pointer"
        >
          <title>{feature.properties.name}</title>
        </path>
      ))}
      {Object.entries(map.capitals).map(([tag, [x, y]]) => (
        <circle key={tag} cx={x} cy={height - y} r={5} fill="#fff" pointerEvents="none" />
      ))}
    </svg>
  );
});

export default function MapPreview({ map, selected, onSelect }: { map: CustomMap; selected: string | null; onSelect: (tag: string) => void }) {
  const { width, height } = map.size;
  const highlight = useMemo(() => {
    const feature = map.map.features.find((entry) => entry.properties.tag === selected);
    return feature && outline(feature, height);
  }, [map, selected, height]);
  return (
    <div className="relative">
      <World map={map} onSelect={onSelect} />
      <svg viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 w-full will-change-transform">
        {highlight && <path d={highlight} fill="none" stroke="#fff" strokeWidth={4} />}
      </svg>
    </div>
  );
}
