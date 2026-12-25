import { formatOwnTime } from "./sessionTime.ts";

/** Links are put aside while the marks go: "https://a.b/x__y__z" has no bold part. */
const LINK = /https?:\/\/[^\s<>()[\]\ue000\ue001]*[^\s<>()[\]*_~|`.,!?:;\ue000\ue001]/g;

/**
 * The host's note as plain text. Hosts write it for Discord, so its marks
 * for bold, headings and quotes go, custom emojis become their names, and
 * what only Discord can show is named. Times stay as they are: see noteTimes.
 */
export function plainNote(text: string | null | undefined): string {
  const links: string[] = [];
  let note = (text ?? "")
    .replace(/[\u200b\ue000\ue001]/g, "")
    .replace(/\|\|(?=\S)[\s\S]*?\S\|\|/g, "(hidden, see Discord)")
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<#\d+>/g, "the channel linked in Discord")
    .replace(/<@&\d+>/g, "@role")
    .replace(/<@!?\d+>/g, "@player")
    .replace(/<\/([^:>\n]+):\d+>/g, "/$1")
    .replace(/<(https?:\/\/[^\s>]+)>/g, "$1")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
    .replace(LINK, (link) => `\ue000${links.push(link) - 1}\ue001`)
    .replace(/^(?:>>> |> |#{1,3} |-# )/gm, "");
  // Marks sit inside each other: __**Rules**__.
  for (let round = 0; round < 3; round++) {
    note = note
      .replace(/(\*\*\*|\*\*|__|~~|`{1,3})(?=\S)([\s\S]*?\S)\1/g, "$2")
      .replace(/(^|[\s(])\*(?=\S)([^*\n]*[^\s*])\*(?=$|[\s).,!?:;])/gm, "$1$2")
      .replace(/(^|[\s(])_(?=\S)([^_\n]*[^\s_])_(?=$|[\s).,!?:;])/gm, "$1$2");
  }
  return note.replace(/\ue000(\d+)\ue001/g, (_, index) => links[Number(index)]).trim();
}

/** Discord's times (<t:1767225600:R>) in the reader's own time zone. In the
 * browser only: the server doesn't know the reader's. */
export function noteTimes(note: string): string {
  return note.replace(/<t:(\d{1,11})(?::[a-zA-Z])?>/g, (_, seconds) => formatOwnTime(Number(seconds)));
}
