# Simulator

Plays two armies against each other many times and summarises the results. It is an **approximation for
comparing options** (lists, deployments, who goes first, play style), not a prediction of a real game.

Use it on the [Simulator page](https://iarefinch.github.io/battle-projector/sim.html) or from the command line:

```
node tools/sim.js --a data/samples/test-legion.txt --b data/samples/test-horde.txt --n 1000
node tools/sim.js --game games/<id>.json --n 1000             armies, fielding and board from a played game
node tools/sim.js --a … --b … --replay 58 --out sim.json      save one game as a replay
```

## How it works

```
saved army list (data/armies/<army>/lists/) ──┐
40k app export ──► list-gwapp ──► army list ──┤
                                              ├─► datasheets.buildArmy ──► units ──► engine.play ──► result (+ replay frames)
datasheets (data/armies/) ──────────────────┘                                          │
                                                                                         └─► batch.run ──► statistics
```

| File | Concern |
| --- | --- |
| `js/sim/rng.js` | Seeded random numbers and dice expressions (`D6+1`): the same seed replays the same game |
| `js/sim/datasheets.js` | Turns an army list into units with models, wounds, weapons and rule flags (via the rules catalogue) |
| `js/sim/combat.js` | Attack sequence: hit, wound, save, damage, Feel No Pain; expected damage for the AI |
| `js/sim/geometry.js` | Distances, line of sight, cover, movement |
| `js/sim/mission.js` | Objective control and scoring settings |
| `js/sim/areas.js` | Battlefield areas: home, central and expansion objectives, territories, No Man's Land, quarters |
| `js/sim/missions.js` | Chapter Approved missions: primary scoring lines, Tactical and Fixed secondaries, caps, Battle Ready |
| `js/sim/effects.js` | Army rules, detachment rules and stratagems: statuses (e.g. Afflicted), Command Points, secured objectives, stratagem use |
| `js/sim/ai.js` | Decisions: who holds objectives, where to move, what to shoot, when to charge |
| `js/sim/engine.js` | The game loop; records frames in the battle-replay format |
| `js/sim/batch.js` | Many games → win rates, averages, margins, unit survival, seeds worth watching |
| `js/sim/worker.js` | Runs batches in a Web Worker so the page stays responsive |

All of them run unchanged in the browser, the worker and Node, and are covered by `tests/sim.test.js` and
`tests/sim-effects.test.js`.

## What it models

- **Deployment**: units alternate into their deployment zones (from the chosen battlefield), spread out.
- **Movement**: up to the slowest model's Move; Advance adds D6 (then no shooting except Assault weapons, no charge).
  Units never end a move within engagement range (2", 11th edition) of an enemy.
- **Shooting**: each unit fires all its ranged weapons at the most valuable visible target in range, re-targeting
  when a target dies. Line of sight is blocked by the battlefield's solid walls; standing in terrain or being seen
  across a wall gives cover.
- **Attacks**: hit and wound rolls (unmodified 6 always succeeds, 1 always fails), saves with AP, invulnerable saves,
  damage per model with excess lost, Feel No Pain. Hit modifiers are capped at +1/-1: cover is -1 to hit for
  ranged attacks (11th edition; it no longer changes the save), Heavy +1 if the shooter stayed still.
  Weapon keywords: see [datasheet format](datasheet-format.md#weapon-keywords-the-simulator-understands).
- **Unit rules** (from the datasheet and from abilities): Feel No Pain, Stealth (always counts as in cover against ranged attacks),
  Lone Operative (only shot from within 12" when on its own), Fights First. Feel No Pain belongs to each model, so a
  leader's own doesn't protect his bodyguard.
- **What units gain** ([js/grants.js](../js/grants.js)): from leaders and bodyguards while attached, and from the
  enhancements of the list's detachment (army.json): weapon keywords, changed weapon numbers, critical hits on 5+,
  and unit rules such as Feel No Pain. Effects written only as a `note` aren't simulated.
- **Characters**: a leader joins their bodyguard; wound rolls use the bodyguard's Toughness and the leader is the
  last model removed.
- **Charges**: 2D6 against the distance (must end within 1"); chargers fight first, then the sides alternate.
- **Scoring**: Chapter Approved missions (see Missions below), or simple scoring (adjustable on the page): primary VP for objectives held at the end of your own turn from round 2
  (5 per objective, up to 15 a turn and 50 a game) and kill points as a stand-in for secondaries
  (3 per unit destroyed, up to 30). Objectives stay with the last side to hold them until the other side contests.

## Missions

By default games are played as Chapter Approved 2026-27 missions ([js/sim/missions.js](../js/sim/missions.js)).
Each side has its own primary mission (in the real game it's the one your Force Disposition card lists against the
opponent's; the page lets you pick it directly) and Tactical or Fixed secondaries. Caps: 45 primary and 45
secondary VP, at most 15 of each per round (end-of-battle VP ignores the round cap), 20 per Fixed card, plus
10 VP each for a Battle Ready army. "Simple" scoring (objectives held and kill points) is still on the page.

The cards are in [data/missions/chapter-approved-2026-27.json](../data/missions/chapter-approved-2026-27.json),
each summed up in our own words with the scoring lines the simulator plays:

| Primary line | Meaning |
| --- | --- |
| `when` | `command` (end of your Command phase; `r5: "turn"` moves it to the end of your turn in round 5), `turn` (end of your turn), `battle` (end of the battle) |
| `rounds` / `from` | Which battle rounds it scores in |
| `test` | `moreObjectives`, `perObjective`, `perNonHome`, `nonHome`, `homeBonusPerNonHome`, `perNonHomeInEnemyTerritory`, `atLeast` (`n`), `central`, `enemyHome`, `centralAndExpansion`, `gained`, `killed`, `perKill`, `killedNearObjective`, `moreKillsThanLosses`, `condemnedKilled`, `quarters`, `noEnemyInTerritory` |
| `sim: false` | A line the simulator doesn't play (actions, operation markers); the page marks those missions "partly" |

Secondary cards say when they score (`at`: `your`, `opponent` or `either` turn's end) and how (`test`). Tactical:
two cards drawn at the start of each Command phase, cards achieved are discarded, unscorable ones (no targets,
or actions such as Plunder and Cleanse) are discarded for 1 CP at the end of your turn, and once per battle one
is swapped for 1 CP. Round 1 redraws Forward Position and Behind Enemy Lines and must redraw Defend Stronghold.
Fixed: the AI takes the two cards the enemy army offers most VP for. Beacon, Burden of Trust and A Tempting
Target are approximated (the AI picks the unit, the guarded objectives and the tempting objective). The AI
doesn't yet move to score secondaries; it plays for objectives and kills as before.

## Army effects

Army rules, detachment rules and stratagems are written up in each army.json in our own words. The parts the
simulator applies carry a `sim` description beside the text ([js/sim/effects.js](../js/sim/effects.js)):

| Where | `sim` | Example |
| --- | --- | --- |
| Army rule | `status`, `range` (`byRound`, `max`), `effects` on enemies with the status | Nurgle's Gift: enemies within 3"/6"/9" are Afflicted, -1 Toughness |
| Army rule option | `effects` added to the status; the list's `choices` picks one, else the first | Rattlejoint Ague: `{ "Sv": 1 }` |
| Army rule | `actAfterAdvance`, `keyword`/`notKeyword` for who has it | Thrill Seekers: shoot and charge after Advancing, but not at a target another unit picked this phase |
| Detachment rule | `pairing`: `keyword`, `range`, `effects` | Daemonic Empowerment: Legions of Excess and the rest of the army give each other `sustained` within 6" |
| Detachment rule | `secureObjective`, `status` | Worldblight: secures a held objective; enemies on it are Afflicted |
| Stratagem | `use: "charge"`: a unit that Advanced may charge an enemy engaged with the rest of the army | Sycophantic Surge |
| Stratagem | `use: "afterKill"`: `by` (who killed), `range`, `effects` | Sustained by Agony: `heal`, `returnModels`; Ecstatic Slaughter: `charge` |
| Stratagem | `use` (`defend`, `attack`, `command`), `effects`, optional `phase`, `keyword`, `notKeyword`, `vsStatus` | Disgustingly Resilient: `{ "use": "defend", "effects": { "damage": -1 } }` |

Status effects: `T`, `Sv` (worse by n), `M`, `OC` (to a minimum of 1 per model), `hitMelee` and `hitRanged` (to the
unit's own attacks), `givesCover` (its ranged targets count as in cover). Stratagem effects: `damage` (to attacks
on the unit, never below 1), `hit` (to attacks on the unit), `rerollHits`, `rerollWounds`, `statusRange` (inches until
your next Command phase), `heal` (wounds back on one model), `returnModels`, `charge`. `sustained` gives weapons
[Sustained Hits n]; a weapon that already has it scores critical hits on 5+ instead.

Each turn starts with a Command phase: both players gain 1 CP (`cpPerCommand`), then the active side secures an
objective and uses command stratagems. Stratagems are used by simple rules: each once per phase, one per unit
per phase, CP paid. A defensive one goes on a unit worth 100+ points facing an attack that could take 30% of its
wounds; -1 to hit only when cover or Stealth doesn't give it already; healing when it gives back 3 or more wounds;
a charge after a kill only for a unit that can still fight; Plaguesurge when the extra range reaches another enemy unit; attack re-rolls whenever they apply. The
results show how often each stratagem was used.

## What it doesn't model (yet)

Stratagems and rules without a `sim` description (core stratagems included; so are Violent Crescendo, Dark
Apparitions and Strategic Commander's extra CP); falling back; actions and operation markers; Twist cards; the AI
moving on purpose to score secondaries; abilities that don't map to a universal rule; battle-shock; reserves,
Deep Strike, Scouts and Infiltrators; Deadly Demise; pile-in and consolidation; terrain slowing movement; Pistol,
Hazardous, Precision, Lance and Extra Attacks; one model's choice
between several ranged weapon profiles. The Rules page marks each rule's status. These come with
the datasheet effects and the coach.

## The opponent

Both sides use the same simple, readable rules, in three styles:

| Style | Holds objectives with | Charges when the odds are at least |
| --- | --- | --- |
| Balanced | 3 cheapest scoring units | 35% (melee units), 60% (others) |
| Aggressive | 1 | 25% / 50% |
| For objectives | 5 | 50% / 75% |

## Reading the results

- Win rates are from both sides' point of view over all games; with "Half each" for the first turn,
  the split by who went first shows how much going first matters.
- The margin histogram shows how close games are; a typical game (the median) and each side's best win can be
  opened in the replay viewer, phase by phase, by seed.
- Results are only as good as the datasheets, the rules covered above and the opponent's decisions.
