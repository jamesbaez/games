# Starship Captains — rules summary and every call this engine makes

Unofficial fan implementation of **Starship Captains** (Czech Games Edition, 2022,
Peter B. Hoffgaard). This file is the reference for what the engine does and, more
importantly, **where it had to decide something the rulebook leaves open**. If a game
goes wrong, start here.

The rulebook lives in `ref/rulebook/` (gitignored). All card content was transcribed from
the owner's photos in `ref/photos-hires/`.

---

## The shape of a game

Four rounds. On your turn you either **activate a room**, **complete a mission**, or
**pass** for the rest of the round. Before acting you may train and promote crew. You may
keep taking turns until you pass; the round ends when everyone has passed.

Scoring is kept internally in **half-points** (`pts2`, `total2`) so the ½ per medal and
artifact never introduces floating point. Divide by two to show it.

## Crew

Single characters, so the queue is a plain comparable array:

| | |
|---|---|
| `r` `y` `b` | red / yellow / blue ensigns |
| `g` | cadet |
| `R` `Y` `B` | commanders (uppercase = promotion ring) |
| `A` | android |

- A **cadet** works only the gray Repair room and matches no mission line.
- An **android** never activates a room, matches every mission line including gold, and
  **leaves the game** after the mission rather than joining the queue. That is what makes
  Oil Bath worth a card.
- A **commander** does its line or room as an ensign of its colour, then takes a **second
  task**: do the same line/room again, or call a cadet or same-colour ensign up from
  anywhere in the queue. Skipping a matching line does not give up the second task: the
  commander can still call up a subordinate (or resolve the line after all). A commander
  on a line of the **wrong colour** resolves nothing but can still call up a subordinate:
  the rulebook's summary (p. 22) puts "if matches color" on resolving the line twice only.

## Missions

Assign one ready-room figure per line, top to bottom. A figure that doesn't match its
line's colour does nothing there, but the mission still scores its points. Four lines in
the deck are **gold** — Steal Secret Plans, Tincan Library, Gateway to the Stars and
Restore the Hive Mind — and only an android can match those.

After a mission: crew slide into the queue in line order, the highest face-up triangle
tile moves face down onto the cleared planet, and a new mission is dealt where that tile
came from. When tile 1 is turned face down, the **pirate uprising** fires.

---

## Interpretations — the calls this engine makes

These are the places the rules are silent, ambiguous, or impractical on a phone. Each one
is a deliberate choice, not an oversight.

### Every mission line is offered
Rulebook p. 13, step 3: "If the figure is an ensign matching the color of the line, you
**may** perform all depicted effects, left to right... If the figure does not match, or if
there is an effect you want to avoid, **ignore the entire line**." So a matching line is
always offered as resolve / skip, never resolved automatically, and it is all-or-nothing -
you cannot take part of a line.

This engine used to ask only when a line carried damage or an ambush, to save taps. That
was wrong: a line that looks like pure profit can still be unwanted, for instance when
advancing a track would carry your marker onto the event space, or when drawing artifacts
would force you to jettison something. The question names the line and flags what on it
can hurt.

### Events resolve themselves for the other player
Events hit everyone, but the pending machine only ever asks the player whose turn it is.
So when an event damages or repairs someone else: damage jettisons their first spare
token, and a repair takes the first damage it finds (excess, then cargo, then tech slot,
then a sabotaged room). Only their own turn asks them to choose.

### You choose what pays a medal cost
With the Artifact or Trophy Display installed, a stored artifact or pirate token can pay
as a medal. Which to give up is a real decision - a pirate token is worth a point, an
artifact half of one, and an artifact may belong to an omega card's set - so training and
promotion ask, one payment at a time. When only one kind is left it is taken without a
question.

### Draw-three leftovers go to the bottom
"Draw 3 and research one of them" — the two you don't take go to the bottom of their deck.

### Ni'an Expansion Treaty ignores route colour
It puts a pirate on *every* empty route around that planet, colourless routes included.
Route colour only constrains an **ambush**, which must match the pirate's exhaust.

### The Tincan event shares its tech in place
The Tincan track's face-up alpha tech becomes usable by **every** player once the event
fires. It is never installed in anyone's slot, so it pays no edge bonuses and can't be
recycled.

### Oil Bath puts the android back in the ready room
The card: "When an android leaves you, you may discard this card to **regain** it." The
rulebook's gain-an-android effect puts the figure in your ready room (p. 15), so a
regained android goes there too, not into the queue. You are asked once per mission, after
the mission completes, if an android was on it and Oil Bath is installed. Only an installed
card can be discarded, so if Oil Bath is the Tincan track's shared tech it does nothing.

### Gateway to the Stars is information only
"Look at the top 3 missions, then [jump]" leaves the deck untouched. It cannot be undone,
because you cannot un-see it. The icon after "then" is the arrow in a dark circle, the
same one as on the Jump Drive, so what follows is a jump, not a move.

---

## Board facts worth knowing

- **Routes.** 25 routes between 14 locations. A route is either colourless or carries one
  colour along its whole length, marked by a dot at each end. **Every planet has exactly
  one red, one green and one yellow route**; planets with more than three routes have the
  rest colourless (green–lava, home–lava, home–wreck, wreck–crater). A test enforces this,
  so an ambush always has a defined destination.
