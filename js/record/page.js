/**
 * Record page (record.html): enter a game at the table, phase by phase, for the replay viewer.
 *
 *   Start   pick a recording to carry on, or set up a new game: both saved army lists, players, board, who goes first
 *   Record  Deployment (tap a unit, tap the board; or reserves), then each phase:
 *             Movement  drag units (a ruler shows the distance; red past the unit's Move)
 *             Shooting  tap a shooter, then its target: the dice and rolls needed are shown, type the counts
 *             Charge    tap a charger and its target, type the 2D6, drag it in
 *             Fight     tap an attacker (either side), then its target
 *           a photo, a stratagem or a note in any phase; Undo; Next phase
 *   Finish  open in the replay viewer, save to the server (with the photos), or download the game file
 *
 * Units come from the army lists through the simulator's datasheet code (js/sim/datasheets.js), so dice,
 * rolls needed and labels match the datasheets. Every change is saved in this browser (js/record/storage.js).
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const COLORS = { a: '#2f6f4f', b: '#7a3b8f' };
  const UNDO_MAX = 30;

  const st = {
    L: null, // library (js/library.js)
    lib: null, // simulator library (SimData.makeLibrary)
    lists: [], // [{ key, army, list }]
    boards: [], // [{ key, name, board }]
    rec: null,
    built: {}, // token id -> built unit (models with profiles and weapons)
    sel: null, // selected unit id
    pick: null, // { kind: 'shoot' | 'fight' | 'charge', u } waiting for a target
    undo: [],
    map: null,
  };

  // ---------- start ----------

  async function init() {
    st.L = await Library.load();
    st.lib = SimData.makeLibrary(st.L.index, st.L.files, st.L.rules);
    st.lists = Object.entries(st.L.factions)
      .filter(([, f]) => f.meta && !f.meta.fictional)
      .flatMap(([slug, f]) => Object.entries(f.lists || {}).map(([file, list]) => ({ key: `${slug}/${file}`, army: f.meta.name, list })))
      .sort((a, b) => a.army.localeCompare(b.army) || String(a.list.name).localeCompare(String(b.list.name)));
    st.boards = [{ key: 'open', name: 'Open field, 5 objectives', board: SimMission.OPEN_BOARD }];
    try {
      for (const g of await GameIndex.list()) st.boards.push({ key: g.id, name: `As in ${g.title} (${g.date})`, file: g.file });
    } catch {
      /* no games: the open board is enough */
    }
    const resume = new URLSearchParams(location.search).get('id');
    if (resume && RecordStorage.load(resume)) return openRec(RecordStorage.load(resume));
    startScreen();
  }

  function startScreen() {
    $('#rec').classList.add('hide');
    $('#start').classList.remove('hide');
    const mine = RecordStorage.list();
    $('#mine').innerHTML = mine.length
      ? `<ul class="rec-list">${mine
          .map(
            r => `<li><a href="?id=${encodeURIComponent(r.id)}">${esc(r.title)}</a> <span class="hint">${esc(r.date)} · ${esc(r.phase)}${
              r.saved ? ' · saved' : ''
            }</span> <button class="btn small danger" data-del="${esc(r.id)}">Delete</button></li>`,
          )
          .join('')}</ul>`
      : '<p class="hint">No games recorded in this browser yet.</p>';
    $('#mine').querySelectorAll('[data-del]').forEach(
      b =>
        (b.onclick = () => {
          if (!confirm('Delete this recording from this browser? Games saved on the server stay.')) return;
          RecordStorage.remove(b.dataset.del);
          startScreen();
        }),
    );
    const opts = st.lists.map(x => `<option value="${esc(x.key)}">${esc(x.army)}: ${esc(x.list.name)} (${x.list.points} pts)</option>`).join('');
    $('#la').innerHTML = $('#lb').innerHTML = opts;
    if (st.lists.length > 1) $('#lb').selectedIndex = 1;
    $('#board').innerHTML = st.boards.map(b => `<option value="${esc(b.key)}">${esc(b.name)}</option>`).join('');
    $('#date').value = new Date().toISOString().slice(0, 10);
    $('#la').onchange = () => leaders('a');
    $('#lb').onchange = () => leaders('b');
    leaders('a');
    leaders('b');
    $('#new').onclick = create;
  }

  /** The army's datasheets, for who can lead whom. */
  const sheetsOf = army => {
    const f = Object.values(st.L.factions).find(x => x.meta && x.meta.name === army);
    return f ? Object.values(f.units || {}) : [];
  };

  /** "Who leads whom" for a side: one select per character that can lead, prefilled from the list. */
  function leaders(s) {
    const x = st.lists.find(y => y.key === $(`#l${s}`).value);
    const box = $(`#g${s}`);
    if (!x) return (box.innerHTML = '');
    const opts = RecordGroups.options(x.list, sheetsOf(x.army));
    const def = RecordGroups.defaults(x.list);
    box.innerHTML = opts.length
      ? opts
          .map(
            o => `<label class="f">${esc(o.name)} joins <select data-lead="${o.leader}"><option value="">nobody (on their own)</option>${o.can
              .map(j => `<option value="${j}"${def[o.leader] === j ? ' selected' : ''}>${esc(x.list.units[j].name)} (#${j + 1})</option>`)
              .join('')}</select></label>`,
          )
          .join('')
      : '<p class="hint">No leaders in this list.</p>';
    // A unit one leader has joined isn't offered to the others.
    const sels = [...box.querySelectorAll('[data-lead]')];
    const sync = () =>
      sels.forEach(sel =>
        sel.querySelectorAll('option[value]:not([value=""])').forEach(o => {
          o.disabled = sels.some(other => other !== sel && other.value === o.value);
        }),
      );
    sels.forEach(sel => (sel.onchange = sync));
    sync();
  }
  const choice = s => Object.fromEntries([...$(`#g${s}`).querySelectorAll('[data-lead]')].map(sel => [sel.dataset.lead, sel.value === '' ? null : Number(sel.value)]));

  async function create() {
    const la = st.lists.find(x => x.key === $('#la').value),
      lb = st.lists.find(x => x.key === $('#lb').value);
    if (!la || !lb) return alert('Pick both army lists.');
    const bo = st.boards.find(x => x.key === $('#board').value);
    const board = bo.board || (await (await fetch(bo.file)).json()).board;
    const date = $('#date').value || new Date().toISOString().slice(0, 10);
    const title = `${la.army} vs ${lb.army}`;
    const id = BattleFormat.slug(`${date}-${title}`) + (RecordStorage.load(BattleFormat.slug(`${date}-${title}`)) ? `-${Date.now() % 10000}` : '');
    // Units as fielded: each bodyguard with the leaders who joined it (js/record/groups.js).
    const groups = { a: RecordGroups.groups(la.list, choice('a')), b: RecordGroups.groups(lb.list, choice('b')) };
    const ua = SimData.buildArmy(st.lib, la.list, 'a', groups.a).units,
      ub = SimData.buildArmy(st.lib, lb.list, 'b', groups.b).units;
    const rec = RecordSession.create({
      id,
      title,
      date,
      board,
      first: $('#first').value,
      mission: $('#mission').value.trim(),
      sides: { a: { player: $('#pa').value.trim(), list: la.list, units: ua }, b: { player: $('#pb').value.trim(), list: lb.list, units: ub } },
    });
    rec.live.groups = groups; // so the same units are built again when the recording is reopened
    RecordStorage.save(rec);
    history.replaceState(null, '', `?id=${encodeURIComponent(id)}`);
    openRec(rec);
  }

  // ---------- recording ----------

  /** Rebuild the units from the lists (same order as when the game was set up) and show the recorder. */
  function openRec(rec) {
    st.rec = rec;
    st.built = {};
    for (const s of ['a', 'b']) {
      const built = SimData.buildArmy(st.lib, rec.game.sides[s].list, s, (rec.live.groups || {})[s]).units;
      rec.game.units.filter(u => u.side === s).forEach((u, i) => (st.built[u.id] = built[i]));
    }
    $('#start').classList.add('hide');
    $('#rec').classList.remove('hide');
    st.map = RecordMap.create($('#map'), { board: rec.game.board, onTapUnit: tapUnit, onTapBoard: tapBoard, onMove: moveUnit });
    draw();
  }

  const L = () => st.rec.live;
  const unitsNow = () => RecordSession.units(st.rec, st.built);
  const name = s => st.rec.game.sides[s].player || st.rec.game.sides[s].faction;
  const canDrag = () => ['Deployment', 'Movement', 'Charge', 'Fight'].includes(L().phase);

  /** Change the recording: keep an undo step, apply, save, redraw. */
  function change(fn) {
    st.undo.push(JSON.stringify(st.rec));
    if (st.undo.length > UNDO_MAX) st.undo.shift();
    fn();
    if (!RecordStorage.save(st.rec)) $('#warn').textContent = "Couldn't save in this browser (storage full?). Save to the server or download the file.";
    draw();
  }

  function tapUnit(id) {
    const u = unitsNow().find(x => x.id === id);
    if (st.pick && st.pick.u !== id) {
      const a = unitsNow().find(x => x.id === st.pick.u);
      if (a.side === u.side) {
        st.pick = null;
        st.sel = id;
        return draw();
      }
      return target(a, u);
    }
    st.sel = id;
    st.pick = null;
    const p = L().phase,
      mine = u.side === L().turn;
    if (p === 'Shooting' && mine) st.pick = { kind: 'shoot', u: id };
    if (p === 'Charge' && mine) st.pick = { kind: 'charge', u: id };
    if (p === 'Fight') st.pick = { kind: 'fight', u: id };
    draw();
  }

  function tapBoard(p) {
    const id = st.sel;
    if (!id) return;
    const placing = L().phase === 'Deployment' || L().reserve[id] || !L().pos[id];
    if (!placing) return;
    change(() => RecordSession.place(st.rec, id, p));
  }

  function moveUnit(id, to) {
    change(() => RecordSession.move(st.rec, id, to));
  }

  /** A target was tapped: show the attack or charge form. */
  function target(a, t) {
    const box = $('#action');
    const built = id => ({ ...st.built[id], models: unitsNow().find(x => x.id === id).models, label: st.rec.game.units.find(x => x.id === id).label });
    if (st.pick.kind === 'charge') {
      const d = Math.hypot(a.pos.x - t.pos.x, a.pos.y - t.pos.y) - a.r - t.r;
      RecordForms.charge(box, {
        charger: a,
        target: t,
        distance: Math.max(0, d),
        onApply: c => change(() => RecordSession.charge(st.rec, { u: a.id, t: t.id, ...c })),
      });
    } else
      RecordForms.attack(box, {
        attacker: built(a.id),
        target: built(t.id),
        kind: st.pick.kind,
        onApply: x =>
          change(() => {
            const r = RecordSession.attack(st.rec, { u: a.id, t: t.id, kind: st.pick.kind, ...x }, st.built);
            $('#warn').textContent = `${t.label}: ${r.dealt} damage, ${r.lost} model${r.lost === 1 ? '' : 's'} lost${r.destroyed ? ', destroyed' : ''}.`;
            st.pick = null;
          }),
      });
    st.targetId = t.id;
    draw(true);
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); // on a phone the form is below the board
  }

  // ---------- drawing ----------

  function describe(e) {
    const lab = id => (st.rec.game.units.find(u => u.id === id) || {}).label || id;
    switch (e.k) {
      case 'move':
        return `${lab(e.u)} moved ${Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]).toFixed(1)}"`;
      case 'arrive':
        return `${lab(e.u)} arrived from reserve`;
      case 'shoot':
      case 'fight':
        return `${lab(e.u)} ${e.k === 'shoot' ? 'shot' : 'fought'} ${lab(e.t)}${e.weapon ? ` with ${e.weapon}` : ''}: ${e.dmg} damage`;
      case 'kill':
        return `${lab(e.u)} destroyed`;
      case 'charge':
        return `${lab(e.u)} charged ${lab(e.t)}: rolled ${e.roll}, ${e.ok ? 'made it' : 'failed'}`;
      case 'strat':
        return `Stratagem: ${e.name}${e.cp ? ` (${e.cp} CP)` : ''}`;
      default:
        return e.name || e.k;
    }
  }

  const HINTS = {
    Deployment: 'Tap a unit below, then tap the board to place it. Drag to adjust. Or put it in reserve.',
    Command: 'Stratagems, abilities and VP scored. Take a photo if anything changed.',
    Movement: 'Drag units to where they moved. Units arriving from reserve: tap them below, then the board.',
    Shooting: 'Tap a unit that shoots, then its target.',
    Charge: 'Tap a unit that charges, then its target. If it makes it, drag it in.',
    Fight: 'Tap a unit that fights (either side), then its target. Drag to pile in or consolidate.',
  };

  function draw(keepAction) {
    const rec = st.rec,
      Lv = L(),
      f = rec.game.frames[rec.game.frames.length - 1];
    const us = unitsNow().map(u => ({ ...u, move: st.built[u.id] ? Math.min(...st.built[u.id].models.map(m => m.profile.M)) : 0 }));
    $('#phase').innerHTML = Lv.round
      ? `Round ${Lv.round} · <span style="color:${COLORS[Lv.turn]}">${esc(name(Lv.turn))}</span> · <b>${esc(Lv.phase)}</b>`
      : '<b>Deployment</b>';
    $('#hint').textContent = HINTS[Lv.phase] || '';
    $('#vpa').value = Lv.vp[0];
    $('#vpb').value = Lv.vp[1];
    $('#vpa-l').textContent = name('a');
    $('#vpb-l').textContent = name('b');
    st.map.draw({ units: us, selected: st.sel, targets: st.pick ? [] : st.targetId ? [st.targetId] : [], canDrag: canDrag(), colors: COLORS });
    // Units off the table: not deployed yet, or in reserve.
    const off = us.filter(u => u.w > 0 && (!u.pos || Lv.reserve[u.id]));
    $('#tray').innerHTML = off.length
      ? off
          .map(
            u => `<button class="chip${u.id === st.sel ? ' sel' : ''}" data-u="${esc(u.id)}" style="border-color:${COLORS[u.side]}">${esc(u.label)}${
              Lv.reserve[u.id] ? ' <span class="hint">reserve</span>' : ''
            }</button>`,
          )
          .join('')
      : '';
    $('#tray').querySelectorAll('[data-u]').forEach(b => (b.onclick = () => ((st.sel = b.dataset.u), (st.pick = null), draw())));
    const sel = us.find(u => u.id === st.sel);
    $('#selected').innerHTML = sel
      ? `<b style="color:${COLORS[sel.side]}">${esc(sel.label)}</b> ${esc(sel.name)} · ${sel.w} wounds, ${sel.models.filter(m => m.w > 0).length} models${
          Lv.phase === 'Deployment' || !sel.pos ? ` <button class="btn small" id="to-reserve">${Lv.reserve[sel.id] ? 'In reserve' : 'Put in reserve'}</button>` : ''
        }${st.pick ? ` <span class="hint">· now tap the target</span>` : ''}`
      : '<span class="hint">Tap a unit</span>';
    const tr = $('#to-reserve');
    if (tr) tr.onclick = () => change(() => RecordSession.place(st.rec, sel.id, 'reserve'));
    $('#log').innerHTML = f.events.length ? f.events.map(e => `<li>${esc(describe(e))}</li>`).join('') : '<li class="hint">Nothing yet this phase.</li>';
    $('#undo').disabled = !st.undo.length;
    if (!keepAction) $('#action').innerHTML = '';
    photoThumb();
  }

  async function photoThumb() {
    const rec = st.rec,
      i = rec.game.frames.length - 1,
      f = rec.game.frames[i];
    const img = $('#thumb');
    if (!f.image) {
      img.classList.add('hide');
      return;
    }
    const blob = String(f.image).startsWith('local:') ? await RecordStorage.getPhoto(rec.game.meta.id, i) : null;
    img.src = blob ? URL.createObjectURL(blob) : f.image;
    img.classList.remove('hide');
  }

  // ---------- buttons ----------

  function wire() {
    $('#next').onclick = () => {
      if (!st.rec.game.frames.at(-1).image && !confirm('No photo for this phase yet. Go on anyway?')) return;
      change(() => {
        const at = RecordSession.next(st.rec);
        st.sel = st.pick = st.targetId = null;
        if (at.over) $('#warn').textContent = 'Round 5 is over: open the game in the projector or save it.';
      });
    };
    $('#undo').onclick = () => {
      if (!st.undo.length) return;
      st.rec = JSON.parse(st.undo.pop());
      RecordStorage.save(st.rec);
      st.pick = null;
      draw();
    };
    $('#vpa').onchange = $('#vpb').onchange = () => change(() => RecordSession.score(st.rec, [$('#vpa').value, $('#vpb').value]));
    $('#photo').onchange = async ev => {
      const file = ev.target.files[0];
      if (!file) return;
      const i = st.rec.game.frames.length - 1;
      await RecordStorage.putPhoto(st.rec.game.meta.id, i, file);
      change(() => RecordSession.photo(st.rec, `local:${i}`));
      ev.target.value = '';
    };
    $('#note').onclick = () =>
      RecordForms.note($('#action'), {
        onApply: e => change(() => RecordSession.event(st.rec, { ...e, side: L().turn, ...(st.sel ? { u: st.sel } : {}) })),
      });
    $('#replay').onclick = () => (location.href = RecordStorage.toReplay(game()));
    $('#download').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(game(), null, 1)], { type: 'application/json' }));
      a.download = `${st.rec.game.meta.id}.json`;
      a.click();
    };
    $('#server').onclick = async () => {
      try {
        $('#warn').textContent = 'Saving…';
        await RecordStorage.toServer(st.rec, game);
        $('#warn').textContent = 'Saved on the server with its photos. It shows in Replays.';
      } catch (e) {
        $('#warn').textContent = e.message;
      }
    };
    $('#back').onclick = () => {
      history.replaceState(null, '', location.pathname);
      startScreen();
    };
  }

  /** The game file with today's datasheets saved alongside (js/game-snapshot.js). */
  function game() {
    const g = RecordSession.toGame(st.rec);
    try {
      GameSnapshot.fromLibrary(g, st.L);
    } catch {
      /* no snapshot: the replay says so */
    }
    return g;
  }

  wire();
  init().catch(e => ($('#start').innerHTML = `<p class="warn">Couldn't load: ${esc(e.message)}</p>`));
})();
