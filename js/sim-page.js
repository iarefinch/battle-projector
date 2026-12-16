/**
 * Simulator page (sim.html): choose two armies and a battlefield, run a batch in a Web Worker
 * (js/sim/worker.js), show the results (js/sim-results.js) and open any game in the Projector.
 *
 * Armies come from the saved army lists (Armies → Lists), pasted exports (40k app or New Recruit, js/import/), the fictional
 * sample lists, or a played game (its lists, board and the way units were fielded). Stats come from
 * the datasheet library.
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const SIM_KEY = 'battle-projector-sim'; // read by js/games.js (replay.html?sim=1)
  const SIDES = ['a', 'b'];

  const st = {
    lib: null,
    L: null, // the loaded library (js/library.js), for game snapshots
    saved: [], // saved army lists: [{ key, army, list }]
    games: [], // every game (js/game-index.js)
    fromGame: null, // a played game the armies came from (lists + unit groups)
    lists: { a: null, b: null },
    armies: { a: null, b: null },
    board: null,
    boardName: '',
    colors: {},
    lastStats: null,
  };

  // ---------- loading ----------

  async function getJSON(u) {
    const r = await fetch(u, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${u} (${r.status})`);
    return r.json();
  }

  async function init() {
    SimResults.tooltips();
    await SimMissionPicker.init();
    try {
      const L = (st.L = await Library.load());
      st.lib = SimData.makeLibrary(L.index, L.files, L.rules);
      savedLists(L);
      const n = Drafts.count();
      if (n)
        $('#rmsg').textContent =
          `Using ${n} unsaved change${n > 1 ? 's' : ''} from the Units and Rules pages.`;
    } catch (e) {
      $('#rmsg').textContent = `Couldn't load the datasheet library (${e.message}).`;
      return;
    }
    try {
      st.games = await GameIndex.list();
      const opts = st.games
        .map(g => `<option value="${esc(g.file)}">${esc(g.date)} · ${esc(g.title)}</option>`)
        .join('');
      $('#from').insertAdjacentHTML('beforeend', `<optgroup label="A played game">${opts}</optgroup>`);
      $('#board').insertAdjacentHTML(
        'beforeend',
        `<optgroup label="Battlefield from a game">${opts}</optgroup>`,
      );
    } catch (e) {
      /* no games: paste and samples still work */
    }
    await setBoard();
    update();
  }

  // ---------- armies ----------

  /** Every saved army list, grouped by army, in each side's "Army list" picker. */
  function savedLists(L) {
    st.saved = Object.entries(L.factions)
      .filter(([, f]) => f.meta && !f.meta.fictional)
      .flatMap(([slug, f]) => Object.entries(f.lists || {}).map(([file, list]) => ({ key: `${slug}/${file}`, army: f.meta.name, list })))
      .sort((a, b) => a.army.localeCompare(b.army) || String(a.list.name).localeCompare(String(b.list.name)));
    const armies = [...new Set(st.saved.map(x => x.army))];
    const html = armies
      .map(
        a =>
          `<optgroup label="${esc(a)}">${st.saved
            .filter(x => x.army === a)
            .map(x => `<option value="${esc(x.key)}">${esc(x.list.name)} · ${x.list.points} pts</option>`)
            .join('')}</optgroup>`,
      )
      .join('');
    SIDES.forEach(s => $(`#p${s}`).insertAdjacentHTML('beforeend', html));
  }

  /** A side's picker: a saved list fills that side (read-only); "Paste" empties it for an export. */
  SIDES.forEach(s =>
    $(`#p${s}`).addEventListener('change', () => {
      if (st.fromGame) {
        st.fromGame = null;
        $('#from').value = '';
      }
      const x = st.saved.find(y => y.key === $(`#p${s}`).value);
      $(`#l${s}`).readOnly = !!x;
      $(`#l${s}`).value = x ? `${x.list.name}, ${x.list.faction}, ${x.list.points} points (saved list)` : '';
      update();
    }),
  );

  /** Parse a side's textarea (unless the armies come from a game) and build its army. */
  function readSide(s) {
    const box = $(`#s${s}`);
    st.armies[s] = null;
    const saved = !st.fromGame && st.saved.find(y => y.key === $(`#p${s}`).value);
    if (saved) st.lists[s] = saved.list;
    else if (!st.fromGame) {
      const text = $(`#l${s}`).value.trim();
      st.lists[s] = null;
      if (!text) {
        box.innerHTML = '';
        return;
      }
      try {
        st.lists[s] = ListReader.lists(text, { armies: Object.values(st.L.factions).map(f => f.meta) })[0];
      } catch (e) {
        box.innerHTML = `<span class="bad">${esc(e.message)}</span>`;
        return;
      }
    }
    const list = st.lists[s];
    if (!list) {
      box.innerHTML = '<span class="bad">This game has no army list for this side.</span>';
      return;
    }
    const groups = st.fromGame
      ? st.fromGame.units.filter(u => u.side === s && Array.isArray(u.list)).map(u => u.list)
      : null;
    const built = SimData.buildArmy(st.lib, list, s, groups && groups.length ? groups : null);
    const fac = SimData.findFaction(st.lib, list.faction);
    if (built.missing.length) {
      const none = built.missing.filter(n => !built.unfinished.includes(n));
      const what = !fac
        ? `No datasheets yet for ${list.faction}.`
        : [
            none.length ? `No datasheets yet for: ${none.join(', ')}.` : '',
            built.unfinished.length ? `Numbers still missing for: ${built.unfinished.join(', ')}.` : '',
          ]
            .filter(Boolean)
            .join(' ');
      box.innerHTML = `<span class="bad">${esc(list.name)} · ${esc(list.faction)}: ${esc(what)}</span>
        <div class="hint">The simulator needs every unit's stats.</div>
        ${fac ? `<div class="row"><button class="btn" data-sheets>${none.length ? 'Add the missing datasheets' : 'Fill in the missing numbers'}</button></div>` : ''}`;
      const go = box.querySelector('[data-sheets]');
      if (go)
        go.onclick = () => {
          // A pasted New Recruit export holds the stats as well: pass on the text, not just the list.
          const typed = !saved && !st.fromGame && $(`#l${s}`).value.trim();
          if (none.length || typed) ImportHandoff.go(fac.slug, typed ? { text: typed } : { list });
          else location.href = `armies.html?army=${encodeURIComponent(fac.slug)}&view=units&edit=1`;
        };
      return;
    }
    st.armies[s] = built.units;
    const warn = built.warnings.length
      ? `<ul class="hint">${built.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>`
      : '';
    box.innerHTML = `<span class="ok">✓ ${esc(list.name)}: ${esc(list.faction)}, ${list.points} points, ${built.units.length} units${fac && fac.fictional ? ' (fictional test faction)' : ''}</span>${warn}`;
  }

  function update() {
    SIDES.forEach(readSide);
    $('#run').disabled = !(st.armies.a && st.armies.b && st.board);
  }
  let timer = null;
  ['#la', '#lb'].forEach(sel =>
    $(sel).addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(update, 300);
    }),
  );

  /** "Start from": paste, the fictional samples, or a played game. */
  $('#from').onchange = async () => {
    const v = $('#from').value;
    st.fromGame = null;
    SIDES.forEach(s => ($(`#p${s}`).value = ''));
    st.colors = {};
    ['#la', '#lb'].forEach(sel => {
      $(sel).readOnly = false;
    });
    if (v === 'samples') {
      $('#la').value = await (await fetch('data/samples/test-legion.txt')).text();
      $('#lb').value = await (await fetch('data/samples/test-horde.txt')).text();
    } else if (v) {
      const g = await getJSON(v);
      st.fromGame = g;
      SIDES.forEach(s => {
        st.lists[s] = g.sides[s].list || null;
        st.colors[s] = g.sides[s].color;
        const l = st.lists[s];
        $(`#l${s}`).value = l
          ? `From ${g.meta.title} (${g.meta.date}):\n${l.name}, ${l.faction}, ${l.points} points`
          : '';
        $(`#l${s}`).readOnly = true;
      });
      $('#board').value = v;
      await setBoard();
    } else {
      ['#la', '#lb'].forEach(sel => {
        $(sel).value = '';
      });
    }
    update();
  };

  // ---------- battlefield ----------

  async function setBoard() {
    const v = $('#board').value;
    if (!v) {
      st.board = SimMission.OPEN_BOARD;
      st.boardName = '';
      return;
    }
    const g = await getJSON(v);
    st.board = g.board;
    st.boardName = [g.meta.deployment, g.meta.layout].filter(Boolean).join(', ');
  }
  $('#board').onchange = async () => {
    await setBoard();
    update();
  };

  // ---------- running ----------

  const names = () => ({ a: st.lists.a.faction, b: st.lists.b.faction });
  const cfg = () =>
    Object.fromEntries(
      ['perObjective', 'primaryPerTurn', 'perKill', 'secondaryMax'].map(k => [k, +$(`#${k}`).value]),
    );
  const playOpts = () => ({
    board: st.board,
    armies: st.armies,
    names: names(),
    cfg: cfg(),
    mission: SimMissionPicker.opts(), // Chapter Approved (js/sim-mission.js), or null for simple scoring
    style: { a: $('#stylea').value, b: $('#styleb').value },
    brain: { a: $('#braina').value, b: $('#brainb').value }, // planner, or the simple AI (js/sim/engine.js)
  });

  function worker() {
    return new Worker('js/sim/worker.js');
  }

  $('#run').onclick = async () => {
    const n = +$('#n').value,
      t0 = performance.now();
    $('#run').disabled = true;
    $('#prog').classList.remove('hide');
    $('#prog').value = 0;
    $('#rmsg').textContent = `Playing ${n.toLocaleString('en-GB')} games…`;
    try {
      const opts = { ...playOpts(), n, firstMode: $('#first').value, seedStart: 1 };
      const stats = await SimPool.run(opts, (done, of) => ($('#prog').value = done / of));
      $('#rmsg').textContent = '';
      showResults(stats, (performance.now() - t0) / 1000);
    } catch (err) {
      $('#rmsg').textContent = `Simulation failed: ${err.message}`;
    }
    $('#run').disabled = false;
    $('#prog').classList.add('hide');
  };

  function showResults(stats, seconds) {
    st.lastStats = stats;
    const el = $('#results');
    SimResults.render(el, stats, {
      names: names(),
      units: [...st.armies.a, ...st.armies.b],
      seconds,
      mission: SimMissionPicker.label(),
    });
    el.classList.remove('hide');
    el.querySelectorAll('button[data-seed]').forEach(b => (b.onclick = () => watch(+b.dataset.seed, b.dataset.first)));
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Save today's datasheets and rules with a simulated game, like a played one (js/game-snapshot.js). */
  const snapshot = game => GameSnapshot.fromLibrary(game, st.L);

  /** Replay one seed with recording on, hand it to the Projector through localStorage, open it. */
  function watch(seed, first) {
    const tab = window.open('about:blank', '_blank'); // opened now, so pop-up blockers allow it
    const w = worker();
    w.onmessage = e => {
      w.terminate();
      if (e.data.type !== 'replay') {
        if (tab) tab.close();
        $('#rmsg').textContent = `Couldn't replay: ${e.data.message}`;
        return;
      }
      snapshot(e.data.game);
      try {
        localStorage.setItem(SIM_KEY, JSON.stringify(e.data.game));
      } catch (err) {
        if (tab) tab.close();
        $('#rmsg').textContent = 'This browser blocked saving the game for the viewer.';
        return;
      }
      if (tab) tab.location = 'replay.html?sim=1';
      else location.href = 'replay.html?sim=1';
    };
    w.postMessage({
      type: 'replay',
      opts: { ...playOpts(), seed, first },
      info: {
        board: st.board,
        lists: st.lists,
        names: names(),
        colors: st.colors,
        boardName: st.boardName,
        style: playOpts().style,
        brain: playOpts().brain,
      },
    });
  }

  init();
})();
