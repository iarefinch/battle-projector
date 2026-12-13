# Datasheet format

The datasheet library holds the numbers the simulator (and later the unit cards) need: characteristics, weapon
profiles, rules and abilities. It is **typed in by hand** from sources we own, and every rule is **paraphrased, never
copied** ([content rules](content-rules.md)).

Edit it on the [Units](https://iarefinch.github.io/battle-projector/units.html) page; the universal rules units and
weapons can have are on the [Rules](https://iarefinch.github.io/battle-projector/rules.html) page (`data/rules.json`).
Changes made on those pages stay in that browser (the simulator uses them straight away) until **Export changes**
downloads a bundle, which `node tools/apply-changes.js <bundle.json>` writes into the repo.

```
data/rules.json              the universal rules catalogue
data/datasheets/
  index.json                 every faction and its unit files (rebuild: node tools/datasheets.js --index)
  <faction-slug>/
    _faction.json            the faction: name, aliases, notes
    <unit-slug>.json         one datasheet per unit
```

Check everything with `node tools/datasheets.js` (GitHub runs it on every push).

## _faction.json

```json
{ "id": "death-guard", "name": "Death Guard", "aliases": [], "source": { "checked": "Warhammer 40,000 app", "data": "v1'008" } }
```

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
| `abilities` | `name`, `summary` (**paraphrased**), and optional `rules`: universal rules the ability gives the unit (an ability that works as Feel No Pain 5+ lists `Feel No Pain 5+`), so tools can apply it |
| `leader.canLead` | Units this character can join |
| `source` | Where the numbers were checked, and the app data version |

## The rules catalogue (data/rules.json)

Each universal rule has an `id` (never changes), a `name`, a `pattern` saying how it's written on datasheets (`{n}` for
a number or dice, `{k}` for a keyword: `Feel No Pain {n}+`, `Anti-{k} {n}+`), `appliesTo` (`unit` or `weapon`),
`param` (`number`, `roll`, `keyword+roll` or none), a **paraphrased** `summary`, an `example`, and `sim`: whether the
simulator applies it (`yes`, `partial`, `not yet`). Rules added on the Rules page are recorded on units straight away;
the simulator applies a rule once its code knows the rule's id.

Applied by the simulator today: Assault, Heavy, Rapid Fire, Torrent, Twin-linked, Lethal Hits, Sustained Hits,
Devastating Wounds, Anti-, Melta, Ignores Cover, Feel No Pain, Stealth, Lone Operative, Fights First, Leader; Blast
and Indirect Fire in part. The Rules page shows the current state.

## Fictional test factions

`test-legion` and `test-horde` are **invented** (names and numbers) and marked `fictional`. They let the
simulator be tested and tried before real factions are typed in. Sample lists for them are in `data/samples/`.
