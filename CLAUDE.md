# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A personal repo of browser versions of board games, so the owner and a friend can play on their phones while traveling. Each game has its own folder of static files served by GitHub Pages. There is no build step, framework or backend.

- **Live site:** https://jamesbaez.github.io/games/ (the index page links each game)
- **Repo:** https://github.com/jamesbaez/games. Every push to `main` redeploys the site in about a minute.

| Game | Folder | Status |
|---|---|---|
| Drillers (Czech Games Edition, 2026) | `drillers/` | Playable. Unofficial fan implementation. Online 2-player via game code (live or slow, moves saved in Firebase, with chat), plus pass & play. The engine supports 1–4 players; there is no solo bot. |
| Starship Captains (Czech Games Edition, 2022) | `starship-captains/` | Playable, not yet played on real phones. Unofficial fan implementation, same architecture as Drillers. Online via game code plus pass & play, with chat and undo. The engine supports 1–4 players; only the 1–3 player board side is transcribed, and there is no solo mode. |

"It doesn't have to be pretty." The UI is deliberately utilitarian and phone-first.

## Layout

```
index.html              list of games (link each new game here)
README.md
firebase.rules.json     Realtime Database rules for BOTH games (paste into the Firebase
                        console when they change). Drillers is at the root; Starship
                        Captains lives under captains/ so room codes can never collide.
relay/
  worker.mjs            Cloudflare Worker that sends alerts as Web Push notifications (deployed by hand, see README.md)
  worker.test.mjs       node --test relay/
drillers/
  index.html            loads js/ui.js
  css/style.css
  js/data.js            ALL game content: cards, tiles, floor cards, board numbers
  js/engine.js          pure rules engine (no DOM)
  js/net.js             online games: Firebase REST API, sending alerts, move-link packing
  js/push.js            turning turn alerts on and off for this device (Web Push subscription)
  sw.js                 service worker: shows notifications, caches nothing
  js/ui.js              rendering + input
  test/engine.test.js   node:test unit tests + full-game bot simulation
  test/ui-fuzz.mjs      random-click smoke test of the real UI (no browser needed)
  test/online-fuzz.mjs  three UI copies play one online game through test/fake-firebase.mjs
  RULES.md              rules summary + every interpretation the engine makes
  ref/                  GITIGNORED local reference material (see below)
starship-captains/      same layout; img/ holds the per-card crops the 🖼 buttons load
```

## Commands

```bash
cd drillers
npm test                 # engine unit tests + bot games (Node 18+, no deps to install)
npm run fuzz             # ui-fuzz, then online-fuzz
                         # ui-fuzz: clicks random buttons in ui.js through 4 local games (abandons any past 2500 turns)
                         #   args: node test/ui-fuzz.mjs <games> <seed> <maxTurns>; the same seed replays the same run
                         #   fails on runtime errors, a screen with no enabled buttons, or no game reaching game over
                         # online-fuzz: 3 devices (2 of them the same player) click and chat for 8 s against a fake database
                         #   that fails writes and drops connections; fails if devices end up disagreeing
                         #   args: node test/online-fuzz.mjs <seconds> <dbUrl>; a real dbUrl also checks its rules

cd starship-captains
npm test                 # engine unit tests + bot games
npm run fuzz             # ui-fuzz then online-fuzz, as above but for this game
                         # every ui-fuzz game must FINISH: a game is exactly 4 rounds,
                         # so unlike Drillers there is nothing to abandon

# run locally (from the repo root)
python3 -m http.server 8000   # then open http://localhost:8000/drillers/
                              # add ?db=<database url> to point online play at another database
```

Run both `npm test` and `npm run fuzz` after changing engine, data or UI code.

## Drillers architecture

