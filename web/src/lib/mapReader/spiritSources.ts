// Where a national spirit comes from, and why it has no name: what someone who
// makes mods needs to put it right.
import { codes, type Doubt } from "./doubts.ts";
import type { GameFiles } from "./gameFiles.ts";

export interface NamelessSpirit {
  tag: string;
  id: string;
  /** What the game looks its name up with, and shows when there is none. */
  code: string;
  /** What players see here instead. */
  shown: string;
}

export interface LeftOutSpirit {
  id: string;
  name: string;
  /** How many of the nations have it. */
  nations: number;
}

const decoder = new TextDecoder("utf-8");
const escaped = (code: string) => code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Spirit → "made in `file` (mod)". The last file in load order counts. */
async function findMakers(files: GameFiles, ids: ReadonlySet<string>): Promise<Map<string, string>> {
  const makers = new Map<string, string>();
  const paths = files.inLoadOrder(["common/ideas", "common/dynamic_modifiers"].flatMap((folder) => files.list(folder, ".txt")));
  const contents = await files.readAll(paths);
  for (const [index, bytes] of contents.entries()) {
    const text = decoder.decode(bytes);
    for (const id of ids) {
      if (!text.includes(id) || !new RegExp(`^[^#\\r\\n]*?(?<![\\w.-])${escaped(id)}\\s*=\\s*\\{`, "m").test(text)) continue;
      makers.set(id, `made in \`${files.originOf(paths[index])}\` (${files.modOf(files.layerOf(paths[index]))})`);
    }
  }
  return makers;
}

/** Code → the file that has a name for it, but that another mod replaced. */
async function findLostNames(files: GameFiles, wanted: ReadonlySet<string>): Promise<Map<string, string>> {
  const lost = new Map<string, string>();
  for (const { path, from, by, read } of files.replacedTexts) {
    const text = decoder.decode(await read());
    for (const code of wanted) {
      if (!text.includes(code) || !new RegExp(`^[ \\t]*${escaped(code)}:\\d*[ \\t]*"`, "m").test(text)) continue;
      lost.set(code, `${files.modOf(from)} has a name for it in \`${path}\`, but ${files.modOf(by)} replaces that file and leaves this line out`);
    }
  }
  return lost;
}

export async function spiritDoubts(files: GameFiles, nameless: readonly NamelessSpirit[], leftOut: readonly LeftOutSpirit[], nations: number): Promise<Doubt[]> {
  if (nameless.length + leftOut.length === 0) return [];
  const [makers, lost] = await Promise.all([
    findMakers(files, new Set([...nameless, ...leftOut].map(({ id }) => id))),
    findLostNames(files, new Set(nameless.map(({ code }) => code))),
  ]);
  const about = (id: string) => `\`${id}\`: ${makers.get(id) ?? "made while the game is running"}.`;
  const doubts: Doubt[] = [];
  if (leftOut.length > 0) {
    doubts.push({
      kind: "left-out", tag: null,
      lines: leftOut.map((spirit) => `"${spirit.name}": ${spirit.nations} of ${nations} nations have it`),
      details: [...leftOut.map(({ id }) => about(id)), "Anything more than 60% of the nations have is left out. Its effect on stability and war support still counts."],
    });
  }
  for (const tag of new Set(nameless.map((spirit) => spirit.tag))) {
    const own = nameless.filter((spirit) => spirit.tag === tag);
    doubts.push({
      kind: "spirit-name", tag,
      lines: own.map(({ shown, code }) => `Here: "${shown}". In the game: ${codes([code])}`),
      details: own.map(({ id, code }) => `${about(id)} ${lost.has(code) ? `${lost.get(code)}.` : `No English text file has a line for ${codes([code])}.`}`),
    });
  }
  return doubts;
}
