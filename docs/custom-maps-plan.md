# Custom maps: hosts make their own live map

*Plan, 23 Dec 2026. Stage 1 (the reader) is built and tried out by Niko. Stage 2
(the mod library, saved maps, games on them) is live since 23 Dec.
Games can use custom maps on TommyKay's server (since 26 Dec) and the test server.*

**Goal:** a host gives GameMaster their mod, checks a preview, and gets a live
map with the right owners, colors, leaders, factories and flags. Nobody has to
ask Niko or write code.

**Rule (Niko, 23 Dec):** no new server costs.

## Stage 1 results (23 Dec 2026)

The reader is in `web/src/lib/mapReader/`. To try it: `localhost:3000/custom-maps`
(only exists on Niko's PC, not on the live site).

| Check | Result |
| --- | --- |
| All 38 saves on Niko's PC, versions 1.18.2 to 1.20.2 | All become finished maps. State owners, factories, leaders, divisions, ships and planes agree with a second, separate reader on the 34 it could be compared on |
| Outlines of those 38 maps (2,685 nations) | All clean, none tangled |
| Drawing against the mod's own map picture, 15 mod stacks | 0.15-0.20% of pixels differ, from smoothing |
| **Files only, no save:** Road to 56 + RP + TK against a day-one save, 101 nations | State owners 1,144 of 1,144. Names, leaders, flags, ideology, party support, overlords 100%. Portraits, factories, war support 99%. **Stability and spirits 85%, resources 63%** |
| Runs in a browser | Yes: about 3 seconds to read the mods, 1 second to build. Compared with the PC version on 5 maps, Millennium Dawn included: identical |
| Pictures | 2,376 game pictures from 7 mod stacks decoded, all matching a standard image library. A map's pictures come to 1-2 MB |
| Automated tests | 19 on a made-up mini game, 5 on the real game and saves. 12 faults put in on purpose were all caught |

With a save, those values are read straight from it. Stability and war support are
still worked out from it, so they need the check against the game's screens below.

**Not proven yet, needs Niko:**

1. Stability, war support and resources against the game's own screens, for 5 nations.
2. A "Germany won WWII" save with a note of what was changed.

Picking folders inside Program Files works (Niko, 23 Dec). Dropping them on the
page is better: the browser's own folder window freezes the page for seconds on
61,000 files, dropping never does.

**Known gaps**

- Without a save, resources and stability are close estimates, and the page says so.
- During wars, losses and bombing move stability a little; those nations are flagged.
- Saves made on an older mod version read fine, but new states show as empty land.
  The page says how many.
- Their Finest Cope lists 42 provinces in two states, so 3 states can't be drawn.
  That is the mod's own mistake, and it's flagged.

**Found on the way:** the live Millennium Dawn map shows most nations about 15
points too little stability (the mod starts at 65%, the old script assumed 50%)
and lists laws as spirits. Rebuilding it with the new reader fixes both.

## Stage 2 so far (23 Dec 2026)

Code: `web/src/lib/modLibrary/`, `/api/mod-library`. The live site
uses the Backblaze bucket. On Niko's PC the library is the folder
`web/.mod-library` (never committed), or the Backblaze bucket when its settings
are in `web/.env.local`. Same test page: `localhost:3000/custom-maps`.

**How it works:** drop the game and each mod once. After that a save is enough:
the page ticks the mods it was played with and names the ones that are missing.

| Check | Result |
| --- | --- |
| Map from the library's copy against the mod's real folder: all 38 saves plus 16 mod starts | All 54 identical |
| Map in the browser against the PC version, 3 Road to 56 saves | Identical |
| Size per version | Game 77 MB, Millennium Dawn 119, Road to 56 56, RP 4, TK 2 |
| Time to add, once per version | Game 40 s, Road to 56 33 s, Millennium Dawn 76 s, sub-mods 2 s. The page never freezes |
| Time for a map once the mods are in | 2.3 s, then 0.1 s for each further save with the same mods |
| Update of the TK sub-mod, changed by hand | Listed exactly what was different. An older copy did not replace the newer one |
| Is a host's copy up to date? | File dates against Steam's: right for all 20 mods Steam reports on |
| Automated tests | 10, including damaged, swapped and half-sent files |

**Rules it follows**

- A stored version never changes. An update is a new version, so a scheduled
  game can keep the map it has.
- Adding a version the library already has sends nothing.
- The newest copy that everyone may use counts, by Steam's own date. See "When a
  mod updates".

**Who may use it:** hosts, and members with a server's Developer role (Server
setup → Tickets). Every mod and map notes who added it, and the audit log too.
The pages are `/custom-maps` and `/mods`. How they look: `docs/branding.md`.

