/**
 * Commentator voices: the phrase banks and faction flavour the commentators speak with.
 *
 * Two characters share the booth (both made up for this project):
 *  - caller:  Rex Varga, play-by-play: what just happened, with energy
 *  - analyst: Mina Holt, analysis: what it means (odds, totals, swings), calmer
 * Mina also hosts the rules corner (who: 'rules'): what a rule or stratagem does.
 *
 * All lines are our own writing. Templates use {placeholders}; fill(template, values) fills them.
 * pick(bank, seed) chooses a line with a seeded hash, so the same moment always reads the same.
 *
 * Shared by browser and Node (global `CommentatorVoices`).
 */
(function (root) {
  'use strict';

  const SPEAKERS = {
    caller: { name: 'Rex Varga', short: 'Rex', initials: 'RV', label: 'Play-by-play' },
    analyst: { name: 'Mina Holt', short: 'Mina', initials: 'MH', label: 'Analysis' },
    rules: { name: 'Mina Holt', short: 'Rules', initials: 'MH', label: 'Rules corner' },
  };

  /** Small, stable string hash (FNV-1a), for seeded choices. */
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /** Pick one template from a bank, the same one every time for the same seed. */
  const pick = (bank, seed) => bank[hash(String(seed)) % bank.length];

  /**
   * Replace {name} with values.name; unknown placeholders are left empty.
   * Verb agreement: {v:plural|singular} follows values.plural (the unit {u}); {vt:…} follows
   * values.pluralT (the target {t}); {vb:…} follows values.pluralBy (the killer {by}).
   */
  const fill = (t, v) =>
    t
      .replace(/\{(v|vt|vb):([^|}]*)\|([^}]*)\}/g, (_, w, many, one) => {
        const p = { v: v.plural, vt: v.pluralT, vb: v.pluralBy }[w];
        return p === false ? one : many;
      })
      .replace(/\{(\w+)\}/g, (_, k) => (v[k] === undefined ? '' : String(v[k])));

  /** Capitalise the first letter. */
  const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

  /** How each army gets described, for variety. Original nicknames, no official text. */
  const FLAVOUR = {
    'death-guard': { crowd: ['the plague-bearers', 'the rotting legion', 'the slow tide of rust'], mood: 'grinding' },
    'emperors-children': { crowd: ['the perfectionists', 'the duellists in violet', 'the thrill-seekers'], mood: 'flashy' },
    'adeptus-custodes': { crowd: ['the golden wall', 'the gilded guard', 'the Emperor’s bodyguard'], mood: 'precise' },
    default: { crowd: ['{fac}'], mood: 'steady' },
  };

  const BANK = {
    welcome: [
      'Welcome in! {a} against {b} on {deploy}, and the mission is {mission}.',
      'Lights up on the table: {a} versus {b}. {mission} is the job today.',
      "It's {a} and {b}, {deploy}, playing {mission}. Let's get into it.",
    ],
    matchup: [
      '{a} bring {ptsA} points of {detA}; {b} answer with {ptsB} points of {detB}.',
      'Lists in: {detA} for {a}, {detB} for {b}. Plenty to watch for.',
    ],
    moveOne: ['{u} on the move: {d}" up the table.', '{u} {v:stride|strides} {d}" forward.', '{u} {v:reposition|repositions}, {d}" of ground covered.'],
    moveMany: [
      '{n} units on the move for {fac}, led by {u} going {d}".',
      'Big movement phase from {fac}: {n} units shift, {u} furthest at {d}".',
      '{fac} reshape the line. {u} {v:go|goes} {d}" and {n2} others follow.',
    ],
    arrive: ['And here {v:come|comes} {u}, straight out of reserve!', '{u} {v:drop|drops} in from reserve. Surprise!', 'Reinforcements: {u} {v:arrive|arrives}.'],
    shootBig: [
      '{u} {v:light|lights} up {t}: {n} wounds!',
      'What a volley from {u}, {n} wounds into {t}.',
      '{u} {v:unload|unloads} on {t}. {n} wounds go through!',
    ],
    shootSmall: ['{u} {v:shoot|shoots} {t} for {n}.', '{u} {v:chip|chips} {n} off {t}.', '{u} {v:put|puts} {n} into {t}.'],
    shootNone: ['{u} {v:fire|fires} at {t}, but nothing gets through.', '{t} {vt:shrug|shrugs} off everything {u} {v:throw|throws} at {vt:them|it}.'],
    shootPlain: ['{u} {v:open|opens} fire on {t}.', '{u} {v:shoot|shoots} at {t}.', '{t} {vt:come|comes} under fire from {u}.'],
    fightPlain: ['{u} and {t} clash in close combat.', '{u} {v:pile|piles} into {t}.', 'Blades out: {u} against {t}.'],
    fightBig: ['{u} {v:carve|carves} into {t}: {n} wounds!', 'Brutal in close: {u} {v:deal|deals} {n} to {t}.', '{u} {v:tear|tears} through {t} for {n}.'],
    fightSmall: ['{u} {v:trade|trades} blows with {t}, {n} wounds.', '{u} {v:land|lands} {n} on {t}.'],
    fightNone: ['{u} {v:swing|swings} at {t} and {v:come|comes} away with nothing.', '{t} {vt:weather|weathers} the storm from {u}.'],
    others: ['Elsewhere {n} more wounds go in.', 'Around the table another {n} wounds land.'],
    kill: ['{u} {v:are|is} wiped off the table!', "That's it for {u}.", '{u} {v:are|is} gone!', 'And {u} {v:are|is} destroyed!'],
    killBy: ['{by} {vb:finish|finishes} off {u}!', '{u} {v:fall|falls} to {by}!', '{by} {vb:wipe|wipes} out {u}!'],
    chargeOk: ['{u} {v:crash|crashes} into {t}!', '{u} {v:make|makes} the charge into {t}.', 'In {v:they go|it goes}: {u} {v:hit|hits} {t}.'],
    chargeLong: [
      '{u} {v:need|needs} a big roll and {v:get|gets} it: {roll} to reach {t}!',
      'Huge charge! {u} {v:roll|rolls} {roll} and {v:slam|slams} into {t}.',
    ],
    chargeFail: ['{u} {v:come|comes} up short on a {roll}.', 'No! {u} {v:roll|rolls} {roll} and {v:stall|stalls}.', 'A {roll} for {u}: the charge fails.'],
    chargeSnake: ['Double ones for {u}! Nowhere near.', 'Snake eyes. {u} {v:go|goes} nowhere.'],
    strat: ['{fac} spend {cp} on {name}.', 'Stratagem from {fac}: {name}{cpx}.', '{name} from {fac}{cpx}!'],
    ability: ['{u} {v:use|uses} {name}.', '{name} from {u}!'],
    explode: ['{u} {v:go|goes} up in a fireball!', 'Boom: {u} {v:explode|explodes}!'],
    leave: ['{u} {v:leave|leaves} the battlefield.'],
    hanging: ['{u} {v:are|is} hanging on with {w} wound{s} left.', 'Somehow {u} {v:survive|survives}, on {w} wound{s}.'],
    // Analyst
    odds: [
      'For the record, that was about a {pct}% roll.',
      'Only a {pct}% shot at a {roll} or better on two dice.',
      'The dice gods smile: {pct}% odds on that one.',
    ],
    failOdds: [
      'Hard luck: they needed more than {roll}, and most rolls would have done it.',
      'Charges are never certain. A {roll} on two dice happens more often than you think.',
    ],
    firstBlood: ['First blood to {fac}.', 'And that is first blood, {fac} draw it.'],
    warlord: ['The warlord is down. That will hurt {fac2}.', "{fac2s} warlord falls. Big moment."],
    pts: [
      "That's {pts} points off the table, {pct}% of {fac2s} army.",
      '{pts} points gone in one go: {pct}% of what {fac2} brought.',
    ],
    tally: ['Points destroyed so far: {fac} {pa}, {fac2} {pb}.', 'Running tally of points destroyed: {fac} {pa}, {fac2} {pb}.'],
    biggest: ['Biggest single hit of the game so far.', "That's the hardest hit we've seen today."],
    score: ['Score: {a} {va}, {b} {vb}.', '{a} {va}, {b} {vb} on the board.'],
    scoreGain: [
      '{fac} bank {n} points: {va} to {vb}.',
      '{n} more for {fac}. {a} {va}, {b} {vb}.',
      '{fac} score {n}. Board reads {va}–{vb}.',
    ],
    leadChange: ['{fac} take the lead!', 'Lead change! {fac} are in front.', 'And {fac} edge ahead!'],
    objectives: [
      '{fac} now hold {n} of {all} objectives.',
      'Objective count: {fac} {n}, {fac2} {m}.',
      '{fac} flip one: {n} objectives to {m}.',
    ],
    roundEnd: [
      'End of round {r}. {a} {va}, {b} {vb}; points destroyed {pa} to {pb}.',
      'Round {r} in the books: {va}–{vb} on score, {pa}–{pb} in points destroyed.',
    ],
    roundStar: ['Standout of the round: {u}, {n} wounds dealt.', 'Round {r} belonged to {u}: {n} wounds.'],
    quiet: ['A quieter moment.', 'Pieces settle; both players think.', 'Little to report here.'],
  };

  const api = { SPEAKERS, BANK, FLAVOUR, hash, pick, fill, cap };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CommentatorVoices = api;
})(this);
