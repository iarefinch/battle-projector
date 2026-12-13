/**
 * Builder tab: edit frames, events, commentary and unit positions by hand.
 */
function opts(a, v) {
  return a
    .map(
      o =>
        `<option value="${esc(o[0])}"${String(o[0]) === String(v) ? ' selected' : ''}>${esc(o[1])}</option>`,
    )
    .join('');
}
/**
 * Build the Builder panel for the current frame: round, turn, phase, scores, objectives,
 * the selected unit, events and commentary, with handlers that edit the game in place.
 */
function drawEditor() {
  const f = F(),
    uo = [['', '—'], ...G.units.map(u => [u.id, `${u.label} · ${u.name}`])],
    s = sel && U[sel] ? U[sel] : null,
    c = s ? f.units[s.id] : null;
  $('#editp').innerHTML =
    `<h2>Builder</h2><p class="hint">Phase ${fi + 1} of ${G.frames.length}. Drag units on the map to move them; tap one to edit it. Changes apply to this phase; a new phase copies this one.</p>
 <div class="row" style="margin-top:10px"><button class="btn pri" id="addf">+ Next phase</button><button class="btn" id="delf">Delete phase</button></div>
 <div class="box form"><div class="row">
  <label>Round<input class="w70" type="number" min="0" id="fr" value="${f.round}"></label>
  <label>Turn<select id="ft">${opts(
    [
      ['', '—'],
      ['a', fac('a')],
      ['b', fac('b')],
    ],
    f.turn,
  )}</select></label>
  <label>Phase<select id="fp">${opts(
    PH.map(x => [x, x]),
    f.phase,
  )}</select></label></div>
  <div class="row"><label>${esc(fac('a'))} VP<input class="w70" type="number" id="va" value="${f.vp[0]}"></label><label>${esc(fac('b'))} VP<input class="w70" type="number" id="vb" value="${f.vp[1]}"></label></div>
  <div class="row">${G.board.objectives
    .map(
      (o, i) =>
        `<label>${esc(o.name || 'Objective ' + (i + 1))}<select data-o="${i}">${opts(
          [
            ['', 'Nobody'],
            ['a', fac('a')],
            ['b', fac('b')],
          ],
          f.obj[i] || '',
        )}</select></label>`,
    )
    .join('')}</div></div>
 <div class="box form"><h3>${s ? esc(s.name) : 'No unit selected'}</h3>${
   s
     ? c
       ? `<div class="row">
  <label>Wounds left<input class="w70" type="number" min="0" max="${s.w}" id="uw" value="${c.w}"></label><label>Models<input class="w70" type="number" min="0" id="um" value="${c.m ?? s.m}"></label>
  <label style="flex-direction:row;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" id="ur"${c.r ? ' checked' : ''} style="min-height:auto;width:20px;height:20px"> In reserve</label></div>
  <div class="row"><label>Destroyed by<select id="kb">${opts(uo, '')}</select></label><button class="btn" id="kill">Mark destroyed</button></div>`
       : `<p class="hint">Not on the table in this phase.</p><button class="btn" id="deploy">Place on table</button>`
     : '<p class="hint">Tap a unit on the map or in the army lists.</p>'
 }</div>
 <div class="box form"><h3>Events in this phase</h3><ul class="evl">${f.events.map((e, i) => `<li><span>${esc(evText(e))}</span><button class="btn" data-del="${i}">Remove</button></li>`).join('') || '<li class="hint">None yet.</li>'}</ul>
  <div class="row"><label>What<select id="ek">${opts(
    KINDS.map(k => [k, k]),
    'shoot',
  )}</select></label><label>Unit<select id="eu">${opts(uo, sel || '')}</select></label><label>Target<select id="et">${opts(uo, '')}</select></label></div>
  <div class="row"><label>Wounds<input class="w70" type="number" min="0" id="ed"></label><label style="flex:1">Name or note<input id="en" placeholder="e.g. Disgustingly Resilient"></label><button class="btn pri" id="adde">Add</button></div></div>
 <div class="box form"><h3>Commentary</h3><p class="hint">One line per row. Leave empty to have lines written from the events.</p><textarea id="say">${esc(f.say.join('\n'))}</textarea><div class="row"><button class="btn" id="autos">Write from events</button></div></div>
 <div class="box form"><h3>Units</h3><div class="row"><label style="flex:1">Name<input id="nn" placeholder="e.g. Plague Marines"></label><label>Label<input class="w70" id="nl" maxlength="5" placeholder="PM"></label><label>Side<select id="ns">${opts(
   [
     ['a', fac('a')],
     ['b', fac('b')],
   ],
   'a',
 )}</select></label></div>
  <div class="row"><label>Wounds<input class="w70" type="number" id="nw" value="10"></label><label>Models<input class="w70" type="number" id="nm" value="5"></label><label>Points<input class="w70" type="number" id="np" value="0"></label><label>Footprint radius (")<input class="w70" type="number" step=".5" id="nr" value="1.5"></label><button class="btn pri" id="addu">Add unit</button></div>
  ${s ? `<button class="btn" id="delu">Remove ${esc(s.label)} from the game</button>` : ''}</div>`;
  const E = $('#editp'),
    on = (id, ev, fn) => {
      const el = E.querySelector('#' + id);
      if (el) el[ev] = fn;
    };
  on('fr', 'onchange', e => {
    f.round = +e.target.value;
    changed();
  });
  on('ft', 'onchange', e => {
    f.turn = e.target.value;
    changed();
  });
  on('fp', 'onchange', e => {
    f.phase = e.target.value;
    changed();
  });
  on('va', 'onchange', e => {
    f.vp[0] = +e.target.value;
    changed();
  });
  on('vb', 'onchange', e => {
    f.vp[1] = +e.target.value;
    changed();
  });
  E.querySelectorAll('[data-o]').forEach(
    x =>
      (x.onchange = e => {
        f.obj[+x.dataset.o] = e.target.value;
        changed();
      }),
  );
  on('uw', 'onchange', e => {
    c.w = Math.max(0, +e.target.value);
    changed();
  });
  on('um', 'onchange', e => {
    c.m = +e.target.value;
    changed();
  });
  on('ur', 'onchange', e => {
    c.r = e.target.checked ? 1 : 0;
    changed();
  });
  on('kill', 'onclick', () => {
    c.w = 0;
    c.m = 0;
    const by = E.querySelector('#kb').value;
    f.events.push(Object.assign({ k: 'kill', u: s.id }, by ? { by } : {}));
    changed();
  });
  on('deploy', 'onclick', () => {
    f.units[s.id] = { x: G.board.w / 2, y: s.side === 'a' ? G.board.h - 6 : 6, w: s.w, m: s.m, r: 0 };
    changed();
  });
  E.querySelectorAll('[data-del]').forEach(
    b =>
      (b.onclick = () => {
        f.events.splice(+b.dataset.del, 1);
        changed();
      }),
  );
  on('adde', 'onclick', () => {
    const k = E.querySelector('#ek').value,
      u = E.querySelector('#eu').value,
      t = E.querySelector('#et').value,
      d = +E.querySelector('#ed').value,
      n = E.querySelector('#en').value.trim();
    const e = { k };
    if (u) e.u = u;
    if (t) e.t = t;
    if (d) e.dmg = d;
    if (n) e.name = n;
    if (k === 'strat' && u) e.side = U[u].side;
    if (k === 'charge' && u && f.units[u]) {
      const pv = fi > 0 && G.frames[fi - 1].units[u];
      e.from = pv && !pv.r ? [pv.x, pv.y] : [f.units[u].x, f.units[u].y];
      e.to = [f.units[u].x, f.units[u].y];
    }
    if (k === 'kill' && u && f.units[u]) {
      f.units[u].w = 0;
      f.units[u].m = 0;
      if (t) {
        e.by = t;
        delete e.t;
      }
    }
    if (d && t && f.units[t] && (k === 'shoot' || k === 'fight'))
      f.units[t].w = Math.max(0, f.units[t].w - d);
    f.events.push(e);
    changed();
  });
  on('say', 'onchange', e => {
    f.say = e.target.value
      .split('\n')
      .map(x => x.trim())
      .filter(Boolean);
    changed();
  });
  on('autos', 'onclick', () => {
    f.say = autoSay(Object.assign({}, f, { say: [] }), fi);
    changed();
  });
  on('addf', 'onclick', () => {
    const ni = PH.indexOf(f.phase),
      nf = {
        round: f.round,
        turn: f.turn,
        phase: PH[Math.min(PH.length - 1, ni + 1)] || 'Movement',
        vp: [...f.vp],
        obj: [...f.obj],
        units: clone(f.units),
        events: [],
        say: [],
      };
    nf.units = Object.fromEntries(Object.entries(nf.units).filter(([, v]) => v.w > 0));
    G.frames.splice(fi + 1, 0, nf);
    fi++;
    buildScrub();
    changed();
  });
  on('delf', 'onclick', () => {
    if (G.frames.length < 2) return;
    G.frames.splice(fi, 1);
    fi = Math.min(fi, G.frames.length - 1);
    buildScrub();
    changed();
  });
  on('addu', 'onclick', () => {
    const n = E.querySelector('#nn').value.trim();
    if (!n) return;
    let id = (E.querySelector('#nl').value.trim() || n.slice(0, 4)).toUpperCase(),
      base = id,
      k = 2;
    while (U[id]) id = base + k++;
    const u = {
      id,
      name: n,
      label: E.querySelector('#nl').value.trim() || id.slice(0, 4),
      side: E.querySelector('#ns').value,
      w: +E.querySelector('#nw').value || 1,
      m: +E.querySelector('#nm').value || 1,
      pts: +E.querySelector('#np').value || 0,
      r: +E.querySelector('#nr').value || 1.5,
    };
    G.units.push(u);
    U[id] = u;
    for (let i = fi; i < G.frames.length; i++)
      G.frames[i].units[id] = {
        x: G.board.w / 2,
        y: u.side === 'a' ? G.board.h - 6 : 6,
        w: u.w,
        m: u.m,
        r: 0,
      };
    sel = id;
    changed();
  });
  on('delu', 'onclick', () => {
    const id = s.id;
    G.units = G.units.filter(u => u.id !== id);
    delete U[id];
    G.frames.forEach(fr => {
      delete fr.units[id];
      fr.events = fr.events.filter(e => e.u !== id && e.t !== id);
    });
    sel = null;
    changed();
  });
}
/** One-line description of an event, used in the builder event list. */
function evText(e) {
  const u = nm(e.u),
    t = e.t ? nm(e.t) : '';
  return (
    ({
      move: `${u} moves`,
      arrive: `${u} arrives`,
      shoot: `${u} shoots ${t}`,
      charge: `${u} ${e.ok === false ? 'fails charge on' : 'charges'} ${t}`,
      fight: `${u} fights ${t}`,
      kill: `${u} destroyed${e.by ? ' by ' + nm(e.by) : ''}`,
      strat: `${e.name || 'Stratagem'}${e.u ? ' on ' + u : ''}`,
      ability: `${u}: ${e.name || ''}`,
      explode: `${u} explodes`,
      leave: `${u} leaves`,
      note: e.name || 'Note',
    }[e.k] || e.k) + (e.dmg ? ` (${e.dmg} W)` : '')
  );
}
/** After any edit: save the draft, redraw, and rebuild the builder panel. */
function changed() {
  feedKey = '';
  resetBooth();
  saveDraft();
  render();
  if (view === 'edit') drawEditor();
}