**Daily Steam check:** the bot compares the library with Steam once a day and
tells Host Management which mods have a newer version, once per update. Only in
the Staff notices channel of TommyKay's server (`MOD_NEWS_GUILD_ID`), since 27 Dec.

### Games on a custom map

1. **Nations** and **Finish** on the page: who is playable, who is a major, what
   a nation is called, and the map's name. Suggested: everyone playable, the usual seven majors, and the strongest
   others in place of those that fell.
2. **Schedule:** pick it under Map in the game setup. The nations, majors and
   locks follow the map. A preset still brings its rules, mods and access.
3. Reserving, co-op, hot join, the Host Tool and voice channels use the map's nations.

- A game keeps the map and its own copy of the nation list from the day it is
  scheduled: a saved map's files never change. Removing a map only takes it off
  the list; its files stay 60 days for the games that have it.
- **Change it** on a saved map opens it again with everything as it was: names,
  colours, the water and who can be played. It needs neither the mods nor the
  save. Saving makes a copy that takes the older one's place, or stands next to
  it when someone else saved that one. A copy has its own drawing and nations
  (about 0.3 MB) and shows the pictures and focus trees of the first map
  (`partsOf`), whose files stay for as long as a copy is there.
- Names that could be mistaken for each other get their tag: "China (CHI)". A
  host can give any nation another name. It is refused while it could be mixed up
  with another nation's, because the name is the reservation (`nameProblem` in
  `nationNames.ts`; the server checks again). Focus trees and national spirits
  keep the mod's own names in their texts.
- Not possible yet on a custom map: the Casino, drafts, Wanted.
- A saved map is about 0.3 MB plus 1-4 MB of pictures and 1-18 MB of focus
  trees. Room: 6.5 GB for mods and 2.5 GB for maps, inside the free 10 GB. Reads go through a memory cache, so
  players opening a map don't use up the free daily allowance.
- Code: `web/src/lib/customMaps/`, `/api/custom-maps`; in the bot `_nation_mode`
  and `_web_parse_custom_map`. The games table itself is unchanged: the map is one
  more field in a game's data. New tables: `mod_library`, `mod_update_notices`.

| Check | Result |
| --- | --- |
| Bot answers for games without a custom map, old bot against new | 14,747 compared, all the same |
| Saved and read back on real saves and mods | Same map. At most 2 nations renamed |
| In a browser: save, schedule, edit, open the live map, remove | Works. A map loads in 0.02 s once in memory |

**First live test (23 Dec, test server, real bot and database):** saved a map of
Road to 56 + RP + TK (100 of 101 nations playable, Argentina an extra major),
scheduled a Roleplay game on it, and the bot announced it in 19 s. Reserving,
refusing locked and not-playable nations, moving a player with the Host Tool,
locking a nation, changing the time and cancelling all worked. Found and fixed:
the Games page called the map a "preset", Kaiserreich games on a custom map
pointed players at a faction's voice channel, and (older, every server) the
calendar's "Game controls" button opened the wrong game.

**Still to do in stage 2**

1. ~~Start a game on a custom map with someone in voice.~~ Done 23 Dec on the
   test server: voice channel under the map's own majors, Yes in the DM, Gamer
   Pass, two attendance checks, and a clean cancel. Not tried yet: ending one
   normally (rating poll, archive).
