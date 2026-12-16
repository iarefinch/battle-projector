/**
 * Chapter Approved missions in the simulator: each side's primary mission, its secondary missions
 * (a Tactical deck or two Fixed cards), the VP caps and Battle Ready.
 *
 * The cards come from data/missions/<deck>.json: each card in our own words plus scoring lines
 * (docs/simulator.md, "Missions"). A primary's lines say when they score (`command`: end of your
 * Command phase; `turn`: end of your turn; `battle`: end of the battle), in which rounds, and what
 * is checked (`test`). Lines with `sim: false` (actions, operation markers) aren't played.
 *
 *   SimMissions.setup(st, { deck, primary: { a, b }, secondary: { a, b }, battleReady })
 *       primary: card ids; secondary: 'tactical' | 'fixed' (the AI picks two) | [two Fixed card ids]
 *   SimMissions.turnStart(st, side)          what the turn's scoring compares against
 *   SimMissions.onKill(st, unit, by)         a unit destroyed
 *   SimMissions.command(st, side, events)    draw Tactical cards, score Command-phase primary lines
 *   SimMissions.endOfTurn(st, side, events)  score the turn for both sides; discard unplayable cards for CP
 *   SimMissions.endOfBattle(st, events)      end-of-battle lines and Battle Ready
 *   SimMissions.estimate(st, side)           VP the side would score from where units stand now (for the AI)
 *   SimMissions.killWorth(st, side, unit)    VP destroying that enemy unit would add this turn (for the AI)
 *   SimMissions.summary(st)                  { a: { primary, cards: { name: vp } }, b: … } for results
 *
 * Shared by browser, worker and Node (global `SimMissions`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimGeo = node ? require('./geometry.js') : root.SimGeo;
  const SimAreas = node ? require('./areas.js') : root.SimAreas;

  const other = s => (s === 'a' ? 'b' : 'a');
  const alive = u => !u.reserve && u.models.some(m => m.w > 0);
  const isCharacter = (u, m) => m.leader || (u.models.length === 1 && [...(u.kw || [])].some(k => /^character$/i.test(k)));

  // ---------- setup ----------

  function setup(st, opts) {
    const deck = opts.deck;
    const card = id => deck.secondaries.find(c => c.id === id);
    const ms = {
      deck,
      caps: deck.caps,
      battleReady: opts.battleReady !== false,
      prim: { a: null, b: null },
      mode: { a: 'tactical', b: 'tactical' },
      pile: { a: [], b: [] }, // Tactical cards still to draw, shuffled
      active: { a: [], b: [] }, // [{ card, drawn, target?, guards?, beacon? }]
      fixed: { a: [], b: [] },
      swapUsed: { a: false, b: false },
      cardVp: { a: {}, b: {} },
      round: { a: {}, b: {} }, // round -> { primary, secondary } for the per-round caps
      lostLastTurn: { a: 0, b: 0 },
      turn: null,
    };
    for (const s of ['a', 'b']) {
      ms.prim[s] = deck.primaries.find(p => p.id === (opts.primary || {})[s]) || deck.primaries[0];
      const sec = (opts.secondary || {})[s] || 'tactical';
      if (Array.isArray(sec) || sec === 'fixed') {
        ms.mode[s] = 'fixed';
        const ids = Array.isArray(sec) ? sec : pickFixed(st, s, deck);
        ms.fixed[s] = ids.map(card).filter(c => c && c.fixed).map(c => ({ card: c }));
      } else ms.pile[s] = shuffle(deck.secondaries.slice(), st.rng);
    }
    st.ms = ms;
  }

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** The AI's two Fixed cards: the ones the enemy army offers most VP for. */
  function pickFixed(st, side, deck) {
    const foes = st.units.filter(u => u.side !== side);
    const worth = {
      'a-grievous-blow': foes.filter(u => u.models.length >= 13).length * 4,
      'bring-it-down': foes.reduce((n, u) => n + u.models.filter(m => m.profile.W >= 10).length, 0) * 4,
      assassination: foes.reduce((n, u) => n + u.models.filter(m => isCharacter(u, m)).length, 0) * 3.5,
      'engage-on-all-fronts': 8,
    };
    return deck.secondaries
      .filter(c => c.fixed)
      .sort((x, y) => (worth[y.id] || 0) - (worth[x.id] || 0))
      .slice(0, 2)
      .map(c => c.id);
  }

  // ---------- VP with caps ----------

  function add(st, side, kind, vp, label, events, { exempt = false, card = null } = {}) {
    if (vp <= 0) return 0;
    const ms = st.ms,
      caps = ms.caps;
    const r = (ms.round[side][st.round] = ms.round[side][st.round] || { primary: 0, secondary: 0 });
    const total = kind === 'primary' ? st.primary[side] : st.secondary[side];
    let n = Math.min(vp, caps[kind] - total);
    if (!exempt) n = Math.min(n, caps[`${kind}PerRound`] - r[kind]);
    if (card && card.fixedCard) n = Math.min(n, caps.fixedCard - (ms.cardVp[side][card.name] || 0));
    if (n <= 0) return 0;
    r[kind] += n;
    st[kind][side] += n;
    st.vp[side] += n;
    if (card) ms.cardVp[side][card.name] = (ms.cardVp[side][card.name] || 0) + n;
    events.push({ k: 'note', name: `${st.names[side]} score ${n} ${kind === 'primary' ? 'primary' : ''}${label ? ` (${label})` : ''}`.replace('  ', ' ') });
    return n;
  }

  // ---------- what a turn compares against ----------

  function turnStart(st, side) {
    const near = new Set();
    for (const u of st.units)
      if (alive(u) && (st.board.objectives || []).some(o => SimGeo.dist(u.pos, o) - u.r <= st.cfg.controlRange)) near.add(u.id);
    const aliveModels = new Map();
    for (const u of st.units) u.models.forEach((m, i) => m.w > 0 && aliveModels.set(`${u.id}#${i}`, true));
    const ms = st.ms;
    ms.turn = { side, objStart: st.obj.slice(), near, aliveModels, killed: { a: [], b: [] }, condemned: new Set() };
    // Punishment: condemn enemies on objectives or that destroyed our units last turn; else the cheapest enemy.
    if (ms.prim[side].score.some(l => l.test === 'condemnedKilled')) {
      const foes = st.units.filter(u => u.side !== side && alive(u));
      const hit = foes.filter(u => near.has(u.id) || (ms.hurtBy && ms.hurtBy[side] && ms.hurtBy[side].has(u.id)));
      (hit.length ? hit : foes.sort((x, y) => x.pts - y.pts).slice(0, 1)).forEach(u => ms.turn.condemned.add(u.id));
    }
  }

  function onKill(st, v, by) {
    const t = st.ms.turn;
    if (!t || !by) return;
    t.killed[by.side].push(v);
    const hb = (st.ms.hurtBy = st.ms.hurtBy || { a: new Set(), b: new Set() });
    hb[v.side].add(by.id);
  }

  /** Enemy models of `side`'s opponent that died this turn. */
  function modelsLost(st, victimSide) {
    const out = [];
    for (const u of st.units.filter(x => x.side === victimSide))
      u.models.forEach((m, i) => st.ms.turn.aliveModels.get(`${u.id}#${i}`) && m.w <= 0 && out.push({ u, m }));
    return out;
  }

  // ---------- areas ----------

  /**
   * Is the unit wholly within the area (its footprint, sampled at its edge)? Answers are kept per position, since
   * the AI asks about the same spots many times: `key` names the area.
   */
  const asked = new WeakMap();
  function wholly(u, key, test) {
    let known = asked.get(u.pos);
    if (!known) asked.set(u.pos, (known = new Map()));
    const k = `${key}/${u.r}`;
    let yes = known.get(k);
    if (yes === undefined) {
      const { x, y } = u.pos,
        r = u.r;
      yes = test({ x, y }) && test({ x: x + r, y }) && test({ x: x - r, y }) && test({ x, y: y + r }) && test({ x, y: y - r });
      known.set(k, yes);
    }
    return yes;
  }

  function quartersHeld(st, side) {
    const A = SimAreas.of(st.board);
    const q = new Set();
    for (const u of st.units.filter(x => x.side === side && alive(x))) {
      if (SimGeo.dist(u.pos, A.centre) - u.r < 6) continue;
      const k = A.quarter(u.pos);
      if (wholly(u, `q${k}`, p => A.quarter(p) === k)) q.add(k);
    }
    return q.size;
  }

  // ---------- primary lines ----------

  function primaryTest(st, side, l) {
    const A = SimAreas.of(st.board),
      t = st.ms.turn;
    const mine = st.obj.map((c, i) => (c === side ? i : -1)).filter(i => i >= 0);
    const theirs = st.obj.filter(c => c === other(side)).length;
    const nonHome = mine.filter(i => !(A.roles[i].role === 'home' && A.roles[i].side === side));
    const killed = t ? t.killed[side] : [];
    switch (l.test) {
      case 'moreObjectives':
        return mine.length > theirs ? l.vp : 0;
      case 'perObjective':
        return mine.length * l.vp;
      case 'perNonHome':
        return nonHome.length * l.vp;
      case 'nonHome':
        return nonHome.length ? l.vp : 0;
      case 'homeBonusPerNonHome':
        return mine.includes(A.homeOf(side)) ? nonHome.length * l.vp : 0;
      case 'perNonHomeInEnemyTerritory':
        return nonHome.filter(i => A.roles[i].side !== side).length * l.vp;
      case 'atLeast':
        return mine.length >= l.n ? l.vp : 0;
      case 'central':
        return mine.some(i => A.roles[i].role === 'central') ? l.vp : 0;
      case 'enemyHome':
        return mine.includes(A.homeOf(other(side))) ? l.vp : 0;
      case 'centralAndExpansion':
        return mine.some(i => A.roles[i].role === 'central') && mine.some(i => A.roles[i].role === 'expansion') ? l.vp : 0;
      case 'gained':
        return t && mine.some(i => t.objStart[i] !== side) ? l.vp : 0;
      case 'killed':
        return killed.length ? l.vp : 0;
      case 'perKill':
        return killed.length * l.vp;
      case 'killedNearObjective': {
        const objs = (st.board.objectives || []).filter((o, i) => !l.central || A.roles[i].role === 'central');
        const started = l.central
          ? killed.filter(v => t.near.has(v.id) && objs.some(o => SimGeo.dist(v.pos, o) - v.r <= st.cfg.controlRange + 3))
          : killed.filter(v => t.near.has(v.id));
        return started.length ? l.vp : 0;
      }
      case 'moreKillsThanLosses':
        return killed.length > st.ms.lostLastTurn[side] ? l.vp : 0;
      case 'condemnedKilled':
        return t && killed.some(v => t.condemned.has(v.id)) ? l.vp : 0;
      case 'quarters': {
        const q = quartersHeld(st, side);
        if (l.more && q >= l.more.quarters) return l.more.vp;
        return q >= l.quarters ? l.vp : 0;
      }
      case 'noEnemyInTerritory':
        return st.units.some(u => u.side !== side && alive(u) && wholly(u, `t${side}`, p => A.territory(p) === side)) ? 0 : l.vp;
      default:
        return 0;
    }
  }

  function scorePrimary(st, side, when, events) {
    const p = st.ms.prim[side];
    for (const l of p.score) {
      if (l.sim === false) continue;
      if (l.rounds && !l.rounds.includes(st.round)) continue;
      if (l.from && st.round < l.from) continue;
      // Command-phase lines marked r5: "turn" score at the end of your turn in round 5 instead.
      const at = l.when === 'command' && l.r5 === 'turn' && st.round === 5 ? 'turn' : l.when;
      if (at !== when) continue;
      add(st, side, 'primary', primaryTest(st, side, l), p.name, events, { exempt: when === 'battle' });
    }
  }

  // ---------- secondaries ----------

  /** VP a secondary is worth to `side` now; `atEnd` is 'your' or 'opponent' (whose turn just ended). */
  function secondaryVp(st, side, inst, atEnd, fixed) {
    const c = inst.card,
      s = c.sim || {},
      f = c.fixed || {};
    if (!s.test) return 0;
    if (s.at && s.at !== 'either' && s.at !== atEnd) return 0;
    const A = SimAreas.of(st.board),
      t = st.ms.turn,
      foe = other(side);
    const killed = t ? t.killed[side] : [];
    const mineObj = st.obj.map((o, i) => (o === side ? i : -1)).filter(i => i >= 0);
    const units = st.units.filter(u => u.side === side && alive(u));
    const cap = (n, max) => (max ? Math.min(n, max) : n);
    switch (s.test) {
      case 'bigUnitKilled': {
        const n = killed.filter(v => v.models.length >= 13).length;
        return fixed ? cap(n * f.per, f.max) : n ? s.tactical : 0;
      }
      case 'bigModelKilled': {
        const n = modelsLost(st, foe).filter(x => x.m.profile.W >= 10).length;
        return fixed ? cap(n * f.per, f.max) : n ? s.tactical : 0;
      }
      case 'characterKilled': {
        const dead = modelsLost(st, foe).filter(x => isCharacter(x.u, x.m));
        if (fixed) return dead.reduce((n, x) => n + f.per + (x.m.profile.W >= 4 ? f.bonusTough : 0), 0);
        const left = st.units.some(u => u.side === foe && u.models.some(m => m.w > 0 && isCharacter(u, m)));
        return dead.length || !left ? s.tactical : 0;
      }
      case 'quartersHeld': {
        const q = quartersHeld(st, side);
        if (q >= 4) return fixed ? f.four : s.tactical4;
        return q >= 3 ? (fixed ? f.three : s.tactical) : 0;
      }
      case 'perKill':
        return cap(killed.length * s.per, s.max);
      case 'perKillNearObjective':
        return cap(killed.filter(v => t.near.has(v.id)).length * s.per, s.max);
      case 'nmlObjectives':
        return mineObj.filter(i => A.noMansLand(st.board.objectives[i]) && A.roles[i].role !== 'home').length >= s.n ? s.vp : 0;
      case 'forward':
        return mineObj.some(i => i === A.homeOf(foe) || (A.roles[i].role === 'expansion' && A.roles[i].side === foe)) ? s.vp : 0;
      case 'stronghold': {
        if (st.round < 2 || !mineObj.includes(A.homeOf(side))) return 0;
        const intruder = st.units.some(u => u.side === foe && alive(u) && A.inZone(side, u.pos));
        return s.vp + (intruder ? 0 : s.bonus);
      }
      case 'centre': {
        const here = units.filter(u => SimGeo.dist(u.pos, A.centre) - u.r <= s.near);
        if (!here.length) return 0;
        const foes = st.units.filter(u => u.side === foe && alive(u)).map(u => SimGeo.dist(u.pos, A.centre) - u.r);
        if (foes.every(d => d > s.far)) return s.vpFar;
        return foes.every(d => d > s.near) ? s.vp : 0;
      }
      case 'moreInNml': {
        const count = x => st.units.filter(u => u.side === x && alive(u) && wholly(u, 'nml', p => A.noMansLand(p))).length;
        return count(side) > count(foe) ? (atEnd === 'your' ? s.your : s.opponent) : 0;
      }
      case 'inEnemyZone':
        return cap(units.filter(u => wholly(u, `z${foe}`, p => A.inZone(foe, p))).length * s.per, s.max);
      case 'outflank': {
        const near = units
          .map(u => {
            const e = [u.pos.x - u.r <= s.edge && 'w', st.board.w - u.pos.x - u.r <= s.edge && 'e', u.pos.y - u.r <= s.edge && 'n', st.board.h - u.pos.y - u.r <= s.edge && 's'].filter(Boolean);
            return { u, e, out: A.territory(u.pos) !== side };
          })
          .filter(x => x.e.length);
        if (!near.some(x => x.out)) return 0;
        const has = d => near.some(x => x.e.includes(d));
        return (has('w') && has('e')) || (has('n') && has('s')) ? s.vpBoth : s.vp;
      }
      case 'temptingTarget':
        return inst.target !== undefined && mineObj.includes(inst.target) ? s.vp : 0;
      case 'guarded':
        return cap((inst.guards || []).filter(i => mineObj.includes(i)).length * s.per, s.max);
      case 'beacon': {
        const u = st.units.find(x => x.id === inst.beacon);
        if (!u || !alive(u)) return 0;
        if (A.territory(u.pos) !== side) return s.vpFar;
        return A.inZone(side, u.pos) ? 0 : s.vp;
      }
      default:
        return 0;
    }
  }

  /** Can this card still be scored? (Unplayable cards are discarded for CP.) */
  function playable(st, side, inst) {
    const s = inst.card.sim || {},
      foe = other(side);
    if (!s.test) return false;
    if (s.test === 'bigUnitKilled') return st.units.some(u => u.side === foe && alive(u) && u.models.length >= 13);
    if (s.test === 'bigModelKilled') return st.units.some(u => u.side === foe && u.models.some(m => m.w > 0 && m.profile.W >= 10));
    if (s.test === 'temptingTarget') return inst.target !== undefined;
    return true;
  }

  /** Set up a drawn card: who the opponent tempts you with, which objectives you guard, your beacon. */
  function prepare(st, side, inst) {
    const A = SimAreas.of(st.board),
      s = inst.card.sim || {};
    const mine = st.units.filter(u => u.side === side && alive(u));
    if (s.test === 'temptingTarget') {
      // The opponent picks the No Man's Land objective (not a home) farthest from your units.
      const pool = (st.board.objectives || []).map((o, i) => i).filter(i => A.noMansLand(st.board.objectives[i]) && A.roles[i].role !== 'home');
      const far = i => Math.min(...mine.map(u => SimGeo.dist(u.pos, st.board.objectives[i])), 99);
      if (pool.length) inst.target = pool.reduce((b, i) => (far(i) > far(b) ? i : b));
    }
    if (s.test === 'guarded') inst.guards = st.obj.map((c, i) => (c === side ? i : -1)).filter(i => i >= 0);
    if (s.test === 'beacon') {
      const out = mine.filter(u => !A.inZone(side, u.pos)).sort((x, y) => x.pts - y.pts);
      const pick = out[0] || mine.sort((x, y) => x.pts - y.pts)[0];
      if (pick) inst.beacon = pick.id;
    }
    return inst;
  }

  function draw(st, side, events) {
    const ms = st.ms;
    for (let k = 0; k < ms.deck.tactical.draw && ms.pile[side].length; k++) {
      let c = ms.pile[side].shift();
      const s = c.sim || {};
      // Round 1: Defend Stronghold goes back; Forward Position and Behind Enemy Lines may (the AI always does).
      // A card with no targets in the enemy army may be swapped when drawn.
      const back =
        (st.round === 1 && (s.round1Reshuffle || s.round1Redraw)) || (s.noTargetsSwap && !playable(st, side, { card: c }));
      if (back && ms.pile[side].length) {
        ms.pile[side].push(c);
        c = ms.pile[side].shift();
      }
      ms.active[side].push(prepare(st, side, { card: c, drawn: st.round }));
    }
    if (ms.active[side].length)
      events.push({ k: 'note', name: `${st.names[side]} secondaries: ${ms.active[side].map(i => i.card.name).join(', ')}` });
  }

  // ---------- phases ----------

  function command(st, side, events) {
    const ms = st.ms;
    if (ms.mode[side] === 'tactical') {
      draw(st, side, events);
      // Once per battle: 1 CP to swap a card that can't be scored.
      const bad = ms.active[side].findIndex(i => !playable(st, side, i));
      if (bad >= 0 && !ms.swapUsed[side] && st.cp[side] >= ms.deck.tactical.swapOncePerBattle && ms.pile[side].length) {
        st.cp[side] -= ms.deck.tactical.swapOncePerBattle;
        ms.swapUsed[side] = true;
        const [gone] = ms.active[side].splice(bad, 1);
        ms.active[side].push(prepare(st, side, { card: ms.pile[side].shift(), drawn: st.round }));
        events.push({ k: 'note', name: `${st.names[side]} swap ${gone.card.name} for ${ms.active[side][ms.active[side].length - 1].card.name} (1 CP)` });
      }
    }
    scorePrimary(st, side, 'command', events);
  }

  function scoreSecondaries(st, side, atEnd, events) {
    const ms = st.ms;
    if (ms.mode[side] === 'fixed') {
      for (const inst of ms.fixed[side])
        add(st, side, 'secondary', secondaryVp(st, side, inst, atEnd, true), inst.card.name, events, {
          card: { name: inst.card.name, fixedCard: true },
        });
      return;
    }
    ms.active[side] = ms.active[side].filter(inst => {
      const vp = secondaryVp(st, side, inst, atEnd, false);
      if (!vp) return true;
      add(st, side, 'secondary', vp, inst.card.name, events, { card: { name: inst.card.name } });
      return false; // achieved: discarded
    });
  }

  function endOfTurn(st, side, events) {
    const ms = st.ms;
    scorePrimary(st, side, 'turn', events);
    scoreSecondaries(st, side, 'your', events);
    scoreSecondaries(st, other(side), 'opponent', events);
    // Discard cards that can't be scored any more: 1 CP for any number.
    if (ms.mode[side] === 'tactical') {
      const keep = ms.active[side].filter(i => playable(st, side, i));
      if (keep.length < ms.active[side].length) {
        const gone = ms.active[side].filter(i => !keep.includes(i)).map(i => i.card.name);
        ms.active[side] = keep;
        st.cp[side] += ms.deck.tactical.discardForCp;
        events.push({ k: 'note', name: `${st.names[side]} discard ${gone.join(', ')} for 1 CP` });
      }
    }
    // For "more kills than losses": what the other side lost during this turn.
    ms.lostLastTurn[other(side)] = ms.turn ? ms.turn.killed[side].length : 0;
    if (ms.hurtBy) ms.hurtBy[side] = new Set(); // the opponent's turn starts a fresh record for them
  }

  function endOfBattle(st, events) {
    for (const s of ['a', 'b']) scorePrimary(st, s, 'battle', events);
    if (st.ms.battleReady)
      for (const s of ['a', 'b']) {
        st.vp[s] += st.ms.caps.battleReady;
        st.battleReady[s] = st.ms.caps.battleReady;
      }
  }

  const KILL_TESTS = /^(killed|perKill|killedNearObjective|moreKillsThanLosses|condemnedKilled)$/;

  /**
   * What `side` would score if the game stood still: its next primary lines and the secondaries it holds.
   * Nothing is recorded. `st.obj` must match the units' positions.
   */
  function estimate(st, side) {
    const ms = st.ms,
      caps = ms.caps,
      next = Math.min(5, Math.max(2, st.round + 1));
    let prim = 0;
    for (const l of ms.prim[side].score) {
      if (l.sim === false || KILL_TESTS.test(l.test)) continue;
      const at = l.when === 'turn' ? Math.max(st.round, l.from || 1) : next;
      if ((l.rounds && !l.rounds.includes(at) && !l.rounds.includes(next)) || (l.from && next < l.from)) continue;
      prim += primaryTest(st, side, l);
    }
    let sec = 0;
    for (const inst of ms.mode[side] === 'fixed' ? ms.fixed[side] : ms.active[side]) {
      const at = (inst.card.sim || {}).at;
      sec += secondaryVp(st, side, inst, at === 'opponent' ? 'opponent' : 'your', ms.mode[side] === 'fixed');
    }
    return (
      Math.min(prim, caps.primaryPerRound, caps.primary - st.primary[side]) +
      Math.min(sec, caps.secondaryPerRound, caps.secondary - st.secondary[side])
    );
  }

  /** VP for destroying enemy unit `v` now: kill lines of the primary and the secondaries held. */
  function killWorth(st, side, v) {
    const ms = st.ms,
      t = ms.turn;
    if (!t) return 0;
    const near = t.near.has(v.id),
      done = t.killed[side].length > 0;
    let vp = 0;
    if (ms.caps.primary > st.primary[side])
      for (const l of ms.prim[side].score) {
        if (l.sim === false || (l.rounds && !l.rounds.includes(st.round)) || (l.from && st.round < l.from)) continue;
        if (l.test === 'perKill' || (l.test === 'killed' && !done)) vp += l.vp;
        else if (l.test === 'killedNearObjective' && near && !done) vp += l.vp;
        else if (l.test === 'condemnedKilled' && t.condemned.has(v.id)) vp += l.vp;
      }
    if (ms.caps.secondary > st.secondary[side])
      for (const { card } of ms.mode[side] === 'fixed' ? ms.fixed[side] : ms.active[side]) {
        const s = card.sim || {},
          f = ms.mode[side] === 'fixed' ? card.fixed || {} : null;
        if (s.test === 'perKill' || (s.test === 'perKillNearObjective' && near)) vp += s.per;
        else if (s.test === 'bigUnitKilled' && v.models.length >= 13) vp += f ? f.per : s.tactical;
        else if (s.test === 'bigModelKilled' && v.models.some(m => m.w > 0 && m.profile.W >= 10)) vp += f ? f.per : s.tactical;
        else if (s.test === 'characterKilled' && v.models.some(m => m.w > 0 && isCharacter(v, m))) vp += f ? f.per : s.tactical;
      }
    return vp;
  }

  function summary(st) {
    return Object.fromEntries(['a', 'b'].map(s => [s, { primary: st.ms.prim[s].name, mode: st.ms.mode[s], cards: st.ms.cardVp[s] }]));
  }

  const api = { setup, turnStart, onKill, command, endOfTurn, endOfBattle, estimate, killWorth, summary, primaryTest, quartersHeld };
  if (node) module.exports = api;
  else root.SimMissions = api;
})(this);
