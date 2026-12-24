# Focus trees on the live map (plan)

A **Focus tree** button in a nation's panel opens a window that looks like
HOI4's own: the nation's real tree, to drag and zoom, with a description box
for every focus. Steps 1 (the reader) and 2 (the window, Road to 56 only) are
live since 24 Dec 2026.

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
  one small picture per icon into `web/public/maps/focus/` (41 MB in all), and
  the list of them into `web/src/data/focusTrees/`. Run it again, from `web`,
  when a mod updates: `node scripts/build-focus-trees.mjs road_to_56`.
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
- Saved custom maps don't keep their trees yet, and The Fire Rises only has
  trees with a save. The nation panels still use their own, older wording.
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
| **Compare paths** | Two paths side by side: everything each one gives | The sums match the game for paths added up by hand |
| **3. Other built-in maps** | One at a time, The Fire Rises last | Each passes the same checks |
| **4. Custom maps** | Trees from the mod library; on a map made from a save, finished focuses are marked | A host's map has trees without extra work |

Trees are a separate add-on per mod in the library (built with step 1). Maps
already saved keep working without one.

## Limits

- It shows the tree as it is at the start (or in the save). Changes made by
  events during a game aren't followed.
- The texts are English.
- When a mod updates, its trees are made again, like its map.
