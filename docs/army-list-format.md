# Army list format

An army list is read once from an export and stored as the object below, in a game file under
`sides.a.list` / `sides.b.list` and anywhere else that needs a list (simulator, datasheets, coach).
Every importer produces this same shape, so nothing downstream cares where the list came from.

| Source | Reader | Status |
| --- | --- | --- |
| Warhammer 40,000 app (Share → copy text) | [`js/list-gwapp.js`](../js/list-gwapp.js) | Done |
| New Recruit, web page (.html) | [`js/import/roster-html.js`](../js/import/roster-html.js) | Done |
| New Recruit, JSON | [`js/import/roster-json.js`](../js/import/roster-json.js) | Done |
| New Recruit, text (WTC full and compact) | [`js/import/roster-text.js`](../js/import/roster-text.js) | Done |

[`js/import/list-reader.js`](../js/import/list-reader.js) works out which one a text is. Every page and `tools/parse-list.js` use it.

## Reading a 40k app export

In the viewer: Import / export → Army lists → paste → Read list → attach to a side.
From the command line: `node tools/parse-list.js list.txt --summary` (or without `--summary` for the JSON).

What the reader understands, from top to bottom of an export:

| Export line | Read as |
| --- | --- |
| `El Grande Americano (1'505 Points)` | `name`, `points` (thousands separators `'`, `’` or `,` are fine) |
| `Death Guard` | `faction` |
| `Virulent Vectorium (3 Detachment Points)` | an entry in `detachments` (an export can hold several) |
| `Take and Hold` | `forceDisposition` |
| `Strike Force (2'000 Points)` | `battleSize` (Combat Patrol, Incursion, Strike Force or Onslaught) |
| `ATTACHED UNITS`, `CHARACTERS`, `BATTLELINE`, `OTHER DATASHEETS`… | each unit's `section` |
| `Attached unit 2` | `group: 2` on the units that follow, until the next group or section |
| `Plague Marines (125 Points)` | a unit |
| `• Attached as: Bodyguard (Battleline)` | `attached: { role: "bodyguard", note: "Battleline" }` |
| `• Warlord` | `warlord: true` |
| `• Enhancements: Daemon Weapon of Nurgle` | `enhancements` |
| `• 6x Plague Marine` followed by `◦` lines | a model row in `models`, with its `wargear` |
| `• 1x Manreaper` with no `◦` lines after it | `wargear` on a single-model unit |
| `◦ 1x Icon of Despair (Aura)` | `{ count: 1, name: "Icon of Despair", note: "Aura" }` |
| `Exported with App Version: v2.9.0 (7), Data Version: v1'008` | `app` (also marks the end of one list) |

Several exports pasted back to back are read as separate lists. Indentation stripped by a chat app is fine:
`◦` always means a model's wargear.

The reader adds `warnings` (shown when pasting, not saved in game files) when unit points don't add up to the
list total, the list is over its battle size, a header line isn't recognised, or the export looks cut off.

## The list object

```json
{
 "source": "40k-app",
 "name": "El Grande Americano",
 "points": 1505,
 "faction": "Death Guard",
 "detachments": [{ "name": "Virulent Vectorium", "points": 3 }],
 "forceDisposition": "Take and Hold",
 "battleSize": { "name": "Strike Force", "points": 2000 },
 "app": { "version": "v2.9.0", "data": "v1'008" },
 "units": [
  {
   "name": "Plague Marines",
   "points": 125,
   "section": "ATTACHED UNITS",
   "group": 2,
   "attached": { "role": "bodyguard", "note": "Battleline" },
   "warlord": false,
   "enhancements": [],
   "modelCount": 7,
   "models": [
    { "count": 1, "name": "Plague Champion", "wargear": [{ "count": 1, "name": "Plasma gun" }, { "count": 1, "name": "Power fist" }] },
    { "count": 6, "name": "Plague Marine", "wargear": [{ "count": 1, "name": "Icon of Despair", "note": "Aura" }] }
   ],
   "wargear": []
  }
 ]
}
```

| Unit key | Meaning |
| --- | --- |
| `name`, `points` | As in the export |
| `section` | The export heading the unit sits under |
| `group` | Attached unit number, or `null` for units fielded on their own |
| `attached` | `{ role: "leader" \| "bodyguard", note }`, or `null` |
| `warlord`, `enhancements` | As in the export |
| `models` | Model rows: `{ count, name, wargear: [{ count, name, note? }] }`; empty for single-model units |
| `wargear` | Wargear of a single-model unit; empty when the unit has model rows |
| `modelCount` | Total models (1 for a single-model unit) |

`ListGWApp.fielded(list)` returns the units as they go on the table: each attached group becomes one entry
named leader first (`Lord of Contagion + Deathshroud Terminators`, 425 points).

Datasheet stats (Move, Toughness, weapons) are not in the export; they come from the army's datasheets.

## Saved lists

Each army keeps its lists in `data/armies/<army>/lists/<id>.json`: the list object above plus `id` (the file
name), optional `notes`, and `source: "builder"` for lists built on the Armies page. Units built there also carry
`build: { size, options: [{ n, choice }] }` (the size and options picked), so they reopen as they were.

On the Armies page → Lists, every list is checked against the army's datasheets and rules
([js/list-check.js](../js/list-check.js)): points for each unit size (enhancement points count in the unit, as in
the app), model counts, wargear known to the datasheet and option limits, enhancements (Characters only, once
each, from the chosen detachment), one warlord, leaders joining units they can lead, and the battle size. These
are advice: a list that breaks one is still shown. In editor mode lists can be imported from the app, built from
the datasheets ([js/list-build.js](../js/list-build.js), [js/list-builder.js](../js/list-builder.js)), edited,
downloaded and deleted. `node tools/armies.js --notes` shows the same checks.

Optional `choices` records picks made for army rules, e.g. `{ "Nurgle's Gift (Aura)": "Rattlejoint Ague" }`;
the simulator uses the first option when there is none.

Units are shown Supreme Commander first, then the Warlord, characters leading a unit, characters on their own,
Battleline, transports, vehicles and monsters, then the rest ([js/list-order.js](../js/list-order.js)). "Rearrange
units" lets a player move them (↑/↓ or dragging); that order is kept per list in their browser, and "Default order"
goes back.
