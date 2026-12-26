// What a host is told about a finished map: what differs from the game, in
// words for people who never opened a mod. The codes and files behind it come
// apart from that, for those who make mods.

export interface Doubt {
  kind: DoubtKind;
  /** The nation it is about, or null for the whole map. */
  tag: string | null;
  /** What exactly, such as which spirits. `Codes` stand between backticks. */
  lines?: string[];
  /** How many things it is about, when that isn't one per line or nation. */
  amount?: number;
  /** For mod makers: codes, files and folders. */
  details?: string[];
}

export interface DoubtWords {
  title: string;
  /** What happened and what players see of it. */
  about: string;
  todo: string;
}

interface Kind {
  /** Only a host can tell whether it's right. The others are good to know. */
  needsLook: boolean;
  /** `n`: how many things (spirits, mods, states), or else nations. */
  words: (n: number) => DoubtWords;
}

const many = (n: number, one: string, more: string) => (n === 1 ? one : `${n.toLocaleString("en")} ${more}`);

/** In the order a host sees them. */
const KINDS = {
  "missing-mods": {
    needsLook: true,
    words: (n) => ({
      title: many(n, "A mod of this save is missing", "mods of this save are missing"),
      about: `The save was played with ${n === 1 ? "it" : "them"}, but this map was made without. Names, flags, leaders or whole nations can be wrong.`,
      todo: `Go to Mods, add ${n === 1 ? "it" : "them"} and make the map again. Mods that only change music or graphics can stay out.`,
    }),
  },
  "extra-mods": {
    needsLook: true,
    words: (n) => ({
      title: many(n, "A mod is on that the save didn't use", "mods are on that the save didn't use"),
      about: `This map was made with ${n === 1 ? "it" : "them"}, but the save was played without. Names, leaders or borders can be different from your game.`,
      todo: `Go to Mods, switch ${n === 1 ? "it" : "them"} off and make the map again. If your game is going to use ${n === 1 ? "it" : "them"}, leave it like this.`,
    }),
  },
  "mod-changed": {
    needsLook: true,
    words: (n) => ({
      title: "The save and the mods don't quite match",
      about: `They disagree about ${many(n, "one state", "states")} (the pieces of land the map is made of). Most likely a mod was updated after the save was made, so some borders can be wrong.`,
      todo: "Look at the borders on the map. If they're wrong, make a new save with the mods as they are now and use that one.",
    }),
  },
  "no-land": {
    needsLook: true,
    words: (n) => ({
      title: many(n, "A nation has no land on the map", "nations have no land on the map"),
      about: `In the save ${n === 1 ? "it owns" : "they own"} land, but none of that land is on this map. Most likely a mod is missing, or was updated after the save was made.`,
      todo: "Check that all your mods are on under Mods. Nobody can pick a nation without land.",
    }),
  },
  "no-name": {
    needsLook: true,
    words: (n) => ({
      title: many(n, "A nation has no name", "nations have no name"),
      about: `The mods don't have one for ${n === 1 ? "it" : "them"}, so players see a three-letter code.`,
      todo: "Click the nation and type the right name.",
    }),
  },
  "built-name": {
    needsLook: true,
    words: (n) => ({
      title: many(n, "A nation's name may be wrong", "nations' names may be wrong"),
      about: `The mod puts ${n === 1 ? "this name" : "these names"} together while the game is running, and GameMaster can't follow all of that.`,
      todo: `Compare ${n === 1 ? "it" : "them"} with your game. If a name is different, click the nation and change it.`,
    }),
  },
  "same-name": {
    needsLook: true,
    words: (n) => ({
      title: `${n} nations share a name with another one`,
      about: "Players pick a nation by its name, so no two can be the same. GameMaster put their three-letter codes behind the names.",
      todo: "Click a nation to give it a clearer name, or leave them like this.",
    }),
  },
  "empty-land": {
    needsLook: true,
    words: (n) => ({
      title: many(n, "This may not be a real nation", "nations may not be real ones"),
      about: `${n === 1 ? "It looks" : "They look"} like empty land: nobody leads ${n === 1 ? "it" : "them"} and there are no factories or troops, or the name says so.`,
      todo: "If nobody should play it, click it and switch Playable off.",
    }),
  },
  ideology: {
    needsLook: true,
    words: (n) => ({
      title: many(n, "A nation has an unknown ideology", "nations have an unknown ideology"),
      about: "The mods on this map don't say what it is, so its name and colour can look odd.",
      todo: "Check that all your mods are on under Mods. The one it comes from is probably missing.",
    }),
  },
  "no-save": {
    needsLook: false,
    words: () => ({
      title: "Some numbers are estimates",
      about: "This map was made without a save game. Resources, manpower and stability are worked out from the mods' files and can be a little off.",
      todo: "Nothing. If you want them exact, start the game, save on the first day and make the map from that save.",
    }),
  },
  "left-out": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A national spirit is left out", "national spirits are left out"),
      about: `Most nations have ${n === 1 ? "it" : "them"}, so ${n === 1 ? "it says" : "they say"} little about a single one. Mods often use such spirits to keep track of something. GameMaster doesn't list ${n === 1 ? "it" : "them"}, to keep the nations' panels short.`,
      todo: `Nothing. ${n === 1 ? "It's" : "They're"} only left out here, your game stays the same.`,
    }),
  },
  "spirit-name": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A national spirit has no name in the game", "national spirits have no name in the game"),
      about: `The name is missing in the mods, so the game shows a code there. GameMaster shows a readable name instead. ${n === 1 ? "The spirit itself works" : "The spirits themselves work"} normally.`,
      todo: "Nothing. It's a small slip in the mod. If you know who makes it, send them the part for mod makers.",
    }),
  },
  "spirit-choice": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A national spirit's name may be different", "national spirits' names may be different"),
      about: `The mod picks ${n === 1 ? "its name" : "their names"} while the game is running, so your game can show another one.`,
      todo: "Nothing. It's only about the name.",
    }),
  },
  "no-leader": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A nation has no leader yet", "nations have no leader yet"),
      about: `The party in power has nobody, so the game makes someone up. Players see "Picked at random by the game".`,
      todo: "Nothing.",
    }),
  },
  "leader-name": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A leader's name may be wrong", "leaders' names may be wrong"),
      about: "GameMaster couldn't read the whole name out of the mod.",
      todo: "Nothing. A leader's name can't be changed here, and nothing depends on it.",
    }),
  },
  "lost-portrait": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A leader's picture wasn't found", "leaders' pictures weren't found"),
      about: "The mod says which picture to use, but that picture isn't there. Players see the leader's initials instead.",
      todo: "Nothing. If your game does show the picture, a mod is probably missing under Mods.",
    }),
  },
  "no-portrait": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A leader has no picture", "leaders have no picture"),
      about: "The game has none either. Players see the leader's initials instead.",
      todo: "Nothing.",
    }),
  },
  "no-flag": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A nation's flag wasn't found", "nations' flags weren't found"),
      about: "Players see a plain flag with a three-letter code instead.",
      todo: "Nothing. If your game does show a flag, a mod is probably missing under Mods.",
    }),
  },
  "no-colour": {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A nation has no colour of its own", "nations have no colour of their own"),
      about: `The mods don't have one for ${n === 1 ? "it" : "them"}, so GameMaster picked one.`,
      todo: "Nothing. If you'd like another one, click the nation and pick it.",
    }),
  },
  war: {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A nation is at war", "nations are at war"),
      about: "Losses and bombing change stability and war support, and GameMaster can't work out by how much. Those two can be a few points off.",
      todo: "Nothing.",
    }),
  },
  occupied: {
    needsLook: false,
    words: (n) => ({
      title: many(n, "A state is held by an enemy", "states are held by an enemy"),
      about: "The map shows who the land belongs to, not whose troops are on it.",
      todo: "Nothing.",
    }),
  },
  "same-land": {
    needsLook: false,
    words: (n) => ({
      title: "The mod has some land twice",
      about: `${many(n, "One state shares", "states share")} pieces of land with each other, which is a slip in the mod. The borders there can look a little different from your game.`,
      todo: "Nothing. If you know who makes the mod, send them the part for mod makers.",
    }),
  },
} satisfies Record<string, Kind>;