2. ~~Save a map from a real save on the live site.~~ Done 23 Dec with one of
   Niko's repainted saves (28 Mar 1941, 64 nations): it matches the game.
3. ~~The AI roleplay grading skipped nearly everyone on a custom map~~ (62 of 64
   nations on the map from step 2), because it only knew the base game's names.
   Fixed 23 Dec, for the mods' own maps too: it uses the tags of the game's map
   (`_game_nation_tags`; `MAP_NATION_TAGS` comes from
   `scripts/export_map_nations.py`). Tried live the same day on the test server:
   a whole game on the map from step 2, ended normally, with a made-up chat log.
   Found there and fixed: the roleplay page showed the standard flags.
4. ~~Open it on TommyKay's server.~~ Done 26 Dec. Other servers later: both
   `OPEN_ON` (`gameMap.ts`) and `CUSTOM_MAPS_GUILD_IDS` (bot).

**Online storage is connected (23 Dec):** a private Backblaze bucket with a key
that reaches nothing else. The five mods above are in it, every file compared
after sending.

### Mods with a world of their own (23 Dec 2026)

Old World Blues, Equestria at War and Lord of the Rings were tested from their
real folders, start to finish: added to the library, map made and saved, game
set up on it, live map opened.

| Mod | Nations | Its own regions | Its own resources | Size in the library |
| --- | --- | --- | --- | --- |
| Old World Blues | 221 | West Coast, Midwest, Land of Titans… | Water, Energy, Scrap Metal… | 50 MB |
| Equestria at War | 156 | Equus, Griffonia, Zebrica | The usual seven and Crystals | 88 MB |
| Lord of the Rings | 36 | Gondor, Rohan, Eriador… | Food, Mithril, Leather… | 21 MB |

What the reader does for them, and for every other mod:

- **The map's size** comes from the mod. A saved map carries it, so the live map
  repeats at the world's real edge, and opens on the owned land when that is
  off to one side.
- **Regions** are the mod's continents, by each nation's capital. On a custom
  map the reservation list splits the minors by them. A lock on "Minors" still
  works on the whole group.
- **Resources** are the mod's, with its own names.
- **Animated portraits** are long film strips. The first picture is kept when a
  mod is added, so a mod added before this change has to be added again.
- A nation without a leader says "Picked at random by the game". That is what
  the game does (two in Equestria at War).

Maps saved before this keep working: they fall back to the usual world, regions
and resources. The numbers can only be checked against the game with a day-one
save, and there is none for these three yet.

### Nation colours (26 Dec 2026)

The map maker's **Colour** tool paints nations with a click, in any colour from
a colour square or by its code, or back to the game's own. The nation's panel
has the same choice. If a nation ends up looking almost like its neighbour, the
host is told which one. The tool's **Water** side colours the sea, the lakes and
everything around the land. Both are saved with the map (`nations[].color` and
`water`, checked by the server), drawn into the map players get, shown on its
card, and kept by **Make it again**. The game's own name and colour are kept
next to the host's (`gameName`, `gameColor`), so both can be taken back later.

## The mod library

GameMaster keeps a trimmed copy of every mod it knows. For each one it stores:

- **The finished result:** state owners, colors, leaders, ideology, stability, war
  support, resources, factories, army, navy, air, national spirits, flags and
  portraits. This is what the live map shows. About 4-42 MB of images per mod today.
- **The small text files it came from,** so a sub-mod can be stacked on top without
  the host uploading Road to 56 again.

Music, 3D models, focus icons and the rest are never copied. Road to 56 is
1,378 MB on Steam; its images on the site are 27 MB.

It's kept in online storage (Backblaze, already used for backups), not on the
bot's own disk: the website needs it too. Today's 10 maps are 198 MB in total.
Checked 23 Dec: the first 10 GB are free, and so are downloads up to three times
what is stored, but at most 1 GB and 2,500 reads a day. After that Backblaze
refuses downloads until midnight UTC, and the page says so. All 20 mods on Niko's
PC would take 1-2 GB. The backups share this allowance.

