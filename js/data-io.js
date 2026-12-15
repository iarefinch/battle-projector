/**
 * Import / export tab: JSON copy, download, file import and local drafts.
 */
function drawData() {
  $('#xmsg').innerHTML = '';
  const d = readDraft();
  $('#draftbox').innerHTML = d
    ? `<div class="msg">You have a draft from ${esc(new Date(d.saved).toLocaleString())}: “${esc((d.game.meta && d.game.meta.title) || 'Untitled')}”. <button class="btn" id="resume">Open draft</button> <button class="btn" id="drop">Discard</button></div>`
    : '';
  const r = $('#resume');
  if (r)
    r.onclick = () => {
      try {
        load(d.game);
        setView('watch');
      } catch (e) {
        $('#draftbox').innerHTML = `<div class="msg">${esc(e.message)}</div>`;
      }
    };
  const x = $('#drop');
  if (x)
    x.onclick = () => {
      try {
        localStorage.removeItem(DKEY);
      } catch (e) {}
      drawData();
    };
}
/** The builder draft saved in this browser, or null. */
function readDraft() {
  try {
    return JSON.parse(localStorage.getItem(DKEY));
  } catch (e) {
    return null;
  }
}
/** Save the open game as the builder draft in this browser. */
function saveDraft() {
  try {
    localStorage.setItem(DKEY, JSON.stringify({ saved: Date.now(), game: G }));
  } catch (e) {}
}
/** File name for downloading the open game. */
const fname = () =>
  ((G.meta.title || 'battle') + ' ' + (G.meta.date || ''))
    .trim()
    .replace(/[^\w-]+/g, '-')
    .toLowerCase() + '.json';
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(G));
    $('#xmsg').innerHTML = '<p class="hint">Copied to the clipboard.</p>';
  } catch (e) {
    $('#xmsg').innerHTML = '<p class="hint">Copy was blocked; use Show JSON and copy it by hand.</p>';
  }
};
$('#show').onclick = () => {
  const t = $('#xout');
  t.classList.toggle('hide');
  t.value = JSON.stringify(G, null, 1);
};
$('#dl').onclick = async () => {
  try {
    if (['a', 'b'].some(s => G.sides[s] && G.sides[s].list && !G.sides[s].snapshot))
      try {
        GameSnapshot.fromLibrary(G, await Library.load()); // today's datasheets go with the file
      } catch (e) {
        /* library didn't load: download without a snapshot */
      }
    await DL.save({ filename: fname(), data: JSON.stringify(G, null, 1) });
    $('#xmsg').innerHTML = '<p class="hint">Saved.</p>';
  } catch (e) {
    $('#xmsg').innerHTML = '<p class="hint">The download didn\'t go through. Copy JSON works too.</p>';
  }
};
/** Load a game from JSON text; report success or the problem in the element `where`. */
function imp(text, where) {
  try {
    const g = JSON.parse(text);
    load(g);
    saveDraft();
    where.innerHTML = '<p class="hint">Loaded.</p>';
    setView('watch');
  } catch (e) {
    where.innerHTML = `<div class="msg">${esc(e.message)}</div>`;
  }
}
$('#file').onchange = e => {
  const f = e.target.files[0];
  if (!f) return;
  f.text().then(t => imp(t, $('#imsg')));
};
$('#loadp').onclick = () => imp($('#paste').value, $('#imsg'));
$('#orig').onclick = () => {
  load(clone(SEED));
  setView('watch');
};
$('#newsame').onclick = () => {
  const g = clone(G),
    f0 = g.frames[0];
  f0.events = [];
  f0.say = [];
  f0.vp = [0, 0];
  f0.obj = [];
  f0.round = 0;
  f0.turn = '';
  f0.phase = 'Deployment';
  Object.entries(f0.units).forEach(([k, s]) => {
    const u = g.units.find(x => x.id === k);
    if (u) {
      s.w = u.w;
      s.m = u.m;
    }
  });
  g.frames = [f0];
  g.damage = [];
  delete g.rounds;
  g.meta = Object.assign({}, g.meta, {
    id: BattleFormat.slug(new Date().toISOString().slice(0, 10) + ' new game'),
    title: 'New game',
    date: new Date().toISOString().slice(0, 10),
    result: null,
    source: 'Built in the replay builder.',
  });
  load(g);
  saveDraft();
  setView('edit');
};
$('#newblank').onclick = () => {
  load({
    format: 'battle-replay',
    version: 1,
    meta: {
      title: 'New game',
      date: new Date().toISOString().slice(0, 10),
      source: 'Built in the replay builder.',
    },
    sides: { a: { faction: 'Side A', color: '#6f8a2a' }, b: { faction: 'Side B', color: '#b98a1f' } },
    board: {
      w: 60,
      h: 44,
      zones: {
        a: [
          [0, 32],
          [60, 32],
          [60, 44],
          [0, 44],
        ],
        b: [
          [0, 0],
          [60, 0],
          [60, 12],
          [0, 12],
        ],
      },
      objectives: [],
      terrain: [],
      solid: [],
    },
    units: [],
    frames: [{ round: 0, phase: 'Deployment' }],
  });
  saveDraft();
  setView('edit');
};
