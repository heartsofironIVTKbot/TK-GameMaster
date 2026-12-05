# House of Secrets

*Built 2026-12-05.* A mode for Casino games. Each player's **nation, focus
path and achievement** stay sealed until the host starts the game, so nobody
knows what they'll play, the player included. Ideology, build and doctrines
are rolled and shown as usual: everyone has the same four ideologies, the same
five build reels and the same doctrines, so they give nothing away.

## Niko's decisions (2026-12-05)

- **Sealed on the server.** The browser never receives the real nation, path
  or achievement before the start, so they can't be read from the page.
- **Who can peek:** the game's host, its co-hosts and Host Management, through
  **View receipt** on the map. Players can't.
- **Ideology is a free roll of the four.** The hidden path is one of the
  nation's paths with that ideology. A nation with no such path gets a
  generic one.
- **Pools:** the player picks majors, minors or all, as their roles allow.
  "All" is minors-only today, so everyone in a pool rolls the same way.
  Bicycles and Camelry are left out of the build reels in sealed games,
  because only some nations have them.

## What players see

1. **Setting up (host).** In the game setup's Casino section, switch on
   **House of Secrets**. It needs the nation room, so switching it on turns
   the nation room on too, and turning the nation room off turns it off. The
   nation, path and achievement rooms say "no re-rolls": a blind re-roll
   wouldn't mean anything.
2. **The Vault.** Instead of the Nation Wheel, the player sees face-down
   dossiers and presses **Draw my Dossier**. The server has already drawn and
   reserved their nation; the page only learns "a major" or "a minor".
3. **The rooms.** The Poker Lounge shows a real ideology card and a **sealed
   path card**. Doctrines and build are normal. The achievement roulette
   lands on a **sealed achievement**.
4. **The receipt** says the nation, path and achievement are sealed and open
   when the host starts the game. The page checks every 8 seconds.
5. **The reveal.** When the host presses start, the seal breaks on screen and
   the nation appears, then the receipt fills in. The receipt DM, which waits
   until the start in sealed games, arrives with the title
   "🗝️ House of Secrets — Your Nation Is Revealed".

## What stays hidden, and where

| Place | Before the start |
| --- | --- |
| Casino spin, access and session replies | The nation is the placeholder `Sealed Nation`; the path and achievement are `Sealed Path` / `Sealed Achievement`. |
| Discord audit embeds from the Casino | Nation masked. |
| Website audit log (`/audit` and its export) | The rows keep the real nation (the log is append-only), but while the game is sealed every nation name in its entries reads "a sealed nation" and their details are hidden, for everyone, Host Management included (`lib/auditSealing.ts`, Niko 2026-12-05). A text search skips sealed games' entries. Everything reads in full once the game starts. |
| Games page (roster and message recipients) | "Sealed nation" for every host but the game's host, its co-hosts and Host Management. Fillers show as usual. |
| Live reservation broadcast (Casino → webhook) | Not sent for sealed nations. |
| GameMaster map (GET `/api/reserve`, the live feed, `/api/games`) | **Closed** to everyone but the host, co-hosts and Host Management (`lib/sealedMap.ts`, Niko 2026-12-05): no reservations, no live feed (so no viewer count), and a "House of Secrets" screen with a link to the game's Casino page. |
| `/casino/<game>` page | "Your nation: 🔒 Sealed until the host starts the game". |
| Player profile history (Recent games too) | "Sealed nation" for that game. |
| Co-op | Closed: asking for a co-op, or accepting one, would say who holds which nation (website and bot both refuse). |
| Emergency Unreserve | Still works ("You lose your sealed nation"). The host's DM names the nation; the player's reply and the audit log don't. |
| Bot reminder and removal DMs | Say "your sealed nation". |
| Receipt DMs | Held in the queue until the start, then sent with the real values. |

The **reveal** happens when `games.game_started` is set, or the game ends or
is cancelled. If anything goes wrong reading that, everything stays sealed.

## How it works (technical)

**Settings.** `secrets: true` in the game's Casino settings
(`casino_settings` from the setup, synced as `host_settings`). It only
counts when the nation room is on. The GameMaster setup
(`web/src/lib/casinoSettings.ts`), the bot (`_sanitize_casino_settings`,
`_casino_secret`) and the Casino (`lib/gate.ts` → `SessionConfig.secrets`)
all apply the same rule.

**Where the real values live.** The nation is the player's
`game_reservations` row, as in every Casino game. The sealed path and
achievement are drawn once, when the run reaches the receipt, and kept in
`web_sessions.sealed` (a JSON column the Casino adds on first use). They never
go into `progress`, which the browser saves and reads back. The draw uses
`UPDATE … WHERE sealed IS NULL`, so two tabs can't draw twice.

**Casino files** (`hoi4-casino`):
- `lib/secrets.ts`: secret state, sealing and revealing a saved run, drawing
  the sealed path and achievement.
- `lib/casino.ts`: the placeholders, sealed stage-1 cards, neutral build
  reels for a sealed nation (`isMajorRun` follows the pool's tier).
- `app/api/spin/nation`, `app/api/access`, `app/api/session`: mask and draw.
- `app/api/secrets/reveal`: what the receipt polls (session cookie only).
- `components/casino/stage-sealed-draw.tsx` (the Vault) and
  `secret-reveal.tsx` (sealed pills, the notice, the reveal).

**Host peek.** View receipt on a sealed game mints a receipt token with
`web_access_tokens.host_view = 1` (`web/src/lib/casinoEntry.ts`, column added
on first use). The Casino shows that token the real values, marked "Host
view". Don't send that link to the player. An unfinished run's static receipt
link is host-only already.

**Map.** `web/src/lib/sealedMap.ts` decides who may open a sealed game's map.
GET `/api/reserve` and `/api/live` refuse everyone else, and `/api/games`
marks the game `sealed_map` so the map page shows the closed screen instead
of loading it. Co-host ids are read as text (`coHostsOf`): the bot stores
them as numbers too long for JSON.parse.

**Emergency Unreserve** for sealed players is on GameMaster's
`/casino/<game>` page (their announcement link); the sealed receipt links
there.

## Limits

- No co-op in sealed games before the start.
- No re-rolls of the nation, path or achievement (they're blind).
- A player who hasn't finished rolling is sent back into the Casino by
  `/casino/<game>`, so they see Emergency Unreserve once they've finished.
- The Casino's old `/host` page isn't used any more. Saving settings there
  would drop `secrets`.