What was downloaded stays on the site's own disk (up to 400 MB, free on Render,
emptied at every deploy), so the same mods aren't downloaded twice. Measured for
one map made and saved, on a site that was just restarted:

| Map | Before | Now | Next host, same mods |
| --- | --- | --- | --- |
| Road to 56 + RP + TommyKay's submod | 106 MB, 86 reads | 75 MB, 200 reads | nothing (before: 106 MB again) |
| Millennium Dawn, after that one | 125 MB, 97 reads | 83 MB, 258 reads | nothing |
| The plain game, after both | 66 MB, 54 reads | 14 MB, 54 reads | nothing |

Test with the copy in `web/.mod-library`, not online: this limit is shared with
the live site.

### When a mod updates

Any host can do it, on the page `/mods` or in the Mods step of Custom maps:

1. The bot asks Steam once a day what changed and posts it with an **Update
   mods** button in the Staff notices channel of TommyKay's server.
2. The host drops their whole Steam mods folder (`394360`). Only the mods that
   have an update are opened. **Check everything** opens all of them.
3. GameMaster compares the copy with the one it has and shows which nations
   changed, in five categories: nation, statistics, national ideas, focus tree,
   map. The host ticks nothing.
4. **Update** sends all texts, but only the pictures that are new. The rest is
   read from the older copies.

| Measured with Road to 56 on Niko's PC | |
| --- | --- |
| Going through the whole mods folder and comparing the one with an update | 26 s |
| What is sent | about 15 MB instead of 77 |

**What counts for everyone.** An ordinary update is live at once. GameMaster's
owner is asked first, by Discord message with Approve and Decline (also on
`/mods`), when:

- it isn't what Steam has under that number, or Steam shows no new update;
- the mod is new to GameMaster, or hidden on Steam;
- the change is big: nations disappear, many states change owner, or one of the
  strongest nations gets a new name, flag or leader;
- the server is new to GameMaster or very small.

Until then the update already works on the host's own server. Nothing is ever
overwritten: the owner can undo an update with one click, and block a person.

Every exact copy (map files plus focus trees) is an entry of its own in the
library, with its own yes and no, and undo only ever goes back to something
everyone had before. A server's own copy lasts until the next update for
everyone.

What a server sends is stored in a place of its own, which the website picks.
Other servers get those files only once the copy counts for everyone. In the
list, `fingerprint` is that place and `print` says what is in it. When two
servers send the same update, the owner gets one question. A no is for that
update, whoever sends it, until Steam has a newer one. What an existing mod goes
on top of is only changed by the owner.

**Main mods, sub-mods and add-ons.** A new mod is one of the three. A main mod
changes the whole game. A sub-mod names what it goes on top of, the plain game
included. An add-on goes with any mod, and loads after all others. GameMaster suggests it from what Steam lists
as required. Switching a sub-mod on for a map switches on what is below it.

**The game itself** is only taken from GameMaster's owner, and only with every
DLC that the copy before had.

Games and maps that exist stay as they are. A person is needed because Steam has
no free way for the bot to download a mod itself. Mods hidden on Steam can't be
watched ("Europe vs Africa" is one), so those are updated by hand.

Code: `web/src/lib/modLibrary/` (`libraryReview.ts` has the rules, `modNews.ts`
the comparison, `updateMod.ts` the steps), `web/src/components/mods/`, and
`mod_update_review_loop` in the bot. New table: `mod_update_reviews`.

### After an update: the maps

**Built-in maps.** The 14 maps come with the website, and that copy stays as the
fallback. When a mod they use is updated, the browser of the host who sent it
makes those maps again from the library (about 25 seconds each) and saves the
result like a custom map. New are leaders, parties, national spirits, numbers
and focus trees. **Borders, the nations on a map and their names never change by
themselves**: players reserve by those names and the bot has the same list. A
nation the mod no longer has keeps what it showed before.

