// Mod folders as the library keeps them, and what of making maps from them
// only a browser can do.
import { sizeOfIcon } from "../../src/lib/focusTrees/finishTree.ts";
import { makePack, openPack, planFocusPack, planPack, withFocuses } from "../../src/lib/modLibrary/modPack.ts";

export const webpOf = (letter, size = 40) => {
  const bytes = new Uint8Array(size).fill(letter.charCodeAt(0));
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WEBP"), 8);
  return bytes;
};

/** Stands in for a browser's pictures: cuts are remembered, not drawn. */
export const pictureTools = (cuts = []) => ({
  convert: async (bytes) => new Blob([webpOf("o", 20 + (bytes.length % 7))]),
  cut: async (bytes, count, frame, id) => (cuts.push([id, count, frame, bytes.length]), sizeOfIcon(id, 24, 24, false)),
  sheet: async () => new Blob([webpOf("s", 60)]),
});

/** Stores these folders in the library, the game first. `old`: as they were
 * kept before 25 December 2026, when whole events came in. `more`: about the
 * entry in its list. */
export async function putInLibrary(library, folders, { old = false, more = {} } = {}) {
  const stacked = [];
  for (const folder of folders) {
    const both = [];
    let version = null;
    for (const plan of [planPack, planFocusPack]) {
      const planned = { ...(await plan(folder)) };
      if (old) delete planned.whole;
      const { parts } = await makePack(folder, planned, async (bytes, frames, strip) => webpOf(strip ? "t" : "i", 20 + (bytes.length % 50)));
      const files = [];
      for (const [name, part] of parts) {
        await library.putFile(planned.fingerprint, name, new Uint8Array(await part.arrayBuffer()));
        files.push({ name, size: part.size });
      }
      const { fingerprint, name, isGame, whole } = planned;
      version = version
        ? { ...version, focuses: { fingerprint, files, filesDate: 1, ...(whole && { whole }) } }
        : { fingerprint, files, name, workshopId: null, isGame, filesDate: 1, addedAt: 1, ...more };
      const texts = [...parts].filter(([part]) => /^(texts|trees)-/.test(part)).map(([, part]) => part);
      both.push(await openPack(fingerprint, texts, (part, start, size) => library.readFile(fingerprint, part, start, size)));
    }
    await library.saveVersion(version);
    stacked.push({ folder: withFocuses(...both), whole: both[1].info.whole === true, version });
  }
  return stacked;
}
