# Datasheet format

The datasheet library holds the numbers the simulator (and later the unit cards) need: characteristics, weapon
profiles, rules and abilities. It is **typed in by hand** from sources we own, and every rule is **paraphrased, never
copied** ([content rules](content-rules.md)).

Edit it on the [Armies](https://iarefinch.github.io/battle-projector/armies.html) page (Units tab); the weapon and
unit rules datasheets pick from are on the [Rules](https://iarefinch.github.io/battle-projector/rules.html) page
(`data/rules/rules.json`).
Changes made on those pages stay in that browser (the simulator uses them straight away) until **Export changes**
downloads a bundle, which `node tools/apply-changes.js <bundle.json>` writes into the repo.

```
data/rules/rules.json        the weapon and unit rules catalogue
data/armies/
  index.json                 every army, its unit files and whether it has an army.json (rebuild: node tools/armies.js --index)
  <army-slug>/
    army.json                the army: name, aliases, army rules, detachments (see rules-data.md)
    <unit-slug>.json         one datasheet per unit
    lists/<list-id>.json     saved army lists (docs/army-list-format.md)
```

Check everything with `node tools/armies.js` (GitHub runs it on every push).

## army.json

```json
{ "id": "death-guard", "name": "Death Guard", "group": "Chaos", "aliases": [], "source": { "checked": "2026-12-13", … },
  "armyRules": [ … ], "detachments": [ … ] }
```

The rules part (army rules, detachments, enhancements, stratagems) is described in [rules-data.md](rules-data.md).

`name` (or one of `aliases`) must match the faction line of a 40k app export, e.g. `Emperor’s Children` and
`Emperor's Children` both work because apostrophes are folded.

## A datasheet

```json
{
 "id": "test-legion/shield-wardens",
 "name": "Shield Wardens",
 "aliases": [],
 "faction": "Test Legion",
 "keywords": ["Infantry", "Battleline"],
 "profiles": [
  { "name": "Warden", "M": 6, "T": 4, "Sv": 3, "W": 2, "Ld": 6, "OC": 2 }
 ],
 "rules": ["Feel No Pain 5+"],
 "weapons": [
  { "name": "Carbine", "type": "ranged", "range": 24, "A": 2, "skill": 3, "S": 4, "AP": 0, "D": 1, "keywords": [] },
  { "name": "Shock maul", "type": "melee", "range": 0, "A": 3, "skill": 3, "S": 6, "AP": -1, "D": 2, "keywords": [] }
 ],
 "wargear": [],
 "abilities": [
  { "name": "Hold the Line", "summary": "In our own words: what it does in play.", "rules": [] }
 ],
 "leader": { "canLead": ["Shield Wardens"] },
 "source": { "checked": "Warhammer 40,000 app", "data": "v1'008" }
}
```

| Key | Meaning |
| --- | --- |
| `id` | `<faction-slug>/<unit-slug>`; the unit slug is the file name |
| `name`, `aliases` | Must match the unit name in 40k app exports (`aliases` for other spellings) |
| `keywords` | As on the datasheet; `Character`, `Infantry`, `Vehicle`, `Monster` matter to the simulator |
| `profiles` | One per model type: `M` (inches), `T`, `Sv` (3 for 3+), `W`, `Ld`, `OC`, optional `inv` (invulnerable save, 4 for 4+). `name` must match the model rows in exports (`Warden Sergeant`); the first profile is used when none matches |
| `rules` | Universal rules the unit has, written as on datasheets and known to the rules catalogue: `Feel No Pain 5+`, `Stealth`, `Deep Strike` |
| `weapons` | `type` `ranged` or `melee`; `range` in inches (0 for melee); `A` and `D` a number or dice (`D6`, `D3+1`, `2D6`); `skill` is BS or WS (3 for 3+); `S`; `AP` 0 or negative; `keywords`: weapon rules from the catalogue (`Lethal Hits`, `Anti-Infantry 4+`) |
| `wargear` | Names of non-weapon wargear in exports (`Icon of Despair`), so they aren't reported as unknown |
| `abbr` | The unit's label on the board in every replay and simulation: 2–4 capital letters or digits (`MOR`, `PX`). Attached units take the leader's if the leader is an Epic Hero, else the bodyguard's; repeats get `-A`, `-B` ([js/unit-labels.js](../js/unit-labels.js)). `node tools/labels.js --write games/*.json` relabels saved games |
| `abilities` | `name`, `summary` (**paraphrased**), and optional `rules`: universal rules the ability gives the unit (an ability that works as Feel No Pain 5+ lists `Feel No Pain 5+`), so tools can apply it. Optional `table` for choices or dice results: `{ "intro": "Once per turn he can use one of:", "rows": [{ "key": "Boon of Death", "effect": "…" }] }` (or `"key": "2–5"` for a roll), shown as the intro and a two-column table; keep `summary` as the full sentence too |
| `leader.canLead` | Units this character can join |
| `composition` | What the unit is made of and what it costs: `models` `[{ profile, min, max }]` (one per model type) and `points` `[{ models, points }]` (one per unit size the app offers) |
| `loadout` | Each model type's default wargear: `[{ profile, gear: ["Carbine", "Combat blade"] }]` |
| `options` | Wargear swaps: `[{ summary, profile?, replace: [...], choices: [[...], ...], per?, max? }]`. `summary` is **in our own words**; `profile` = which models (none = any); `replace` = gear given up (none = an extra); `choices` = alternatives, each a list of gear; `per` N = one per N models in the unit; `max` N = at most N; `bySize` `{ "5": 1, "7": 2, "10": 3 }` = the limit at each unit size (wins over the others; an unlisted size uses the nearest smaller one); `unique: true` = each choice at most once (pools of different weapons); none = every model |
| `draft` | `true` while numbers are still blank (set and cleared when saving). It can be saved and shown, but the simulator treats the unit as having no datasheet |
| `abilities[].todo` | `true` on an ability known by name only, its `summary` still to be written in our own words |
| `source` | Where the numbers were checked, and the app data version |

Example of the unit-building part (the fictional Shield Wardens):

```json
"composition": {
 "models": [{ "profile": "Warden Sergeant", "min": 1, "max": 1 }, { "profile": "Warden", "min": 2, "max": 9 }],
 "points": [{ "models": 3, "points": 75 }, { "models": 5, "points": 100 }, { "models": 10, "points": 190 }]
},
"loadout": [{ "profile": "Warden", "gear": ["Carbine", "Combat blade"] }],
"options": [{ "summary": "One Warden in every five can swap its carbine for a plasma lance.", "profile": "Warden",
              "replace": ["Carbine"], "choices": [["Plasma lance"]], "per": 5 }]
```

Options whose limits depend on the unit size, with a pool of weapons that can each be taken once:

```json
{ "summary": "Up to 1/2/3 Rotters (at 5/7/10 models) can each swap their gun for a different special weapon.",
  "profile": "Rotter", "replace": ["Gun"], "choices": [["Spewer"], ["Launcher"], ["Flail"]],
  "bySize": { "5": 1, "7": 2, "10": 3 }, "unique": true }
```

Army lists are checked against these (js/list-check.js) and built from them (js/list-build.js). The rules
behind them are in js/datasheet-model.js, which the page, the checks and the builder share.

### Filling datasheets from a list

Armies → Units → **Add datasheets from a list** (editor mode) reads a pasted list or a file, shows what it would add and
saves what you tick. The simulator and Armies → Lists link there when a list has units without a datasheet.

| Source | Filled in |
| --- | --- |
| New Recruit, web page (.html with unit cards) | Stat lines, weapons, rules, ability names, the sizes and points in the list. Not who a leader can join |
| New Recruit, JSON | Stat lines, weapons, rules, ability names, who a leader can join, the sizes and points in the list |
| New Recruit printout (text of the PDF or page), or any stat tables | Stat lines, weapons, rules and ability names |
| 40k app, New Recruit text (WTC layouts) | Names, models, gear, sizes and points; stats stay blank |

- What a list doesn't say stays blank. Nothing is guessed.
- An existing datasheet only has its gaps filled. Where the list disagrees with a number, yours is kept and the difference shown.
- Not in any export: default wargear, wargear options, sizes the list doesn't use. Add those in the form.
- New Recruit may already have applied a leader's or enhancement's effects; the panel says which units to check.

### Naming and special cases

- **Weapons with several profiles** are written `"Name – profile"` (e.g. `"Manreaper – strike"`, `"Manreaper – sweep"`,
  `"Plasma gun – supercharge"`). Loadouts, options and lists use the plain name (`"Manreaper"`); the simulator uses one
  profile per attack (the stronger one, for now).
- **Torrent weapons** may have `"skill": null` (datasheets print N/A: they never roll to hit).
- **Other spellings**: `aliases` on a weapon or a model profile, e.g. `"Improvised weapon"` with
  `"aliases": ["Improvised weapons"]` (New Recruit's name). List model names like `"Plague Marine w/ plasma gun"` match the
  `"Plague Marine"` profile.
- **Prices that rise with copies**: a `composition.points` entry with `"from": 3` is the price from the 3rd unit of that
  datasheet in a list (Deathshroud: 150/305, then 160/315).
- **Leader and enhancement effects stay off the bodyguard's datasheet.** Exports from list apps (e.g. New Recruit) show
  them already applied: weapon keywords from a leader, an enhancement listed as an ability. Type each unit's own
  datasheet (check against Wahapedia) and keep the effect where it comes from: the leader's ability or the enhancement.

### Grants: what abilities and enhancements give

An ability (on a datasheet) or an enhancement (in army.json) can say in data what it gives, so the site can show it
where it lands and the simulator can use it:

```json
{ "name": "Foul Infusion", "summary": "…in our own words…",
  "grants": [{ "to": "unit", "weapons": "all", "rules": ["Lethal Hits"], "crit": 5 }] }
```

| Field | Meaning |
| --- | --- |
| `to` | `unit`: every model of the attached unit, the giver included (a leader's "this unit"); `bodyguard`: the led units only; `leader`: the leaders only (e.g. Silent Bodyguard); `self`: the giver alone (an enhancement's bearer) |
| `weapons` | `all`, `melee` or `ranged`: which weapons the weapon effects reach |
| `rules` | weapon keywords gained, e.g. `["Sustained Hits 1", "Lance"]` |
| `mods` | weapon numbers changed, e.g. `{ "S": 1, "A": 1 }` |
| `crit` | critical hits on this unmodified roll or better, e.g. `5` |
| `unitRules` | unit rules gained, e.g. `["Feel No Pain 4+"]` |
| `note` | anything else, in our own words (shown, not simulated) |

Grants to others (`unit`, `bodyguard`, `leader`) only work while the unit is attached. On the Armies page → Lists, a
unit's datasheet shows every rule and ability as tags in a "Unit Abilities" box (unit, shooting, melee), with gained
ones starred ✦. Gained weapon keywords are also marked on the weapons, changed numbers are bold, and gained general
abilities (`note`, `unitRules`) are listed under Abilities with who they came from. The giver's own ability is not
"gained": it is highlighted as active in its Abilities instead. Every tag can be tapped or hovered for what it does
([js/rule-tip.js](../js/rule-tip.js)). The simulator applies `rules`, `mods` and `crit` from abilities (not yet
enhancements or `unitRules`). The logic is in [js/grants.js](../js/grants.js).

### `sim`: what else an ability does in the simulator

An ability can also carry a `sim` description, e.g. `{ "defence": { "hitMelee": -1 } }`. The kinds are listed in
[simulator.md](simulator.md#abilities). Without `grants` or `sim` an ability is shown but not played.

## The rules catalogue (data/rules/rules.json)

Each universal rule has an `id` (never changes), a `name`, a `pattern` saying how it's written on datasheets (`{n}` for
a number or dice, `{k}` for a keyword: `Feel No Pain {n}+`, `Anti-{k} {n}+`), `appliesTo` (`unit` or `weapon`),
`param` (`number`, `roll`, `keyword+roll` or none), a **paraphrased** `summary`, an `example`, and `sim`: whether the
simulator applies it (`yes`, `partial`, `not yet`). Rules added on the Rules page are recorded on units straight away;
the simulator applies a rule once its code knows the rule's id.

Applied by the simulator today: Assault, Heavy, Rapid Fire, Torrent, Twin-linked, Lethal Hits, Sustained Hits,
Devastating Wounds, Anti-, Melta, Ignores Cover, Lance, Extra Attacks, Hazardous, Pistol, Close-quarters, Feel No Pain,
Stealth, Lone Operative, Fights First, Leader, Deadly Demise, Scouts, Infiltrators; Blast
and Indirect Fire in part. The Rules page shows the current state.

## Fictional test factions

`test-legion` and `test-horde` are **invented** (names and numbers) and marked `fictional`. They let the
simulator be tested and tried before real factions are typed in. Sample lists for them are in `data/samples/`.
