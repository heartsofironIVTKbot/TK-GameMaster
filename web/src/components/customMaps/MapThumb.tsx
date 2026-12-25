"use client";

import { useEffect, useRef, useState } from "react";
import { shownAddress, type ListedMap } from "@/lib/customMaps/savedMap";
import type { MapCollection } from "@/lib/mapReader/customMap";
import { versionedMapUrl } from "@/lib/mapVersion";

const NOT_PLAYABLE = "#39443d";

function paint(canvas: HTMLCanvasElement, { features, water }: MapCollection, off: ReadonlySet<string>) {
  let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { properties, geometry } of features) {
    if (properties.slot_key === null) continue; // Some worlds are mostly empty land.
    for (const [ring] of geometry.coordinates) {
      for (const [x, y] of ring) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
    }
  }
  const context = canvas.getContext("2d");
  if (!context || right <= left) return;
  // Fill the card: the poles or the far ends of the oceans may fall off, but
  // never more than a quarter. A tall world gets sea at its sides instead.
  const [across, down] = [canvas.width / (right - left), canvas.height / (top - bottom)];
  const scale = Math.min(Math.max(across, down), Math.min(across, down) / 0.75);
  const [shiftX, shiftY] = [(canvas.width - (right - left) * scale) / 2, (canvas.height - (top - bottom) * scale) / 2];
  if (water) {
    context.fillStyle = water;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.lineWidth = 0.5;
  context.strokeStyle = "#101827";
  for (const { properties, geometry } of features) {
    context.beginPath();
    for (const polygon of geometry.coordinates) {
      for (const ring of polygon) {
        ring.forEach(([x, y], index) => context[index === 0 ? "moveTo" : "lineTo"](shiftX + (x - left) * scale, shiftY + (top - y) * scale));
        context.closePath();
      }
    }
    context.fillStyle = off.has(properties.tag) ? NOT_PLAYABLE : properties.color;
    context.fill("evenodd");
    context.stroke();
  }
}

/** A saved map in small, drawn from the real thing once it is in view. */
export default function MapThumb({ map }: { map: ListedMap }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const stop = new AbortController();
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      // The same address the live map uses, so it is only ever fetched once.
      fetch(versionedMapUrl(`${shownAddress(map.id)}/map`), { signal: stop.signal })
        .then((answer) => (answer.ok ? (answer.json() as Promise<MapCollection>) : Promise.reject(new Error(`HTTP ${answer.status}`))))
        .then((collection) => {
          paint(element, collection, new Set(map.nations.filter((nation) => !nation.playable).map((nation) => nation.tag)));
          setReady(true);
        })
        .catch(() => {}); // The card still says what it is.
    });
    watch.observe(element);
    return () => {
      stop.abort();
      watch.disconnect();
    };
  }, [map]);
  return <canvas ref={canvas} width={440} height={160} aria-hidden className={`block h-20 w-full bg-[#0f1d21] transition-opacity duration-500 ${ready ? "" : "opacity-60"}`} />;
}
