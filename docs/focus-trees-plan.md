# Focus trees on the live map (plan)

A **Focus tree** button in a nation's panel opens a window that looks like
HOI4's own: the nation's real tree, to drag and zoom, with a description box
for every focus. Steps 1 (the reader) and 2 (the window, Road to 56 only) are
live since 24 Dec 2026, step 3 (all built-in maps) and step 4 (maps hosts make
themselves) since 25 Dec 2026.

## Custom maps, as they stand on 25 Dec 2026

Saving a map also saves every nation's focus tree, without anything extra for
the host. Players open them from the nation's panel, like on a built-in map. On
a map made from a save, finished focuses are marked.

- The host's browser makes the trees from the mod library's copies. The server
  checks every field and leaves out a nation whose tree isn't sound.
- A map stores only its trees' text (Road to 56: 6.5-7 MB; Lord of the Rings:
  0.9 MB). The icons stay in the library, which keeps them for as long as a map
  uses them.
- **Mods added to the library before the afternoon of 25 Dec 2026 need dropping
  in once more, the game itself first.** Until then a map's trees open without Compare, or not at
  all where the library has no trees for that mod. The Finish step says so.
- A map whose trees fail is still saved, without them. Maps saved before this
  have none; make them again to get them.
- Checked on this PC with the real mods: all 100 nations of Road to 56 TK and all
  35 of Lord of the Rings get exactly the trees, sums and small icons of the
  built-in maps. Saving takes 16 s for Road to 56, 3 s for Lord of the Rings. A
  real Road to 56 save (1 December 1937) gives 105 nations their trees.
- Code: `web/src/lib/customMaps/makeTrees.ts` (browser), `savedTrees.ts` (the
  check), `/api/custom-maps/[id]/tree/[place]`.

## Compare paths, as it stands on 25 Dec 2026

"Compare" in the focus window puts two paths of a tree side by side, or two
sets of focuses the player clicks together. All of it is worked out in the
player's browser; the server only hands out one more file per nation, and only
when somebody presses the button.

- **What a focus gives** is written down as numbers when the trees are made
  (`gains.ts`), next to the sentences of the tooltip and from the same script.
  Anything that has no number is quoted. What depends on the game (chance, a
  war, somebody's answer) is quoted under "Depends on your game" and never
  added.
- **Adding up** (`addUp.ts`) does the focuses in an order the game allows and
  keeps track of what the nation has: a spirit that takes the place of another
  counts once, a law replaces the law before it, a new leader brings their own
  traits. What ends by itself is shown apart from what stays.
- **Paths that can't go together** (`focusOrder.ts`): besides the tree's own
  "mutually exclusive" there are focuses that only a condition keeps apart, and
  sister paths of different ideologies. Of those one is taken, and the others
  can be chosen under "choices on the way".
- **Time** is for the path and for everything in the tree that still fits with
  it. A focus waits for its start date, or for the days the mod wants after
  another one. A focus nobody picks (an event or another nation completes it)
  takes no time.
- **What a focus asks for** is there by then: a spirit it wants counts as held, so
  that "riots become smaller" is a gain. The page says so where it does that.
- **Dangers** (`dangers.ts`): civil war, becoming a puppet, being annexed, lost
  land, being attacked and going to war. Events and decisions are followed
  three steps from the focus. It says what can happen, not how likely it is.
- No score and no "best path": which numbers matter is up to the player.
- **What is only shown doesn't count.** Mods often show what a decision or an
  answer would bring (`effect_tooltip`). That is quoted, never added.
- **Order and room.** Before a focus come those that bring about what it asks
  for, complete it, or could not be done any more after it; a spirit with an end
  day that has to be gone is waited for, and what starts such a clock goes first.
  Focuses for one government are done together. A state gets no more levels of a
  building than fit, and the window says how many were left out.
- **What goes again.** A spirit ends with its days, with its `cancel`, or when it
  isn't `available` any more (a land reform only lasts under a communist
  government). A party can't fall below 0% or rise above 100%, and what it wins
  the others lose, each by its size. The last part is assumed: the game's files
  don't say how the others shrink, and nobody has checked it in a running game.