**Engine (`js/engine.js`)**
- `setup({ names, seed })` returns a state. `apply(state, action)` returns a new state (it uses `structuredClone`) or throws `GameError` with a player-facing message for illegal moves.
- Deterministic: the RNG state lives in `state.rng`. The state is plain JSON.
- Actions are `{ p, type, ...params }`, where `p` is the acting seat. Phases run `ops` → `surface` (only if the mech ends on floor 0) → `upkeep` → next player.
- Card instances map `state.cards[iid] = defId`; look them up with `cardDef(state, iid)`.
- Card behaviour is data-driven through the `fx`, `choose`, `ability`, `passive`, `marketToOverflow` and `teleport` fields documented above `CARDS` in `data.js`. A new kind of effect needs a key in `applyFx` or a `special` in the `ability` case.
- Floor cards are hard-coded by id in `floorEffect` (reveal/corridor/collect) and `endOpsFloor` (end of Operations, with choices passed in `action.opt`).
- **Undo:** the state keeps the current turn's history, `state.history = { start, moves: [{ action, revealed }] }` (null before the turn's first move; `apply` maintains it). The action `{ type: 'undo', move: i }` replays the turn from `start` without move i. It is refused if move i revealed hidden information (`revealsInfo`), if a later move fails without it, or if a later move that revealed something would reveal anything different (`exposed` compares the hidden zones each such move touched). `undoable(state)` gives the reason for each move, or null if the history doesn't replay to the state (e.g. a hand edit).
- The state carries a version, `state.v` (currently 3). **When the state shape changes, bump it and `SAVE_VERSION` in `ui.js` together**, and add a step to `upgrade` in `engine.js` if older saves can be converted (v2 saves load with an empty history); otherwise stale saved games are ignored rather than crashing. A device still running older code refuses newer saves until reloaded.