export type DoubtKind = keyof typeof KINDS;

export interface DoubtGroup extends DoubtWords {
  kind: DoubtKind;
  needsLook: boolean;
  doubts: Doubt[];
  /** Everything for mod makers, each line once. */
  details: string[];
}

export const needsLook = ({ kind }: Doubt) => KINDS[kind].needsLook;

/** One group per kind of thing, however many nations have it. What needs a
 * look comes first. */
export function groupDoubts(doubts: readonly Doubt[]): DoubtGroup[] {
  return (Object.keys(KINDS) as DoubtKind[]).flatMap((kind) => {
    const own = doubts.filter((doubt) => doubt.kind === kind);
    if (own.length === 0) return [];
    const things = own.reduce((sum, { amount, lines }) => sum + (amount ?? Math.max(1, lines?.length ?? 0)), 0);
    return [{ kind, needsLook: KINDS[kind].needsLook, ...KINDS[kind].words(things), doubts: own, details: [...new Set(own.flatMap(({ details }) => details ?? []))] }];
  });
}

/** `a`, `b` and so on, but not hundreds of them. */
export function codes(list: readonly (string | number)[], most = 20): string {
  const more = list.length - most;
  return list.slice(0, most).map((code) => `\`${code}\``).join(", ") + (more > 0 ? ` and ${more.toLocaleString("en")} more` : "");
}