- **Flags for the kind of government** (`KR_is_socialist` in Kaiserreich) are read
  from what the mod does when the ruling party changes.
- **Numbers a mod works out itself** (Old World Blues, Millennium Dawn) are kept
  as short sums (`scores.ts`, `scoreSteps.ts`, `sums.ts`) and worked out in the
  browser from what the chosen focuses did before.

Checked: all 1,481 paths of the 100 trees add up without an impossible focus,
each in less than a tenth of a second; the Soviet Left and Right Opposition were added up by hand.

**Every other mod** (nothing of it is live yet): the same code read the game
without mods and 16 mods, with 0 impossible paths and no choice without effect.

| Mod | Nations with a tree | Focuses | Paths | All counted / partly / only quoted (%) | Samples right |
| --- | --- | --- | --- | --- | --- |
| Millennium Dawn | 231 | 23,648 | 3,932 | 17 / 62 / 22 | 33/34 |
| Road to 56 | 100 | 16,168 | 1,456 | 24 / 55 / 21 | 30/32 |
| Old World Blues | 221 | 13,469 | 958 | 33 / 38 / 29 | 26/27 |
| Kaiserreich | 109 | 11,455 | 1,019 | 37 / 50 / 13 | 28/31 |
| The game without mods | 99 | 10,788 | 1,112 | 20 / 54 / 26 | 28/28 |
| Equestria at War | 155 | 8,608 | 1,246 | 37 / 42 / 21 | 26/26 |
| 1939 Europe vs. 2026 Africa | 49 | 6,073 | 398 | 25 / 64 / 11 | 15/15 |
| Novum Vexillum | 163 | 4,864 | 2,649 | 45 / 36 / 19 | 21/23 |
| Their Finest Bruh | 38 | 4,558 | 367 | 23 / 56 / 20 | 20/20 |
| Their Finest Cope | 38 | 4,203 | 345 | 23 / 58 / 19 | 16/17 |
| BFFU 2 | 41 | 4,159 | 288 | 24 / 61 / 15 | 14/17 |
| Great War Redux | 99 | 3,691 | 795 | 25 / 53 / 23 | 20/22 |
| Lord of the Rings | 35 | 3,297 | 346 | 33 / 31 / 36 | 21/22 |
| Hearts of Oak 2 | 47 | 2,488 | 181 | 17 / 68 / 14 | 19/19 |
| The Great War | 70 | 2,420 | 792 | 38 / 40 / 21 | 17/17 |
| Horstorical | 22 | 1,953 | 118 | 40 / 45 / 15 | 13/16 |
| The Great Curfuffle | 21 | 1,067 | 114 | 69 / 25 / 7 | 16/18 |
| The Fire Rises | 6 | 242 | 19 | 2 / 83 / 14 | 17/22 |

"Samples right": focuses and paths compared with the mod's script by independent
checkers in four rounds (380 of 406); nearly all that was wrong was fixed
afterwards, together with most of what playing every path of every mod brought up.
A focus is "partly" counted when some of it can't be a number (an event with several answers,
a decision it unlocks, a war).

Limits: it counts from the first day of the scenario; an event counts only when
it has a single choice, the others are named; a danger more than three steps away
isn't found. Whether a focus can be started at all (a war, land it asks for)
stands in its own window and isn't checked by the sum. Only the tree a
nation has on day one is read, not one it is given later (`load_focus_tree`).
What a mod sets anew every day, such as the budget in Millennium Dawn, is
quoted.

## Every built-in map, 25 Dec 2026

All fourteen maps on `/explore` have focus trees. Three of them are new there:
Old World Blues (221 nations), Equestria at War (156) and Lord of the Rings
(36). `web/scripts/build-nation-panels.mjs` draws those from the mod's own files
(`draws` in `builtInMaps.mjs`), with their regions, capitals and resources.
They are for looking around: games on them still use a map from Custom maps.

