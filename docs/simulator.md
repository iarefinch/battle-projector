# Simulator

Plays two armies against each other many times and summarises the results. It is an **approximation for
comparing options** (lists, deployments, who goes first, play style), not a prediction of a real game.

Use it on the [Simulator page](https://iarefinch.github.io/battle-projector/sim.html) or from the command line:

```
node tools/sim.js --a data/samples/test-legion.txt --b data/samples/test-horde.txt --n 1000
node tools/sim.js --game games/<id>.json --n 1000             armies, fielding and board from a played game
node tools/sim.js --a … --b … --replay 58 --out sim.json      save one game as a replay
node tools/sim.js … --style-a cautious --brain-b simple       how each side plays, and who runs it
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
| `js/sim/abilities.js` | Datasheet abilities with a `sim` description |
| `js/sim/evaluate.js` | What a position, a charge or a risk is worth, in victory points |
| `js/sim/planner.js` | The planner: army-level decisions, play styles |
| `js/sim/ai.js` | The simple AI: unit by unit; also the estimates both use |
| `js/sim/engine.js` | The game loop; records frames in the battle-replay format |
| `js/sim/batch.js` | Many games → win rates, averages, margins, unit survival, seeds worth watching |
| `js/sim/worker.js` | Plays games in a Web Worker so the page stays responsive |
| `js/sim/pool.js` | Shares a batch between several workers (page only) |

All but the last two run unchanged in the browser, the worker and Node, and are covered by `tests/sim*.test.js`.

## What it models

- **Deployment**: units alternate into their deployment zones (from the chosen battlefield). Infiltrators may stand
  further up, and units with Scouts move before round 1.
- **Movement**: up to the slowest model's Move; Advance adds D6 (then no shooting except Assault weapons, no charge).
  Units never end a move within engagement range (2", 11th edition) of an enemy and can't walk through enemy units
  (those that Fly can). A unit in combat may fall back; then it can't shoot or charge unless a rule says so.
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
- **Charges**: 2D6 against the distance (must end in engagement range); chargers fight first, then the sides alternate.
- **Other rules**: Lance, Extra Attacks, Hazardous, Pistol and Close-quarters weapons in combat, Deadly Demise.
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
Target are approximated (the AI picks the unit, the guarded objectives and the tempting objective). The planner
counts what its cards would score when it picks positions and kills; the simple AI doesn't.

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

## Abilities

The part of a datasheet ability the simulator plays is a `sim` description beside its text
([js/sim/abilities.js](../js/sim/abilities.js)). What an ability *gives* other models' weapons is written as `grants`
instead ([datasheet format](datasheet-format.md)).

| `sim` | Meaning | Example |
| --- | --- | --- |
| `aura` | Friends within `range` (with `keyword`): `cover`, `apMelee` | Miasma of Pestilence |
| `defence` | To attacks against the unit: `hitMelee`, `hitRanged`, `damage` | Mesmerising Form |
| `damaged` | `hit` to its own attacks at `upTo` wounds or fewer | Damaged (1–6 wounds left) |
| `loneNear` | Lone Operative while a friend with `keyword` is within `range` | Death Guard Defenders |
| `actAfterFallBack` | Shoots and charges after falling back | Hovering Death |
| `charge`, `advance` | `bonus` and `reroll` (advance: `reroll` only) | Unholy Speed |
| `mortals` | Mortal wounds `when` it has `moved`, when it `shoot`s, on the unit it `shot` or `charged` | Host of Plagues, Doom Siren |
| `burst` | Once per battle: `A` and `AP` on the bearer's melee weapons | Euphoric Strikes |
| `returns` | Once per battle the model comes back on a roll of `on`+ with `wounds` | Unholy Resilience |
| `returnsPerKill` | A lost model returns per enemy model destroyed, except by `not` | Curse of the Walking Pox |
| `ocAfterKill` | Objective Control gained after a melee kill | Extraction of Fresh Disease |
| `marksHit` | A status on the unit it shot | Infused with the Blessings of Nurgle |
| `weapons` | `flags` on the model's own weapons (re-rolls and the like) | A Challenge Worthy of Skill |
| `unitRules` | Unit rules gained | Lord of the Host |

Conditions: `whileLeading`, `leads` (a keyword of the unit led), `wargear` (only with that wargear).

## What it doesn't model (yet)

Abilities, stratagems and enhancements without a `sim` description or `grants` (core stratagems included; so are Violent Crescendo, Dark
Apparitions and Strategic Commander's extra CP). Of the two armies with datasheets: Mortarion's Lord of the Death
Guard, Soporific Musk, Horrifying Beauty, Duellist's Hubris and everything about battle-shock. Also actions and
operation markers; Twist cards; reserves and Deep Strike; pile-in and consolidation; terrain slowing movement;
Precision; one model's choice between several ranged weapon profiles. The Rules page marks each rule's status.

## Who plays the armies

Each side is run by the **planner** (the default) or the **simple AI**.

### The planner

It looks at the whole army and measures everything in victory points ([js/sim/planner.js](../js/sim/planner.js),
[js/sim/evaluate.js](../js/sim/evaluate.js)):

1. **Strikes.** For each enemy unit: which of ours could charge it together, and is it worth it? Worth it means the
   value of the damage (a kill counts for more than the same damage spread about, plus mission points for the kill),
   minus what it strikes back with, minus the danger of standing there afterwards. Two units can be worth sending
   where neither would go alone.
2. **Jobs for the rest.** Each unit compares spots (objectives, firing positions, stepping back, staying put) by the
   mission points the army would then score, the enemy's, its shooting, the danger there, and what the spot sets up for
   later turns. An objective that's already safely held is worth little to a second unit. It goes over the army twice, so
   early choices can adapt to later ones.
3. **Charges** are worked out again from where units ended up, one at a time, the riskiest first.
4. **Fights**: the unit that gains most from striking now goes first.

Danger assumes each enemy attacks the target it likes best, so a unit next to a juicier one is at less risk. The
planner also deploys out of sight and uses Infiltrators and Scouts. Each turn's plan is in the replay: switch on
"Report" in the commentary ("Mortarion and the Daemon Prince strike the Noise Marines").

A play style is a set of weights on those values (`STYLES` in planner.js): **Balanced**, **Aggressive** (kills and later
strikes count more, danger hardly at all), **For objectives** and **Cautious** (danger counts four times as much).

It doesn't look ahead: it judges the position after its own turn, not the opponent's answer move by move.

### The simple AI

The original opponent, unit by unit: the cheapest scoring units hold objectives (3, or 1 when aggressive and 5 for
objectives), the rest go for targets, and it charges when the odds are good enough. It's about six times faster and serves
as the yardstick.

### Measuring an AI

`node tools/ai-ladder.js` plays a new AI against an old one over 10 matchups, each with the armies both ways round and
each side going first half the time, so 50% means equally good. Change a weight only if it wins here:

```
node tools/ai-ladder.js --n 100                                           planner against simple
node tools/ai-ladder.js --old planner --weights '{"danger":0.5}'          a changed weight against the planner as it is
```

December 2026, share of games won (draws count half):

| | against the simple AI | against the Balanced planner |
| --- | --- | --- |
| Balanced | 79.5% ± 1.8 | |
| Aggressive | 78.8% ± 2.3 | 50.0% ± 2.8 |
| For objectives | 76.5% ± 2.4 | 48.7% ± 2.8 |
| Cautious | 67.5% ± 2.6 | 38.3% ± 2.7 |

## Reading the results

- Win rates are from both sides' point of view over all games; with "Half each" for the first turn,
  the split by who went first shows how much going first matters.
- The margin histogram shows how close games are; a typical game (the median) and each side's best win can be
  opened in the replay viewer, phase by phase, by seed.
- Going first is worth a lot in the simulator: about 65% of games between two copies of the Death Guard list (61% with the simple
  AI), more for some pairings. There are no reserves to hide in, so compare the split by who went first, not just the total.
- Results are only as good as the datasheets, the rules covered above and the opponent's decisions.
