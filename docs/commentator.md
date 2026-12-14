# Commentator

Booth commentary for the replay projector and the Report tab. It's for entertainment, insight and learning
the rules: it says what happened, what the numbers say about it, and what a rule does. It is **not** a coach:
it never says what a player should have done (a test checks this).

## Voices

| Speaker | Job | Example |
| --- | --- | --- |
| Play-by-play (Rex) | What just happened, with energy | "Huge charge! Keeper of Secrets rolls 10 and slams into Typhus' Poxwalkers." |
| Analysis (Mina) | What it means: odds, points, score, objectives, round wrap-ups | "Only a 17% shot at a 10 or better on two dice." |
| Rules corner (Mina) | What a stratagem, rule, enhancement or term does, from the [rules data](rules-data.md), once per game | "Disgustingly Resilient (2CP): Attacks allocated to it: -1 Damage." |

Two made-up characters share the booth: **Rex Varga** calls the action and **Mina Holt** does the analysis and
hosts the rules corner. In the viewer, the Commentary panel has a toggle for each kind (Action, Analysis, Rules
corner, and the battle report's own hand-written lines), in any mix; the choice is remembered in the browser. While
watching, the feed keeps the newest four lines and fades the older ones; **Full log** shows everything so far. The Report tab opens with the booth's match report: a short
story of the game and awards (player of the match, hardest hit, longest charge, unluckiest roll, still standing).

## Code

| File | What it does |
| --- | --- |
| `js/commentator/insight.js` | Walks the game once: damage, kills, points destroyed, score and objective changes, firsts and records, 2D6 odds |
| `js/commentator/voices.js` | Phrase banks (our own writing), army nicknames, seeded line picking, verb agreement |
| `js/commentator/commentator.js` | `create(game, { book })` → `frame(i)` lines and `report()` |
| `js/commentary.js` | Viewer glue: which kinds of commentary to show, loading the rules for the rules corner |

Lines are worked out once for the whole game and picked with a seeded hash, so the same moment always reads the
same, and each rule is explained only the first time it comes up. Events without a recorded `dmg` are described
without numbers rather than as misses. Works in Node too: `tests/commentator.test.js`.

## Ideas for later

Commentator personalities, more milestone types (objective streaks, comebacks per round), and linking
simulations to say how likely a result was.
