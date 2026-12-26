# Game modes from mods

Every **main mod** GameMaster's owner approved on the Mods page is a game mode by itself.
Hosts find it when they schedule a game and in presets, next to the ten modes GameMaster
came with. Sub-mods and add-ons don't become modes, and neither do the mods of the ten
(`MODS_WITH_MODE` in `web/src/lib/mapVersions.ts`).

## For people

- **It appears by itself**: a new main mod is approved, someone's browser makes its map (right
  after the upload, or with the button "Make … maps" in the card "Game modes from mods" on
  `/mods`), and the mode can be picked. Without a map it can't.
- **What it comes with**: the mod's opening-day map, its nations, focus trees and Steam link.
  GameMaster suggests the majors. The owner changes majors, names and colours on the Custom
  maps page, and they stay when the mod gets an update.
- **Who hosts it**: new ones are Roleplay (RP host rank). The owner moves one to Historical
  (HIST rank) or takes it off in the same card. Presets move along; games already scheduled
  stay as they are.
- **Servers**: on everywhere, unless the server turns it off (server settings, Game modes). It
  announces in the channel of the branch's first mode that is on, with its ping role and rules.
  A branch without such a channel doesn't offer it.
- **Not yet**: the Casino, drafts and Wanted games, as on hosts' own maps.

## How it is built

| What | Where |
| --- | --- |
| Name ↔ label and branch: `Roleplay (Old World Blues)` | `web/src/lib/modModes/modMode.ts` |
| Which mods are one, and accepting a map | `web/src/lib/modModes/modeMaps.ts` |
| How the list follows the library | `web/src/lib/modModes/modeRows.ts` |
| The table `mod_modes`, and reading it for pages | `web/src/lib/modModes/modModes.ts` |
| The owner's yes or no in Discord | `web/src/lib/modLibrary/decisions.ts` |
| Making the map in the browser | `web/src/components/mods/makeEdition.ts` |
| The card on `/mods` | `web/src/components/mods/GameModes.tsx` |
| The bot: `_MOD_MODES`, `_apply_mod_modes`, `_load_mod_modes` | `GameMaster Bot/bot.py.py` |

- `mod_modes` has the same definition on both sides (`tests/mod_modes.py` compares them). Rows
  are never deleted, because games were played on them: `listed = 0` takes a mode off.
- A mode's map is a saved map like a host's own, marked with `edition.map = "mod-<Steam id>"`.
  It belongs to nobody, so hosts don't see it on their shelf and can't remove it.
- A game on a mode carries that map in `custom_map`, with `mode` set to the mode's name. That
  is how the bot tells it from a host's own map: it is allowed on every server, and a preset's
  nation groups count on it. A scheduled game keeps its map when the mod is updated later.
- The bot never reads a mode's branch or world from words in the mod's name: ask `_mod_mode(mode)`
  first, before looking for "Kaiserreich" or "Oak" in it.
- Presets store nations by name. A mode's map remembers what its nations were called before
  (`former`), so presets follow a new name (`newNames.ts`).
- A server's switches are the list `mod_modes_off` (labels) in its settings, so a mode keeps its
  switch when the owner moves it to the other branch.

Tests: `web/tests/modModes.test.mjs`, `GameMaster Bot/tests/mod_modes.py`.