- **The start that counts.** Some mods have several starts on one day or a day
  apart. Horstorical's "War in the West" removes Asia, and Their Finest Bruh's
  second start has fewer nations. `start` in `builtInMaps.mjs` picks the one the
  site's map shows. The map reader now also tells starts apart by their hour.
- **Nations without a tree** have none, or an empty one, in the mod: about 180
  small ones in The Fire Rises, 64 in Novum Vexillum, a few elsewhere
  (`EVERY_TREE` in `web/tests/mapVersions.test.mjs`).
- **The Fire Rises** shows six trees: France, Germany, Japan, China, Russia and
  the USA. The mod hands out the others by script while a game runs. Players with
  its MP sub-mod are told that it can differ.
- **Millennium Dawn** is by far the biggest (158 MB of the 540). Sent to a
  player it is small: one nation is 30 to 300 KB.
- **Several maps at once:** `NO_TIDY=1` for each, then once `tidy`.

## Base game and Kaiserreich, 25 Dec 2026

Listed in `web/src/lib/mapVersions.ts` (mods), `web/scripts/builtInMaps.mjs`
(outlines) and `web/src/lib/focusTrees/source.ts`; the note under the tree's
title is in `FocusTreeButton.tsx`. Every nation on both maps has a tree. The
nation panels of these two still come from `scripts/hoi4_scraper.py`.

- 11 nations of Kaiserreich (Austria, Turkey, Egypt and others) can start nothing on
  day one: their trees wait for an event such as Black Monday.
- Games in the Kaiserreich mode also use "Kaiserreich FFA" (3820086060), which
  wasn't on the PC the trees were made on. The tree's note names it.
- Small icons in texts may be PNG files, and invisible ones that only stretch
  the game's tooltip are left out.

## The two versions of Road to 56, as they stand on 25 Dec 2026

Sub-mods change nations and focus trees but not the map, so Road to 56 has one
map and two sets of nations and trees: plain, and with TommyKay's sub-mod (which
needs the Roleplay one).

- **Which one a game gets** follows from its own mod list (`mapVersions.ts`): with
  TommyKay's sub-mod in it, the TK one, else the plain one. Nobody has to choose
  anything. Other mods in the list are named in the focus window ("This game also
  has …, which can change it"). The Great Game always has the TK one.
- **Nation panels** come from the same reader as the trees
  (`web/scripts/build-nation-panels.mjs`, a few seconds), no longer from the old
  scraper. Next to a real save of day one they are right for 85 of 100 nations'
  army sizes (54 before), 86 for spirits (58), 99 for war support (83) and 85 for
  stability (66).
- **When one of the mods updates on Steam:** `node scripts/build-nation-panels.mjs`
  and `node scripts/build-focus-trees.mjs`, in `web/`.
- **Size:** 99 MB of files in `web/public/maps/focus/`, about 40 MB more than
  before. They are only handed out one nation at a time.

## Sections, as they stand on 24 Dec 2026

The list on the left sorts every tree into Politics, Economy, Army, Navy, Air,
Foreign policy and Special. One click goes there and dims the rest. Politics
lists the paths a nation chooses between, each with the game's own icon of its
ideology.

- **No mod says this**, so `web/src/lib/mapReader/focusParts.ts` works it out:
  from the mod's filters, from what the rewards are about, and from what hangs
  together. The ideology of a path comes from the script: who it puts in power,
  whose support it raises, who has to rule for it.
- **In doubt it names no ideology.** The question mark means that the path is still
  open, such as Germany's Coup Hitler, or that the script doesn't say.
- **Special** holds trees of several nations (ABDACOM), a nation's own mechanics
  (Inner Circle, Congress) and choices the mod's own buttons name (Colonies).
- **A focus can be in two sections**, such as the New Deal's in Politics and
  Economy.
- **Checked** against the mod's own buttons, which 11 trees have, and by hand
  for the seven majors (`web/tests/focusParts.test.mjs`).

## Step 2 as it stands on 24 Dec 2026

- **Files:** `web/scripts/build-focus-trees.mjs` writes one file per nation and
  one small picture per icon into `web/public/maps/focus/` (for the sizes, see the two versions above), and
  the list of them into `web/src/data/focusTrees/`. Run it again, from `web`,
  when a mod updates: `node scripts/build-focus-trees.mjs`.
- **Window:** `web/src/components/focus/`, with the moving, drawing and
  searching in `web/src/lib/focusTrees/`.
- **Compared with the real game**, side by side, on Germany's tree. The hover
  box follows the game's order and wording, with its ticks and crosses for the
  start of the game. What nobody can know beforehand gets a dot.
- **Compared with a real save from the first day:** about 23,000 ticks and
  crosses of all nations. 17 were wrong; what caused them is fixed and tested.
- **Small icons in front of modifiers and rewards.** Most are named by the
  Roleplay sub-mod's own texts. `web/src/lib/mapReader/lineIcons.ts` picks one
  for the rest: buildings and resources have their own, and lines written by
  hand get that of the modifier they name. Every modifier line has one. All 451
  are together in one picture of 124 KB, loaded once for all nations.
- **For steps 3 and 4:** the plain game has icons for about 7 in 10 modifiers,
  so maps without such a sub-mod show fewer. The mod library's tree packs don't
  hold these icons yet: add them to `planFocusPack` (strips of pictures whole).
  Screen readers hear resource icons by Road to 56's order (`ICON_WORDS` in
  `web/src/lib/focusTrees/text.ts`); a mod with its own resources needs its own.
