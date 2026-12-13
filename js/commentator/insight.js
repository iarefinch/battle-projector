/**
 * Commentator insight: the numbers behind the commentary, worked out from a game file.
 *
 * analyse(game) walks the frames once and returns, for every frame, what changed (damage taken,
 * units destroyed, score and objectives) plus running totals (damage dealt, points destroyed,
 * firsts and records). It only reads the game; it never changes it.
 *
 * Shared by browser and Node (global `CommentatorInsight`).
 */
(function (root) {
  'use strict';

  const SIDES = ['a', 'b'];

  /** Chance (0–1) of rolling at least n on 2D6. */
  function atLeast2d6(n) {
    if (n <= 2) return 1;
    if (n > 12) return 0;
    let ways = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= n) ways++;
    return ways / 36;
  }

  /**
   * A name that reads well in a sentence:
   *  "Lord of Contagion + 6 Deathshroud" -> "Lord of Contagion's Deathshroud"
   *  "7 Plague Marines + Putrifier" -> "Plague Marines";  "10 Poxwalkers" -> "Poxwalkers"
   *  "Lord Exultant + Infractors (A)" -> "Lord Exultant's Infractors A";  "Allarus (home side)" -> "Allarus"
   */
  function shortName(name) {
    let s = String(name || '').trim();
    const tag = s.match(/\s*\(([^)]*)\)\s*$/);
    if (tag) s = s.slice(0, tag.index).trim();
    const suffix = tag && tag[1].length <= 2 ? ' ' + tag[1] : '';
    const noCount = x => x.replace(/^\d+\s+/, '').trim();
    if (!s.includes(' + ')) return noCount(s) + suffix;
    const [lead, rest] = s.split(' + ').map(x => x.trim());
    if (/^\d/.test(lead)) return noCount(lead) + suffix; // the squad comes first
    const owner = `${lead}${/s$/i.test(lead) ? "'" : "'s"}`;
    return `${owner} ${noCount(rest)}${suffix}`;
  }

  /** Facts about each unit from the game and its army lists: warlord, enhancements, points. */
  function unitFacts(game) {
    const out = {};
    for (const u of game.units || []) {
      const list = game.sides && game.sides[u.side] && game.sides[u.side].list;
      const entries = ((list && list.units) || []).filter((_, i) => (u.list || []).includes(i));
      out[u.id] = {
        id: u.id,
        side: u.side,
        name: u.name,
        short: shortName(u.name),
        label: u.label || u.id,
        pts: u.pts || entries.reduce((t, e) => t + (e.points || 0), 0),
        w: u.w || 1,
        m: u.m || 1,
        warlord: entries.some(e => e.warlord),
        enhancements: entries.flatMap(e => e.enhancements || []),
      };
    }
    return out;
  }

  const count = (obj, side) => (obj || []).filter(x => x === side).length;

  /**
   * Walk the game. Returns { units, frames, totals, rounds, records }:
   *  frames[i]: { i, round, turn, phase, vp, vpDelta, obj: {a,b}, objDelta, taken: {id: wounds},
   *               killed: [{u, by}], dealt: {id: wounds}, leader: 'a'|'b'|'' , leadChanged }
   *  totals[i]: running { dealt: {id}, ptsDestroyed: {a,b} (points each side destroyed), lost: {a,b} }
   *  rounds: [{ round, last (frame index), vp, ptsDestroyed }]
   *  records: firsts and bests found over the whole game (frame indexes included)
   */
  function analyse(game) {
    const units = unitFacts(game);
    const frames = [],
      totals = [];
    const dealt = {},
      ptsDestroyed = { a: 0, b: 0 },
      lost = { a: 0, b: 0 },
      dead = new Set();
    const records = { firstBlood: null, warlords: [], bestHit: null, longCharge: null, worstCharge: null };
    let leader = '';

    (game.frames || []).forEach((f, i) => {
      const pv = i ? game.frames[i - 1] : null;
      const vp = f.vp || [0, 0];
      const pvp = pv ? pv.vp || [0, 0] : [0, 0];
      const taken = {};
      for (const id of Object.keys(f.units || {})) {
        const now = f.units[id],
          was = pv && pv.units && pv.units[id];
        if (was && now && was.w > now.w) taken[id] = was.w - Math.max(0, now.w);
      }
      const here = {};
      const killed = [];
      (f.events || []).forEach((e, j) => {
        if ((e.k === 'shoot' || e.k === 'fight') && e.dmg) {
          here[e.u] = (here[e.u] || 0) + e.dmg;
          dealt[e.u] = (dealt[e.u] || 0) + e.dmg;
          if (!records.bestHit || e.dmg > records.bestHit.dmg) records.bestHit = { i, j, u: e.u, t: e.t, dmg: e.dmg };
        }
        if (e.k === 'charge' && e.roll) {
          if (e.ok !== false && (!records.longCharge || e.roll > records.longCharge.roll))
            records.longCharge = { i, j, u: e.u, t: e.t, roll: e.roll };
          if (e.ok === false && (!records.worstCharge || e.roll < records.worstCharge.roll))
            records.worstCharge = { i, j, u: e.u, t: e.t, roll: e.roll };
        }
        if (e.k === 'kill' && units[e.u] && !dead.has(e.u)) {
          dead.add(e.u);
          const v = units[e.u];
          const other = v.side === 'a' ? 'b' : 'a';
          ptsDestroyed[other] += v.pts;
          lost[v.side]++;
          killed.push({ u: e.u, by: e.by || null });
          if (!records.firstBlood) records.firstBlood = { i, u: e.u, by: e.by || null };
          if (v.warlord) records.warlords.push({ i, u: e.u, by: e.by || null });
        }
      });
      const obj = { a: count(f.obj, 'a'), b: count(f.obj, 'b') };
      const pobj = pv ? { a: count(pv.obj, 'a'), b: count(pv.obj, 'b') } : { a: 0, b: 0 };
      const now = vp[0] > vp[1] ? 'a' : vp[1] > vp[0] ? 'b' : '';
      const leadChanged = !!(now && leader && now !== leader);
      if (now) leader = now;
      frames.push({
        i,
        round: f.round,
        turn: f.turn,
        phase: f.phase,
        vp,
        vpDelta: [vp[0] - pvp[0], vp[1] - pvp[1]],
        obj,
        objDelta: { a: obj.a - pobj.a, b: obj.b - pobj.b },
        taken,
        killed,
        dealt: here,
        leader: now,
        leadChanged,
      });
      totals.push({ dealt: { ...dealt }, ptsDestroyed: { ...ptsDestroyed }, lost: { ...lost } });
    });

    const rounds = [...new Set(frames.map(f => f.round))]
      .filter(r => r > 0)
      .map(r => {
        const last = frames.filter(f => f.round === r).pop().i;
        return { round: r, last, vp: frames[last].vp, ptsDestroyed: totals[last].ptsDestroyed };
      });

    // Turning point: the frame with the biggest score swing towards the eventual winner.
    const fin = frames.length ? frames[frames.length - 1].vp : [0, 0];
    const winner = fin[0] > fin[1] ? 'a' : fin[1] > fin[0] ? 'b' : '';
    let turning = null;
    if (winner) {
      const w = winner === 'a' ? 0 : 1;
      for (const f of frames) {
        const swing = f.vpDelta[w] - f.vpDelta[1 - w];
        if (swing > 0 && (!turning || swing > turning.swing)) turning = { i: f.i, swing };
      }
    }
    Object.assign(records, { winner, final: fin, turning });
    return { units, frames, totals, rounds, records, sides: SIDES };
  }

  const api = { analyse, atLeast2d6, shortName, unitFacts };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CommentatorInsight = api;
})(this);