- **Arrow colours on cards.** purple = Cooperative, gold = Tincan, black = Ni'an, white
  outline = any track of your choice.
- **Slashed hexagons.** A teal slashed hexagon means spend an **artifact**; a black one
  with a skull means spend a **pirate token**.
- **Mirrored techs.** Five abilities are printed on two cards each whose **edge icons are
  mirror images**: Auxiliary Engine, Quantum Torpedoes, Dimensional Lockers, Omega
  Megacomputer and Time Turner. They are separate entries (`..._m`), not one entry with a
  copy count, because the edges are what the tech-slot bonuses read.
- **Tech-slot board sides.** The board is double-sided and "everyone is using the same
  side" (rulebook p. 6). The rulebook doesn't say how to pick, so the game picks one at
  random, like the faction tracks. One side starts with slots 1, 2, 5 and 6 damaged and a
  repair pair printed across the middle; the other with slots 1, 3, 4 and 6 damaged and a
  medal pair.
- **Tech bonuses.** When a tech goes into a slot, any edge icon matching the facing edge of
  the neighbouring slot or card pays out at once, resolved repair → medal → move.
- **"But don't gain tech bonuses."** The three missions that say this (Experimental
  Research, Awaken the Dormant Lab, First Contact) print the **round gear with arrows**,
  which is the *recycling* icon (rulebook p. 11), not the blue research chip. So the tech
  may replace one already installed; the only thing given up is the edge bonuses.
- **Adapters.** The four beta adapters print "This can replace an existing tech", so any
  research effect, even a plain one on a full board, may put one over an installed tech.
  The replaced tech is discarded and the adapter's edge bonuses pay as usual. A damaged
  slot stays closed.

### Station tiles read left to right, apex down

The triangular tiles are upright with the **apex pointing down** - the orientation that
makes the numbered tiles' digits read the right way up. Held that way, the **Blue
Station** shows the wrench to the *left* of the artifact, so the repair resolves first and
frees a cargo slot before the artifact is drawn into it. The **Home Station**'s three
arrows read magenta (Cooperative), gold (Tincan), then black (Ni'an).

Everything a station does on the turn you end there - the charge left on it, then the tile
itself - resolves as **one ordered list**, and the turn does not pass to the next player
until all of it, including any question it asked, is finished.

### "Discard this to:" techs are rooms

INTERPRETATION. Quantum Torpedoes, Time Turner, Omega Megacomputer and Ram Drive print
"Discard this to:" and carry no `when` clause, but their card frames are in a **crew
colour** - red, blue, yellow and red - the way every room tech's frame is, and the
appendix says "even a commander is unable to use the card twice". Both only make sense if
a crew member works them, so the engine treats them as rooms: activating one resolves the
printed effect and the card leaves its slot for the discard pile. The card is spent
*before* its effect, so the Omega Megacomputer's research can use the slot it just vacated.

Quantum Torpedoes print two fight icons and "Ignore 1 damage". The fights are offered one
at a time and either can be declined, and the ignore covers whichever fight comes first:
one pirate shot costs nothing, two cost 1 damage.

Ram Drive reads "Take 1 damage **or** discard this to:", the same payoff either way, so
activating it asks which.

## Excess damage and repairs

Excess damage sits on top of cargo slots that are already full, so no cargo slot can be
cleared until the excess is gone. **Tech slots are exempt** - rulebook p. 9: "If you have
excess damage, your cargo slots remain full of damage until all excess damage has been
repaired. (But that does not prevent you from repairing tech slots instead.)" So a repair
asks which you want whenever you have excess *and* a damaged tech slot.

INTERPRETATION: a damaged basic room (from Sabotaged Negotiations) sits on the ship board,
not the tech-slot board, so excess blocks repairing it the way it blocks cargo. The
rulebook exempts only tech slots.

## Nothing is hidden between players

Every input to `score` is open information, so the UI can show each player's ship, cargo
and current score in full without leaking anything:

- **Artifacts in cargo are face up** (rulebook p. 9): "When you gain artifact or pirate
  tokens, simply place them in empty cargo slots. Artifacts go face up." Only the supply
  is face down, plus the artifacts the Crowdsourcing event puts on room techs - and the
  fact that event has to say "face-down" is itself the proof that face up is the default.
- **Omega techs** sit installed in a slot, face up, so their scoring condition is readable.
- **Completed missions** are kept face down (p. 13), but only for tidiness: every player
  watched that card sit face up on a planet and watched it being taken.

The genuinely hidden zones are the decks and bags, listed under Undo below.

## Undo

The current turn's history lives in the game state, so undo survives a reload, a device
switch, and online it is just another save. A move can't be taken back if it revealed
hidden information: the tech, omega or mission decks, the artifact or pirate bags, a tile
turning over, or the Gateway peek above.

## Not implemented

- **Solo mode** (Captain Shadow, action cards, passengers). Same call as Drillers.
- **The 4-player board side.** The engine supports 1–4 seats but only the 1–3 player board
  is transcribed.
- **Hull Plating and the Holodeck.** These two sit in their slots and pay their edge
  bonuses, but their printed abilities do nothing: Hull Plating is reactive (`when`) and
  the Holodeck copies another room. The discard-to-use techs and Oil Bath now work.