**Online play (`js/net.js`)**
- Games live in a Firebase Realtime Database (free Spark plan, owner's Google account), set by `DB_URL` in `net.js`. It's used through the REST API only: no SDK, no auth.
- `rooms/<CODE>` (8 letters) = `{ seq, host, state }`. `state` is the engine state as a JSON string (the database drops empty arrays and nulls), missing until the second player joins.
- There is no host: every device applies actions with the engine and writes the whole room. `firebase.rules.json` only accepts `seq + 1`, so a device that missed a move gets its write refused (401), drops its queued writes, and reloads. **When the rules change, the owner must paste them into the Firebase console.**
- Writes are POSTs with `?x-http-method-override=PUT` so browsers skip the CORS preflight. Reads stream through `EventSource`, reopened on `visibilitychange`.
- **Chat:** `chat/<CODE>/<id>` = `{ seat, text }`. Messages are added with a plain POST (the REST API's push, so the database picks ids that sort by time) and never touch `rooms/`, so they can't clash with moves. `watchRoom` streams the chat alongside the room. Sending a message alerts the other seats, with the same presence check as turn alerts.
- A seat isn't tied to a device: any device with the code can pick a player. The full state goes to every device (trusted friends); the UI shows only your own hand and top card.
- **Turn alerts:** after a save that passes the turn, the device posts the message to our Cloudflare Worker (`RELAY_URL` in both `net.js` files, code in `relay/worker.mjs`), which sends a Web Push notification to every device registered under `push/<CODE>/<seat>/<device>` (Starship Captains: `captains/push/`), unless that seat is present: `seen/<CODE>/<seat>` is under 45 s old. A device writes it every 30 s while the page is visible and focused, and deletes it (a `keepalive` write) on `visibilitychange`, `blur` or leaving the game. With one seat open on two devices, hiding either one counts as away. A device keeps alerts on for every game it opens later (`refreshAlerts`). iPhones only allow this from a Home Screen icon, hence `manifest.webmanifest` and `icon.png`. This replaced ntfy.sh on 2026-12-26: it has refused messages from web pages since 2026-12-16, and rate-limits Cloudflare's shared addresses. The Worker must have no named exports, or Cloudflare rejects it.
- localStorage: `drillers.online` (`{code, seat}` of the last online game), `drillers.local` (pass & play), `drillers.name`, `drillers.push` (`{id, code, seat}`, set while alerts are on), `drillers.chatRead` (`{code, id}` of the newest chat message read on this device).

**UI (`js/ui.js`)**
- Every change re-renders `#app` via `innerHTML`, except that the game screen is a frame built once: its parts (`#g-top`, `#g-mine`, `#g-chat`, `#g-side`) are re-rendered, but the chat box between them isn't, so a move arriving mid-message doesn't wipe the text or close the phone keyboard. `#g-top` is `display: contents` so the sticky HUD still sticks for the whole page. The fuzz tests' fake `#app` stitches the parts back into one string.
- Unread chat messages from other seats show as a 💬 notice in the HUD. They count as read when you tap the notice or the chat box, or send a message.
- Buttons carry `data-act` JSON actions, handled by one delegated click listener. Lobby and navigation buttons use `data-lobby`.
- Pass & play shows a "pass the phone" curtain between turns.
- **Undo:** under the action buttons, a "This turn" list shows the current player's moves, newest first, each with an ↶ Undo button or the reason it can't be undone (`undoable`, cached per state). The history lives in the game state, so undo survives reloads and device switches, and online an undo is just another save.
- **Online saves** show immediately and queue in `session.saving`. `session.seq` is -1 while loading or reloading, and actions are refused until the room arrives.
- **Links:** `#room=<CODE>` (invite links and notification taps) opens that game. `#move=` (pass & play only, the Menu bar's "Move device") packs `{mode:'local', state}` with `packSave` (gzip + base64url, about 3 KB).
- **Component images:** `pic(path)` renders a 🖼 button with `data-img="img/<path>.webp"`, which opens a full-screen viewer attached to `document.body`, so re-renders don't close it. Crops live in `drillers/img/{cards,floors,tiles}/` plus `board`, `dashboard` and `milestones`, named by the ids in `data.js`.

## Starship Captains architecture

Same shape as Drillers (`data.js` / `engine.js` / `net.js` / `ui.js`, no build step), with
three deliberate differences, all forced by this game:

- **No card-instance layer.** Every tech, omega, mission and event card is unique, so decks
  are arrays of def ids. Drillers needs `s.cards[iid] = defId` only because its starting
  cards repeat.
- **`fx` is an ordered array, not an object.** The rulebook resolves effects left to right
  and the order is load-bearing.
- **`state.pending` is a stack of plain-JSON frames**, run by `pump(s)`, which stops at the
  first question that needs input; `ask(s)` exposes it to the UI. Drillers' "one action =
  one committed step" breaks here because mission resolution nests (lines × effects × a
  commander's second task) and faction advancement recurses. The frames **must stay JSON**:
  undo replays a turn and compares states with `JSON.stringify`.

Everything else ports over: the engine is pure and deterministic with the RNG in the state,
`net.js` is the same Firebase-over-REST transport under `captains/` paths, and `ui.js` keeps
the `#g-*` frame so a move arriving mid-message can't wipe the chat box.

**The board is a list, not a map** — a 14-planet graph is unreadable at phone width. Routes
from your current planet come first with their colour dots, then the rest sorted by distance.

**Transcription is the risk, not the code.** A re-verification pass against the photos found
errors on **20 of 50 mission cards** (wrong points, wrong faction tracks, missing lines) and
on a third of the techs. Two test assertions caught most of it and are worth keeping sharp:
every `fx` keyword in `data.js` must be one the engine implements, and every planet must have
exactly one red, one green and one yellow route. **If you transcribe a card, verify it against
a close crop, not the wide table photo.** `ref/cards.html` is a local click-through of all 50
mission crops, handy for asking the owner a question about a specific card.

`RULES.md` records every interpretation the engine makes. Read it before changing rules code.

## Conventions

- Vanilla ES modules only: no bundler, no npm dependencies, no external scripts. The only outside services are Firebase (online games) and our Cloudflare Worker (turn alerts), both over plain `fetch`/`EventSource`.
- Game content belongs in `data.js`, not in engine code. Keep the engine free of DOM access.
- Before assuming a rule, check `drillers/RULES.md`, then the rulebook PDF in `drillers/ref/rulebook/`, then the component photos in `drillers/ref/photos-hires/`.
- A new game gets its own top-level folder with its own `index.html`, linked from the root `index.html`. Don't build shared code until a second game actually needs it.
- Pushing to `main` updates the live site immediately, possibly while the friend is mid-game. State-shape changes break saved games unless the version is bumped (see above).

## Reference material (`drillers/ref/` and `starship-captains/ref/`, gitignored, local only)

- `photos-hires/`: the owner's full-resolution photos of every card, tile, floor card, the main board, the player dashboard and the milestone tokens. `data.js` was transcribed from these.
  - IMG_7399: starting floor cards
  - IMG_7400: deep floor cards
  - IMG_7401: starting deck
  - IMG_7402: DAMAGE
  - IMG_7403–7406: drill / move / utility / advanced shops
  - IMG_7407: corridor and barrier tiles
  - IMG_7408: dashboard
  - IMG_7411: main board
  - IMG_7412: milestone tokens and components
- `photos/`: older low-res shots (superseded).
- `rulebook/Drillers_rulebook_EN_2026-05-21.pdf`: the official English rulebook, also at https://filemanager.czechgames.com/storage/files/drillers/rules/Drillers_rulebook_EN_2026-05-21.pdf
- `press-kit/`: CGE press renders of the components.

Starship Captains has its own `ref/` of the same kind: `photos-hires/Starship/` (board,
ship boards, tracks, tiles, tokens, and the 50 missions / 50 techs / 12 omega / events),
`rulebook/`, plus `cards.html` + `cards/` — a local click-through of the mission crops,
numbered 1-50 in the same order as `MISSIONS` in `data.js`.

Never commit anything from `ref/`. The files are large and contain the publisher's copyrighted art. The exception is the `img/` folders: small per-component crops made from these files. The owner chose to publish those so the in-game 🖼 buttons work on the live site. `scratchpad/crops.sh` style scripts rebuild them from `ref/`; the crops are checked in, the photos are not.

## Git

- **Always ask before `git commit` or `git push`.** The approval must be in the owner's current message; earlier approvals don't carry over.
- Use conventional commits: `type(scope): description`, e.g. `feat(drillers): add solo bot`.
- Do not add "Co-Authored-By: Claude" or "Generated with Claude Code" footers.

## Working style

- State assumptions. If a request is ambiguous or a rule is unclear, ask rather than guess.
- Prefer the minimum code that solves the problem. Touch only what the task needs, and match the existing style.
- Verify with `npm test` and `npm run fuzz` before calling work done.

## Status and known gaps (as of 2026-09-15)

- Online play replaced the PeerJS version on 2026-09-17. The database is the owner's Firebase project `drillers-6dbe9`. It has been tested with `online-fuzz` against both the fake and the real database, and with two copies of the page in headless Chrome against the real one, but **not yet on real phones**, and turn alerts (Web Push) have not been received on a real device.
- Solo mode (the bot boards on the back of the dashboards) is not implemented.
- An advanced card's Buy button stays enabled without a battery tile; the engine rejects it with a message.
- Some choices are made automatically: Toys R' Rust burns the cheapest stored mineral.
- Bot simulations run long (~35 turns per player), but the bots are dumb, so this isn't a real pacing signal.

**Starship Captains (as of 2026-11-25):**

- Playable pass & play and online, with chat and undo. Tested with `npm test`, both fuzzers,
  and the online fuzz against the fake database — **never on a real phone, and never played
  by two humans.** turn alerts (Web Push) have not been received on a real device for this game.
- The owner must paste the updated root `firebase.rules.json` into the Firebase console
  before online play works; until then online games 401.
- Two techs sit in their slots doing nothing: Hull Plating (reactive, `when`) and the
  Holodeck (copies another room). The discard-to-use cards are rooms and work; Oil Bath
  works since 2026-12-05.
- Solo mode and the 4-player board side are not implemented.
- Interpretations the engine makes are listed in `starship-captains/RULES.md`; the ones most
  likely to be wrong are the mission lines that resolve without asking, and how events
  resolve themselves for the player whose turn it isn't.