- Only a server GameMaster knows may do it. A big change (over 10% of the
  nations missing, or over 40% with another leader) is for the owner.
- One person at a time per map. The owner can undo a map on `/mods`, and then
  only the owner can make that one again.
- Undoing a mod brings back the map that was made from its older copy.
- If the storage doesn't answer, or not soon enough, players get the map that
  came with the website.
- **Players get saved maps from `/maps/saved/<id>/…`**, never from `/api/…`:
  Cloudflare keeps what is under `/maps/`, so the server sends each file about
  once. One player opening a map asks for about 100 flags, and a focus tree for
  60 icons more. `web/next.config.ts` leads there; `shownAddress` and
  `shownPicture` in `savedMap.ts` make the addresses.

**Presets and new games** warn when a nation is playable there but not in the
game when it starts with the newest version of the mod, with a button that takes
it out or locks it.

**Custom maps** made from the start of the game remember their mods. When one is
updated, the saved map offers "Make it again": the same nations stay playable,
with the names and colours the host gave them, the host looks it over and saves, and it takes the older one's place. Nations the
update added are named, and stay not playable if the host had chosen nations
before. Games that are already scheduled keep the older one. A map made from a save needs that save
again, because GameMaster doesn't keep saves.

Code: `web/src/lib/mapEditions/`, `makeEdition.ts`, `useBuiltInMaps.ts` and
`BuiltInMaps.tsx` in `web/src/components/mods/`, `GoneNations.tsx` in
`web/src/components/schedule/`. The fixed names are in
`web/src/data/nationNames.json` (`web/scripts/build-nation-names.mjs` makes it
when a map's borders are drawn again).

## What the tests showed

The scripts that made today's 10 maps already do most of the reading. They were
run, unchanged, on mods installed on Niko's PC (output went to a temp folder).

| Test | Result |
| --- | --- |
| State owners: Road to 56 + RP + TK sub-mods, stacked, against a real 1 Jan 1936 save | **1,144 of 1,144 right** |
| Same save against today's live Road to 56 map | 1,142 right, 1 wrong (713), 1 missing (1144) |
| "1939 Europe vs. 2026 Africa", a mod the scripts had never seen | All 1,081 states drawn, 49 nations, each with a name, leader, portrait, flag and divisions. See `custom-maps-sample.png` |
| Time for one map | About 1 minute on Niko's PC |
| Upload size (text files and flags, zipped) | 3 MB and 8 MB for two sub-mods. Portraits and big mods add more |
| Memory for one map | About 1.1 GB (the website server has 512 MB) |

**Faults these first tests found** (all fixed in stage 1)

- Only one mod can be read at a time. Hosts use stacks.
- 16 of 49 colors were guesses. The wasteland, for one, has a color in its own
  country file that the script didn't use.
- The wasteland ("Neutral Zone") became a huge playable nation.

## Scenarios painted inside the game (the main use)

A host opens Road to 56 with its sub-mods, repaints the world with the host tool
("What if Germany won WWII"), saves, and drops the save on the website.

**Is a save enough? Yes, together with the mods it used.** The save says what
the world looks like now; the mods hold the shapes, texts and pictures.

| Shown on the map | Comes from |
| --- | --- |
| State owners, renamed states | Save |
| Factories and dockyards | Save |
| Ideology, party support | Save |
| Stability, war support | **Both:** base value in the save, plus bonuses from spirits and the ruling party's support (today's scripts already do this math) |
| Leader | Save (name and which portrait) |
| Army, navy, air force, manpower | Save |
| National spirits | Save says which; text, effects and icons from the mods |
| Nation name, color, flag | Save says which version (e.g. `HUN_EMPIRE`); the rest from the mods |
| Resources | **Both:** mod files, plus changes in the save |
| State shapes, portrait and flag pictures | Mods |

