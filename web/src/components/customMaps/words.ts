// Dates and sizes as the Custom maps page writes them.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 17.12.2026 */
export const day = (time: number) => new Date(time).toLocaleDateString("en-GB").replaceAll("/", ".");

/** The game's own "1941.3.28" → "28 March 1941". */
export function gameDay(date: string | null): string | null {
  const [year, month, dayOfMonth] = (date ?? "").split(".").map(Number);
  return MONTHS[month - 1] && dayOfMonth ? `${dayOfMonth} ${MONTHS[month - 1]} ${year}` : date;
}

/** What a map is called until its host says otherwise. The game names saves
 * itself ("LHQ_1937_05_03_22"), which tells players nothing. */
export function suggestName(saveFile: string | null, mods: readonly string[], date: string | null): string {
  const file = (saveFile ?? "").replace(/\.hoi4$/i, "").trim();
  if (file && !/^([A-Z0-9]{2,4}_\d{4}_\d{2}_\d{2}_\d{2}|autosave.*)$/i.test(file)) return file;
  return [mods.at(-1) ?? "Hearts of Iron IV", gameDay(date)].filter(Boolean).join(", ");
}

/** Which moment and mods a map's focus trees show. */
export function treesNote(date: string | null, mods: readonly string[]): string {
  const [first, ...more] = mods;
  const named = !first ? "the game without mods" : more.length === 0 ? first : more.length === 1 ? `${first} and ${more[0]}` : `${first} and ${more.length} other mods`;
  return `${gameDay(date) ?? "The start of the game"}, ${named}`;
}

export const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

export const count = (amount: number, one: string, many = `${one}s`) => `${amount.toLocaleString("en")} ${amount === 1 ? one : many}`;

/** Every colour the host picked, once each. */
export const usedColors = (nations: readonly { color?: string }[]) => [...new Set(nations.flatMap(({ color }) => color ?? []))].slice(0, 24);

/** "Hungary, Romania and Serbia" */
export const andList = (names: readonly string[]) => new Intl.ListFormat("en-GB").format(names);
