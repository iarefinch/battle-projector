# Datasheet format

The datasheet library holds the numbers the simulator (and later the unit cards) need: characteristics, weapon
profiles and abilities. It is **typed in by hand** from sources we own, and every rule is **paraphrased, never
copied** ([content rules](content-rules.md)).

```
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
 "weapons": [
  { "name": "Carbine", "type": "ranged", "range": 24, "A": 2, "skill": 3, "S": 4, "AP": 0, "D": 1, "keywords": [] },
  { "name": "Shock maul", "type": "melee", "range": 0, "A": 3, "skill": 3, "S": 6, "AP": -1, "D": 2, "keywords": [] }
 ],
 "wargear": [],
 "abilities": [
  { "name": "Hold the Line", "summary": "In our own words: what it does in play.", "effects": [] }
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
| `profiles` | One per model type: `M` (inches), `T`, `Sv` (3 for 3+), `W`, `Ld`, `OC`, optional `inv` (invulnerable save, 4 for 4+) and `fnp` (Feel No Pain, 5 for 5+). `name` must match the model rows in exports (`Warden Sergeant`); the first profile is used when none matches |
| `weapons` | `type` `ranged` or `melee`; `range` in inches (0 for melee); `A` and `D` a number or dice (`D6`, `D3+1`, `2D6`); `skill` is BS or WS (3 for 3+); `S`; `AP` 0 or negative; `keywords` as on the profile |
| `wargear` | Names of non-weapon wargear in exports (`Icon of Despair`), so they aren't reported as unknown |
| `abilities` | `name`, `summary` (**paraphrased**), and optional machine-readable `effects` |
| `leader.canLead` | Units this character can join |
| `source` | Where the numbers were checked, and the app data version |

### Weapon keywords the simulator understands

Lethal Hits, Sustained Hits N, Devastating Wounds, Twin-linked, Torrent, Blast, Rapid Fire N, Heavy, Melta N,
Anti-*keyword* N+, Pistol, Assault, Indirect Fire, Ignores Cover. Others are kept and listed by the checker
as ignored.

### Effects

Effects are how abilities, stratagems and auras become something tools can apply. Today the simulator reads:

| Effect | Meaning |
| --- | --- |
| `{ "type": "fnp", "value": 5 }` | The unit ignores a wound on 5+ |

More will be added with the unit cards (stat changes such as `{ "type": "stat", "stat": "T", "change": 1 }`,
re-rolls, and what they apply to).

## Fictional test factions

`test-legion` and `test-horde` are **invented** (names and numbers) and marked `fictional`. They let the
simulator be tested and tried before real factions are typed in. Sample lists for them are in `data/samples/`.