Checked 23 Dec on two of Niko's own saves with Road to 56 + RP + TK ("please
work", 80 nations; "Total War V6.5", 52 nations). **Every nation had an owner
list, ideology, leader, stability, war support and spirits.**
`custom-maps-from-save.png` is Total War V6.5 drawn from the save.

The RP sub-mod's host tool changes states, cores, politics, party support,
stability, war support, puppets and factions. The save stores all the parts the
map shows.

### Conditions

1. **Any normal save works.** Hosts change no settings and don't relaunch (see
   "Reading normal saves").
2. **All its mods must be in the library.** The save lists them by name. If one is
   missing, the website looks it up on Steam, links to it, and copies the address
   of its folder for the host to paste. Once it has the folder it adds the mod by
   itself. It can't search the PC unasked: browsers keep websites out of
   `Program Files`, where Steam puts mods.
3. **Same mod version.** "Total War V6.5" was made before Road to 56 added states;
   17 of today's states aren't in it. The library keeps old versions once it has
   them; otherwise the host re-saves on the current version.

### Still to prove

See "Stage 1 results": the numbers against the game's own screens.

### Reading normal saves

HOI4 saves in a binary format: names and values are readable, but field names are
number codes. The reader uses a list of the codes it needs. That list is not in
the project, because it isn't ours to publish and the repository is public: it
is in the private Backblaze bucket (`save-codes.json`).

Tested 23 Dec on Niko's own saves:

- **All 34 binary saves on Niko's PC opened**: game versions 1.18.2 to 1.20.2,
  with Road to 56, Kaiserreich, Great War Redux and Europe vs Africa. The codes
  were the same in every version.
- Every nation had its ideology, leader, stability, war support and spirits.

If a game update ever changes the codes, the website says so instead of showing
wrong data, and the list has to be updated. Until then hosts can use a readable
save.

### Choosing the mods

1. The host drops in the save. The website reads its mod list and ticks the ones
   already in the library.
2. Missing mods get an **Add from my PC** button. Steam names mod folders with
   numbers, so the page says exactly which one to pick when it knows
   ("open folder 820260968"), or takes a zip or a local mod folder.
3. The host can untick, add or reorder mods. The save's list looks alphabetical,
   not in load order, so the order comes from what each mod says it depends on,
   and the host can correct it.
4. Mods that don't affect the map (FPS Map, Modifier Icons) can be skipped.
5. A mod added once stays in the library for everyone on the server.

### What a save can't tell us

Anything the host plans but didn't do in the game, such as which nations are
playable, or a description. Those are set on the website.

## How a host uses it

A new **Maps** page, with a **Make a map** button. There are three ways to start:

1. **From a save.** The main way: for scenarios painted in game, and rehosts.
2. **From a mod.** Drop in the mod folder or a zip, and pick what it runs on
   (Vanilla, Road to 56, Kaiserreich...). Sub-mods can be stacked and reordered.
3. **From an existing map.** No mod needed: paint states, rename nations, pick
   colors and flags. This is how "Roman Empire vs Napoleonic France" gets made
   when no mod exists.

Then:

4. **Wait** with the page open, with real progress.
5. **Check.** The map opens with a short list of only the things GameMaster is
   unsure about: "Neutral Zone owns 400 states and has no factories. Playable?"
6. **Fix** anything by clicking it (same tools as option 3).
7. **Publish.** The map appears when scheduling a game, next to the built-in ones.

## How it stays accurate

HOI4 mods are code, so no reader can promise 100% on every mod. Three layers:

1. **Read the files as the game does:** load order, replaced folders, start
   date, start-of-game effects.
2. **Say what's uncertain.** Guessed colors, missing leaders, nations with no
   factories and day-one events that move land are flagged, never hidden.
3. **Exact check (optional).** The host starts the game once, saves on day one
   and drops the save in. GameMaster compares every state and shows, for example,
   "1,144 of 1,144 match", or fixes the ones that don't. The browser reads the
   save, so only state owners are sent, not the save or its player names.