- **Traffic, before any cache:** Germany, the biggest tree, takes 142 KB for the
  tree, 124 KB for the small icons and 137 KB for the first pictures on a phone.
  The middle nation's tree is about 42 KB. All pictures of a tree: 0.6 MB for
  the middle nation, 1.6 MB for Germany, and only for someone who looks at every
  corner.
- **Still to check once it is live:** that Cloudflare keeps the trees like the
  maps (ask for one twice; the second answer should say `HIT`).

## Step 1 as it stands on 24 Dec 2026

`web/src/lib/mapReader/focusTrees.ts` reads the trees, `focusTexts.ts` puts each
nation's together, and `words.ts` with its helpers says what a focus needs and
does. The same code reads mods from folders, from the library and with a save.

| Map | Rewards fully in words | Conditions fully in words |
| --- | --- | --- |
| Vanilla | 98.6 % | 99.9 % |
| Road to 56 + RP + TommyKay | 98.2 % | 99.9 % |
| Kaiserreich | 98.4 % | 99.8 % |
| Millennium Dawn | 87.9 % | 99.4 % |
| Old World Blues | 99.7 % | 100 % |
| Equestria at War | 98.6 % | 99.9 % |
| Lord of the Rings | 98.6 % | 99.9 % |
| Novum Vexillum | 99.5 % | 99.9 % |

- The share is of different focuses with no line marked unsure. Millennium Dawn
  works many amounts out while a game runs, so nobody can know them beforehand.
- Checked: which tree 99 of 101 nations get, and the factions, against a real
  Road to 56 save from the first day; places and hidden branches against a
  separate recalculation; 166 focuses by hand against their scripts.
- The wording was compared with the game's own tooltips in step 2.
- Trees are an add-on pack per mod in the library (vanilla 22 MB, Lord of the
  Rings 12 MB, nearly all icons). Mods added before need adding once more.
- The nation panels still use their own, older wording.
- Reading a save's factions and trees needs four more numbers in the list of
  save codes; only the copy on Niko's PC has them.

## Measured on 23 Dec 2026

Read straight from the game and mod files on Niko's PC, with the reader the
custom maps already use. Sizes are for the nations on the map only.

