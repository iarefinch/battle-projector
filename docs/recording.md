# Recording a game

The Record page (`record.html`) is for entering a game at the table, on a phone, phase by phase, so it can be
replayed later. It writes a normal game file ([game format](game-format.md)): the replay viewer, the report and
the commentator work on it as on any other game.

## How it works

1. **Set up**: both army lists (from Armies → Lists), player names, the board, who goes first, date and mission.
   Pick which unit each leader joins; only units their datasheet lets them lead are offered, and a unit one leader
   has joined isn't offered to another. Lists that already say so are prefilled.
2. **Deploy**: tap a unit in the tray below the board, then tap the board to place it; drag to adjust. Or put it in
   reserve.
3. **Each phase** (Command, Movement, Shooting, Charge, Fight, for each player in turn, five rounds):
   - *Movement*: drag units. A ruler shows the distance, red past the unit's Move. Units arriving from reserve:
     tap them in the tray, then the board. Dragging the same unit again in a phase updates its one move.
   - *Shooting*: tap the shooter, then its target. Pick the weapon and conditions (half range, stood still, cover).
     The page shows how many dice to roll, what hits, wounds and saves need, damage and Feel No Pain, with the
     weapon rules that apply (Lethal Hits, Sustained Hits, Anti, Devastating Wounds, Blast, Rapid Fire, Melta,
     Torrent, Twin-linked, Lance). Players roll real dice and type the counts; the damage is allocated to models
     (wounded models first, the bodyguard before leaders, extra damage lost, mortal wounds spill over).
   - *Charge*: tap the charger, then its target; the distance and the roll needed are shown; type the 2D6 and drag
     the unit in if it makes it.
   - *Fight*: as shooting, with melee weapons; either side's units can fight.
   - Any phase: a photo, a stratagem or a note, victory points, Undo.
4. **Finish**: open it in the projector, save it to the server with its photos (logged in), or download the file.

Everything is saved in the browser at every step (localStorage for the recording, IndexedDB for photos), so a
closed tab or a flat phone loses nothing. Several games can be recorded side by side.

## Code

| File | Purpose |
| --- | --- |
| `js/record/attack.js` | Dice and rolls needed for one attack from the datasheets; damage allocation (pure, tested) |
| `js/record/session.js` | The recording: a game file built phase by phase, plus each model's wounds (pure, tested) |
| `js/record/groups.js` | Which leader joins which unit (pure, tested) |
| `js/record/storage.js` | Saving in the browser, photos, saving to the server, handing over to the viewer |
| `js/record/map.js` | The board: tokens, dragging with a ruler, tap to place |
| `js/record/forms.js` | Attack, charge and note forms |
| `js/record/page.js` | The page: set up, phases, buttons |

Units are built from the lists by the simulator's datasheet code (`js/sim/datasheets.js`), so profiles, weapons,
leader and enhancement effects and labels are the same as in simulations.

## Not yet

- Both players entering into the same game from their own phones (live sharing through the server).
- Straightening photos onto the board inside the page (use Align photo for now) and checking positions against them.
- Picking a primary mission and secondaries from the deck, and scoring them for you; VP are typed in for now.
- Battle-shock, Overwatch and other reactions as their own steps (use a note or a stratagem).