**Target:** 95% or more of states right from files alone, on every test mod;
100% with a day-one save.

## How it works inside

```
Host's browser                    File storage             Live map and bot
reads the mod folder,       -->   mod library,       -->   show it
makes the map, sends result       flags, portraits
        |                                                       |
        +------------- database: map list, versions, nations ---+
```

- **Host's browser does the work.** It reads the folder, keeps what's needed and
  makes the map on the host's own computer. The website only receives the result,
  so there's no server to pay for and live games aren't slowed down.
- **State shapes are reused.** Drawing is the heavy step (about 1.1 GB of memory).
  A sub-mod that keeps its base mod's map can reuse the stored shapes.
- **Proven in stage 1:** this runs well in a browser.
- **File storage:** Backblaze, in a separate bucket from the backups.
- **Database:** only the list of maps, their versions and their nations.

### Changes to what exists

- The site and the bot both have the 10 maps written into their code. Both must
  also accept a map from the database. **This is the riskiest part**, because
  reservations, locks, presets, Wanted, the archive and the Casino all use it.
- A custom map game is still **Roleplay** or **Historical** underneath, so
  commends, warnings, access rules and Discord channels work as they do now.
- The bot uses nation *names*, so two nations can't share one. The builder makes
  names unique.
- **A game keeps the map version it was scheduled with.** Editing a map never
  moves players in a live game.

### Safety

- Mods are only read, never run. The website checks everything the browser sends:
  file types, sizes, counts and values.
- Names and images are public to players, so every map shows who made it, and
  Host Management can hide one at once.

## Build order

Each stage is useful alone and is approved separately.

| Stage | What | Done when |
| --- | --- | --- |
| **1. Reader** | Saves, mod stacks, start dates, real colors, empty zones, uncertainty list, save check, and proof that it runs in a browser. No live changes. | A "Germany won WWII" save matches the game screen by screen, and the test mods reach the target against day-one saves |
| **2. Mod library** | Storage, daily Steam check, "what changed" screen; site and bot read maps from the library. | Road to 56 is updated from its folder without code, and a game on the Europe vs Africa map runs start to finish on a test server |
| **3. Make a map** | Maps page, save, folder or zip, progress, preview, publish. | A host makes a map without help |
| **4. Fixing tools** | Paint states, rename, colors, flags, leaders; start from an existing map. | "Roman Empire vs Napoleonic France" can be made with no mod |
| **5. Extras** | Share maps between servers, optional auto-update helper on Niko's PC. | |

Stage 1 comes first because everything depends on its accuracy, and it can't
break anything live.

## Test mods

Already installed: Road to 56 with both sub-mods, Kaiserreich, Millennium Dawn,
Novum Vexillum, The Fire Rises, Their Finest Bruh + Cope, Hearts of Oak 2,
Horstorical, BFFU 2, Great War, Great War Redux, The Great Curfuffle, Europe vs
Africa. Each needs one day-one save for an exact score. Only Road to 56 has one.

## Risks

| Risk | Answer |
| --- | --- |
| Events move land on day one | Flag it and ask for a day-one save |
| A HOI4 update changes the save codes | They held from 1.18.2 to 1.20.2. Detected, never guessed |
| Big mods (Millennium Dawn class) are slow or large | Built-in bases are already stored, so hosts add only their sub-mod |
| Someone uploads offensive names or images | Maker shown, Host Management can hide it, audit log |

## Choices, with the suggested answer

| Question | Suggestion |
| --- | --- |
| Who can add mods to the library? | **Decided 23 Dec: any host** |
| Who can make maps? | Any host makes drafts; Host Management approves the first publish |
| Who sees a map? | Only its own server, until sharing arrives in stage 5 |
| Monthly cost | Nothing new: fits Backblaze's free 10 GB. Old versions no game uses are deleted before that fills up |
| Old maps | Archive after 6 months unused, never while a game uses them |