| Map | Different focuses | Different icons | Icons as small web pictures |
| --- | --- | --- | --- |
| Vanilla | 9,126 | 2,806 | 13 MB |
| Road to 56 + RP + TommyKay | 13,800 | 3,910 | 18 MB |
| Kaiserreich | 12,327 | 2,564 | 12 MB |
| Millennium Dawn | 23,127 | 7,220 | 34 MB |
| Novum Vexillum | 3,247 | 1,468 | 7 MB |
| Their Finest Bruh + Cope | 3,854 | 1,581 | 7 MB |
| Hearts of Oak 2 | 2,397 | 1,628 | 8 MB |
| BFFU 2 | 3,834 | 2,015 | 9 MB |
| Horstorical | 814 | 501 | 2 MB |
| The Fire Rises | not known yet | | |
| Old World Blues | 12,679 | 5,610 | 26 MB |
| Lord of the Rings | 2,814 | 1,429 | 7 MB |

- **One tree is small.** Germany in Road to 56, one of the biggest: 551
  focuses, 61 KB without the reward texts. The icons in the first view: about
  0.2 MB. All 463 of its icons: about 2 MB.
- **The layout can be rebuilt.** Without any tuning, 97 to 99.8 % of focuses
  land on a spot of their own. The rest are mostly branches that swap places.
- **Rewards.** The game ships its sentences ("Gain Base Stability: …"), and
  mods add their own. Understanding about 150 kinds of reward would describe
  94 to 98 % of the focuses in the seven stacks counted in full. That is a
  count of kinds, not yet a check of the wording.
- **The Fire Rises** hands its trees out by script, so the simple rule finds
  only one small tree. It needs its own work.

## What it means for Render

Render never works a tree out. Everything is prepared beforehand on a PC, and
the site only hands out finished files, like the maps and flags today.

- **Processor and memory:** close to nothing. No database, no live messages.
- **Traffic is the real limit.** Render's Hobby workspace includes only 5 GB a
  month (docs/outbound-bandwidth on render.com); more is billed, about $0.15 a
  GB. Without a cache, a game of 200 players who each open three trees could
  take 0.5 to 1 GB.
- **Cloudflare takes that over.** It already keeps the maps and flags. With a
  one-year cache and Smart Tiered Cache (free), Render sends each file about
  once, not once per player. Expected: well under 1 GB a month.
- Cloudflare keeps pictures by itself, but not JSON: the trees need the same
  kind of rule the maps have.

## How it works

1. **On the PC:** the reader makes one small file per tree and one picture per
   icon, named after its content. Maps that share an icon share the file, and a
   changed one gets a new name, so a cached copy is never out of date.
2. **On the site:** nothing loads until someone presses the button. Then one
   tree, and icons only as they come into view.
3. **Which tree:** the game's own rule (highest score for that nation), plus
   trees handed out in the nation's history.
4. **Branches** hidden at the start (other routes, missing DLC) are hidden here.

## The window

- HOI4's name plates, icons, lines, dashed lines for "one of these", and the red
  sign between focuses that rule each other out.
- Drag, wheel or pinch to zoom, search, filters (political, industry, …), Esc to
  close. Full screen on a phone.
- Hover or tap: name, description, days, what it needs, what it rules out, and
  what it does, in the game's colors. National spirits show their modifiers.
- A reward we can't put into words says so. It is never guessed or left out.

## Build order

| Step | What | Done when |
| --- | --- | --- |
| **1. Reader** | Trees, positions, texts, rewards, for Road to 56 | A list of focuses matches the game's own tooltips, checked against screenshots |
| **2. Window** | Button and window on the live map, Road to 56 only | It looks right on PC and phone, and Render's traffic is measured in a real game |
| **Sections** | The army, economy, politics … of every tree, and its political paths | The mod's own buttons agree, and the majors are checked by hand |
| **Compare paths** | Two paths side by side: everything each one gives, how long it takes, what can go wrong | The sums match the game for paths added up by hand |
| **3. Other built-in maps** | All fourteen, built on 25 Dec 2026 | Each passes the same checks |
| **4. Custom maps** | Trees from the mod library; on a map made from a save, finished focuses are marked | A host's map has trees without extra work |

Trees are a separate add-on per mod in the library (built with step 1). Maps
already saved keep working without one.

## Limits

- It shows the tree as it is at the start (or in the save). Changes made by
  events during a game aren't followed.
- The texts are English.
- When a mod updates, its trees are made again, like its map.
