/**
 * Commentator: turns a game file into booth commentary for the replay projector and the report.
 *
 *   const c = Commentator.create(game, { book })   // book: a Dictionary (optional)
 *   c.frame(i)  -> [{ who: 'caller' | 'analyst' | 'rules', text }]  lines for frame i
 *   c.report()  -> { headline, story: [sentences], awards: [{ title, side, unit, text }] }
 *
 * It's for entertainment, insight and learning the rules, not advice: it says what happened, what
 * the numbers say about it, and (in the rules corner) what a rule or stratagem does. It never tells
 * players what they should have done. Lines are worked out once for the whole game, so the same
 * moment always reads the same and each rule is explained only the first time it comes up.
 *
 * Needs js/commentator/insight.js and voices.js (and js/dictionary.js for the rules corner).
 * Shared by browser and Node (global `Commentator`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const Insight = node ? require('./insight.js') : root.CommentatorInsight;
  const V = node ? require('./voices.js') : root.CommentatorVoices;

  const BIG_HIT = 5; // wounds in one attack event that count as a big hit
  const LONG_CHARGE = 9; // a successful charge roll at least this big gets the odds
  const MAX_CALLS = 6; // play-by-play lines per frame, at most

  const slug = s =>
    String(s || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  const pct = x => Math.round(x * 100);
  const other = s => (s === 'a' ? 'b' : 'a');

  /**
   * Build all commentary for a game.
   * opts: { book: Dictionary (rules corner), rulesCorner: true, seed: string }
   */
  function create(game, opts = {}) {
    const I = Insight.analyse(game);
    const book = opts.book || null;
    const corner = opts.rulesCorner !== false && !!book;
    const seedBase = opts.seed || (game.meta && (game.meta.id || game.meta.title)) || 'game';
    const sides = game.sides || {};

    const fac = s => (sides[s] && sides[s].faction) || (s === 'a' ? 'Side A' : 'Side B');
    /** "Adeptus Custodes" -> "Adeptus Custodes'", "Death Guard" -> "Death Guard's" */
    const poss = name => `${name}${/s$/i.test(name) ? "'" : "'s"}`;
    const det = s => (sides[s] && sides[s].detachment) || null;
    const armyPts = s =>
      (sides[s] && sides[s].list && sides[s].list.points) ||
      Object.values(I.units)
        .filter(u => u.side === s)
        .reduce((t, u) => t + u.pts, 0);
    /** A side's name, sometimes swapped for its nickname. */
    const crowd = (s, seed) => {
      const fl = V.FLAVOUR[slug(fac(s))];
      return fl && V.hash(seed) % 3 === 0 ? V.pick(fl.crowd, seed + 'n') : fac(s);
    };
    const unit = id => I.units[id] || { short: id || 'a unit', side: '', m: 1, w: 1, pts: 0, enhancements: [] };
    const plural = u => u.m > 1;
    const names = (u, t, by) => ({
      u: unit(u).short,
      plural: plural(unit(u)),
      t: t ? unit(t).short : '',
      pluralT: t ? plural(unit(t)) : true,
      by: by ? unit(by).short : '',
      pluralBy: by ? plural(unit(by)) : true,
    });
    const frameTitle = f =>
      f.round ? `round ${f.round}, ${f.turn ? fac(f.turn) + ' ' : ''}${(f.phase || '').toLowerCase()}` : 'deployment';

    const seen = new Set(); // rules-corner topics already explained
    /** A rules-corner line, once per topic per game. */
    function explain(topic, text) {
      if (!corner || !text || seen.has(topic)) return null;
      seen.add(topic);
      return { who: 'rules', text };
    }
    const entryText = e =>
      `${e.name}${e.cp !== undefined ? ` (${e.cp}CP)` : ''}${e.pts !== undefined ? ` (${e.pts} pts)` : ''}: ${e.text}`;

    /** Lines for frame i (called in order, once each). */
    function build(i) {
      const f = game.frames[i],
        F = I.frames[i],
        ev = f.events || [];
      const out = [];
      let n = 0;
      const seed = slot => `${seedBase}:${i}:${slot}:${n++}`;
      const say = (who, bank, values) => {
        const s = seed(bank);
        out.push({ who, text: V.cap(V.fill(V.pick(V.BANK[bank], s), values)) });
      };
      const add = x => x && out.push(x);

      // Opening: who's playing what.
      if (i === 0) {
        const m = game.meta || {};
        say('caller', 'welcome', {
          a: fac('a'),
          b: fac('b'),
          mission: m.mission || 'the mission',
          deploy: m.deployment || 'the table',
        });
        if (det('a') && det('b'))
          say('analyst', 'matchup', {
            a: fac('a'),
            b: fac('b'),
            ptsA: armyPts('a'),
            ptsB: armyPts('b'),
            detA: det('a'),
            detB: det('b'),
          });
        if (book)
          for (const s of ['a', 'b']) {
            const d = det(s) && book.detachment(fac(s), det(s));
            if (d)
              add(explain(`det:${s}:${d.id}`, `${fac(s)} play ${d.name}. ${d.rule.name}: ${d.rule.effect}`));
          }
      }

      // Movement and arrivals.
      const moves = ev.filter(e => e.k === 'move' && e.from && e.to);
      if (moves.length) {
        const dist = e => Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]);
        const top = moves.reduce((a, b) => (dist(b) > dist(a) ? b : a));
        const d = Math.round(dist(top));
        const s = unit(top.u).side;
        if (d >= 3 || moves.length > 2)
          say('caller', moves.length === 1 ? 'moveOne' : 'moveMany', {
            ...names(top.u),
            d,
            n: moves.length,
            n2: moves.length - 1,
            fac: crowd(s, seed('crowd')),
          });
      }
      ev.filter(e => e.k === 'arrive').forEach(e => say('caller', 'arrive', names(e.u)));

      // Charges.
      const charges = ev.filter(e => e.k === 'charge');
      charges.slice(0, 3).forEach(e => {
        const v = { ...names(e.u, e.t), roll: e.roll };
        if (e.ok === false) {
          say('caller', e.roll === 2 ? 'chargeSnake' : 'chargeFail', v);
          if (e.roll && e.roll <= 5 && e.roll > 2) say('analyst', 'failOdds', v);
        } else if (e.roll >= LONG_CHARGE) {
          say('caller', 'chargeLong', v);
          say('analyst', 'odds', { roll: e.roll, pct: pct(Insight.atLeast2d6(e.roll)) });
        } else say('caller', 'chargeOk', v);
      });
      if (charges.length && book) {
        const t = book.find('Charge', { kinds: ['term'] });
        if (t) add(explain(`entry:${t.id}`, entryText(t)));
      }
      if (charges.some(e => e.hi) && book) {
        const t = book.find('Heroic Intervention', { kinds: ['core-stratagem'] });
        if (t) add(explain(`entry:${t.id}`, entryText(t)));
      }

      // Shooting and fighting: the biggest moments, then the rest summed up.
      const attacks = ev.filter(e => e.k === 'shoot' || e.k === 'fight').sort((a, b) => (b.dmg || 0) - (a.dmg || 0));
      attacks.slice(0, 2).forEach(e => {
        const d = e.dmg || 0;
        const kind = e.k === 'shoot' ? 'shoot' : 'fight';
        // dmg missing means "not recorded", not "no damage".
        if (e.dmg === undefined) return say('caller', kind + 'Plain', names(e.u, e.t));
        if (!d && attacks.length > 2) return;
        say('caller', kind + (d >= BIG_HIT ? 'Big' : d ? 'Small' : 'None'), { ...names(e.u, e.t), n: d });
        const b = I.records.bestHit;
        if (b && b.i === i && b.u === e.u && b.t === e.t && d >= BIG_HIT && i > 1) say('analyst', 'biggest', {});
        const enh = unit(e.u).enhancements[0];
        if (enh && d && book) {
          const x = book.find(enh, { faction: fac(unit(e.u).side), kinds: ['enhancement'] });
          if (x) add(explain(`entry:${x.id}`, `Enhancement on ${unit(e.u).short}. ${entryText(x)}`));
        }
      });
      const rest = attacks.slice(2).reduce((t, e) => t + (e.dmg || 0), 0);
      if (rest) say('caller', 'others', { n: rest });

      // Stratagems and abilities, with the rules corner.
      ev.filter(e => e.k === 'strat' || e.k === 'ability').forEach(e => {
        const s = e.side || unit(e.u).side;
        if (e.k === 'strat')
          say('caller', 'strat', {
            fac: fac(s),
            name: e.name,
            cp: e.cp ? `${e.cp}CP` : 'CP',
            cpx: e.cp ? ` (${e.cp}CP)` : '',
          });
        else say('caller', 'ability', { ...names(e.u), name: e.name || 'an ability' });
        const x = book && e.name && book.find(e.name, { faction: fac(s), detachment: det(s) });
        if (x) add(explain(`entry:${x.id}`, entryText(x)));
      });
      ev.filter(e => e.k === 'explode').forEach(e => {
        say('caller', 'explode', names(e.u));
        const x = book && book.find('Deadly Demise', { kinds: ['rule'] });
        if (x) add(explain(`entry:${x.id}`, entryText(x)));
      });
      ev.filter(e => e.k === 'leave').forEach(e => say('caller', 'leave', names(e.u)));

      // Units destroyed, with what it means.
      F.killed.forEach(k => {
        const v = unit(k.u);
        say('caller', k.by ? 'killBy' : 'kill', names(k.u, null, k.by));
        const fb = I.records.firstBlood;
        if (fb && fb.i === i && fb.u === k.u) say('analyst', 'firstBlood', { fac: fac(other(v.side)) });
        if (I.records.warlords.some(w => w.i === i && w.u === k.u)) {
          say('analyst', 'warlord', { fac2: fac(v.side), fac2s: poss(fac(v.side)) });
          if (book) {
            const t = book.find('Warlord', { kinds: ['term'] });
            if (t) add(explain(`entry:${t.id}`, entryText(t)));
          }
        }
        const total = armyPts(v.side);
        if (v.pts >= 100 && total) say('analyst', 'pts', { pts: v.pts, pct: pct(v.pts / total), fac2: fac(v.side), fac2s: poss(fac(v.side)) });
      });

      // Somebody hanging on by a thread.
      const hanging = Object.keys(F.taken)
        .map(id => ({ id, u: unit(id), now: (f.units[id] || {}).w }))
        .filter(x => x.now > 0 && x.u.w >= 6 && x.now <= x.u.w * 0.25)
        .sort((a, b) => a.now - b.now)[0];
      if (hanging) say('caller', 'hanging', { ...names(hanging.id), w: hanging.now, s: hanging.now === 1 ? '' : 's' });

      // Score and objectives.
      const roundEnd = I.rounds.find(r => r.last === i);
      const gains = ['a', 'b'].filter((s, k) => F.vpDelta[k] > 0);
      gains.forEach(s =>
        say('analyst', 'scoreGain', {
          fac: fac(s),
          n: F.vpDelta[s === 'a' ? 0 : 1],
          a: fac('a'),
          b: fac('b'),
          va: F.vp[0],
          vb: F.vp[1],
        }),
      );
      if (F.leadChanged) say('analyst', 'leadChange', { fac: fac(F.leader) });
      const flip = ['a', 'b'].find(s => F.objDelta[s] > 0);
      if (flip && i > 0)
        say('analyst', 'objectives', {
          fac: fac(flip),
          fac2: fac(other(flip)),
          n: F.obj[flip],
          m: F.obj[other(flip)],
          all: (f.obj || []).length,
        });
      if (F.killed.length && !roundEnd) {
        const t = I.totals[i].ptsDestroyed;
        say('analyst', 'tally', { fac: fac('a'), fac2: fac('b'), pa: t.a, pb: t.b });
      }

      // End of a battle round: the wrap-up.
      if (roundEnd) {
        const t = I.totals[i].ptsDestroyed;
        say('analyst', 'roundEnd', {
          r: roundEnd.round,
          a: fac('a'),
          b: fac('b'),
          va: F.vp[0],
          vb: F.vp[1],
          pa: t.a,
          pb: t.b,
        });
        const dealt = {};
        I.frames.filter(x => x.round === roundEnd.round).forEach(x => {
          for (const [id, d] of Object.entries(x.dealt)) dealt[id] = (dealt[id] || 0) + d;
        });
        const star = Object.entries(dealt).sort((a, b) => b[1] - a[1])[0];
        if (star && star[1] >= BIG_HIT) say('analyst', 'roundStar', { u: unit(star[0]).short, n: star[1], r: roundEnd.round });
      }

      if (!out.length) say('caller', 'quiet', {});
      // Keep the play-by-play short; analyst and rules lines always stay.
      let calls = 0;
      return out.filter(x => x.who !== 'caller' || ++calls <= MAX_CALLS);
    }

    const all = (game.frames || []).map((_, i) => build(i));

    /** The match report: headline, a short story of the game and awards. */
    function report() {
      const R = I.records,
        fin = R.final;
      const w = R.winner;
      let trailed = 0;
      if (w) {
        const k = w === 'a' ? 0 : 1;
        I.frames.forEach(x => (trailed = Math.max(trailed, x.vp[1 - k] - x.vp[k])));
      }
      const headline = w
        ? `${fac(w)} win ${Math.max(...fin)}–${Math.min(...fin)}${trailed ? `, back from ${trailed} down` : ''}`
        : `All square at ${fin[0]}–${fin[1]}`;
      const story = [];
      const m = game.meta || {};
      story.push(
        `${fac('a')}${det('a') ? ` (${det('a')})` : ''} met ${fac('b')}${det('b') ? ` (${det('b')})` : ''}${m.deployment ? ` on ${m.deployment}` : ''}${m.mission ? `, playing ${m.mission}` : ''}.`,
      );
      if (R.firstBlood) {
        const v = unit(R.firstBlood.u);
        story.push(`First blood went to ${fac(other(v.side))} in ${frameTitle(game.frames[R.firstBlood.i])}, when ${v.short} fell.`);
      }
      if (R.turning) {
        const f = game.frames[R.turning.i];
        story.push(`The game swung in ${frameTitle(f)}: a ${R.turning.swing}-point swing to ${fac(w)}.`);
      }
      R.warlords.forEach(x => story.push(`${fac(unit(x.u).side)} lost their warlord, ${unit(x.u).short}, in round ${game.frames[x.i].round}.`));
      const last = I.totals[I.totals.length - 1] || { ptsDestroyed: { a: 0, b: 0 } };
      story.push(`Points destroyed: ${fac('a')} ${last.ptsDestroyed.a}, ${fac('b')} ${last.ptsDestroyed.b}. Final score ${fin[0]}–${fin[1]}.`);

      const awards = [];
      const killPts = {};
      I.frames.forEach(x => x.killed.forEach(k => k.by && (killPts[k.by] = (killPts[k.by] || 0) + unit(k.u).pts)));
      const dealt = (last && last.dealt) || {};
      const ids = Object.keys(I.units);
      const mvp = ids
        .map(id => ({ id, score: (dealt[id] || 0) + (killPts[id] || 0) / 20 }))
        .sort((a, b) => b.score - a.score)[0];
      if (mvp && mvp.score > 0)
        awards.push({
          title: 'Player of the match',
          side: unit(mvp.id).side,
          unit: mvp.id,
          text: `${unit(mvp.id).short}: ${[dealt[mvp.id] ? `${dealt[mvp.id]} wounds dealt` : '', killPts[mvp.id] ? `${killPts[mvp.id]} points destroyed` : ''].filter(Boolean).join(', ')}.`,
        });
      if (R.bestHit)
        awards.push({
          title: 'Hardest hit',
          side: unit(R.bestHit.u).side,
          unit: R.bestHit.u,
          text: `${unit(R.bestHit.u).short} put ${R.bestHit.dmg} wounds into ${unit(R.bestHit.t).short} in ${frameTitle(game.frames[R.bestHit.i])}.`,
        });
      if (R.longCharge && R.longCharge.roll >= 7)
        awards.push({
          title: 'Longest charge',
          side: unit(R.longCharge.u).side,
          unit: R.longCharge.u,
          text: `${unit(R.longCharge.u).short} rolled ${R.longCharge.roll} to reach ${unit(R.longCharge.t).short}: a ${pct(Insight.atLeast2d6(R.longCharge.roll))}% roll.`,
        });
      if (R.worstCharge)
        awards.push({
          title: 'Dice of the day (the wrong kind)',
          side: unit(R.worstCharge.u).side,
          unit: R.worstCharge.u,
          text: `${unit(R.worstCharge.u).short} rolled ${R.worstCharge.roll} for a charge. ${pct(1 - Insight.atLeast2d6(R.worstCharge.roll + 1))}% of rolls are that low or lower.`,
        });
      const lastF = game.frames[game.frames.length - 1];
      const tough = ids
        .map(id => ({ id, u: unit(id), now: lastF && lastF.units[id] ? lastF.units[id].w : 0 }))
        .filter(x => x.now > 0 && x.u.w >= 6 && x.now <= x.u.w * 0.34)
        .sort((a, b) => a.now / a.u.w - b.now / b.u.w)[0];
      if (tough)
        awards.push({
          title: 'Still standing',
          side: tough.u.side,
          unit: tough.id,
          text: `${tough.u.short} finished on ${tough.now} of ${tough.u.w} wounds.`,
        });
      return { headline, story, awards, explained: [...seen] };
    }

    return { frame: i => all[i] || [], report, insight: I };
  }

  const api = { create };
  if (node) module.exports = api;
  else root.Commentator = api;
})(this);
