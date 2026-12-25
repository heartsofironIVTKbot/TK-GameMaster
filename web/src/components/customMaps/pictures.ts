import { useEffect, useMemo, useState } from "react";
import type { MapReader } from "@/lib/mapReader/workerClient";

export interface Pictures {
  /** Null: there is no such picture. */
  get(path: string, width?: number): Promise<string | null>;
  clear(): void;
}

/** A saved map's have an address of their own. */
export const SAVED_PICTURES: Pictures = { get: (address) => Promise.resolve(address), clear: () => {} };

/** The flags, portraits and icons of the map on screen, each taken out of the
 * mod files once and shown from this tab's memory. */
export class PictureShelf implements Pictures {
  private readonly reader: MapReader;
  private readonly urls = new Map<string, Promise<string | null>>();

  constructor(reader: MapReader) {
    this.reader = reader;
  }

  get(path: string, width?: number): Promise<string | null> {
    const key = `${width ?? ""}:${path}`;
    let url = this.urls.get(key);
    if (!url) {
      url = this.reader
        .picture(path, width)
        .then((picture) => picture && URL.createObjectURL(picture))
        .catch(() => null);
      this.urls.set(key, url);
    }
    return url;
  }

  clear(): void {
    for (const url of this.urls.values()) void url.then((ready) => ready && URL.revokeObjectURL(ready));
    this.urls.clear();
  }
}

/** Path → address, for all of these at once: one redraw instead of one per
 * icon. Null until they are ready. */
export function usePictures(shelf: Pictures, paths: readonly string[], widthOf: (path: string) => number | undefined): ReadonlyMap<string, string | null> | null {
  const wanted = paths.join("\n");
  const [found, setFound] = useState<{ wanted: string; shelf: Pictures; urls: ReadonlyMap<string, string | null> } | null>(null);
  useEffect(() => {
    let gone = false;
    const all = wanted ? wanted.split("\n") : [];
    void Promise.all(all.map(async (path) => [path, await shelf.get(path, widthOf(path))] as const)).then((urls) => {
      if (!gone) setFound({ wanted, shelf, urls: new Map(urls) });
    });
    return () => {
      gone = true;
    };
  }, [shelf, wanted, widthOf]);
  return useMemo(() => (found?.wanted === wanted && found.shelf === shelf ? found.urls : null), [found, wanted, shelf]);
}
