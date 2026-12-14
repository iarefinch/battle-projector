/**
 * 2D board: static layer (mat, terrain, zones, objectives), units, effects,
 * scoreboard, play-by-play feed and army rosters.
 */
const pts = a => a.map(q => q[0] + ',' + q[1]).join(' ');
/**
 * Draw the parts of the 2D board that never change during a game: mat, grid, deployment zones,
 * terrain, line-of-sight blockers and objectives.
 */
function drawStatic() {
  const b = G.board;
  $('#map').setAttribute('viewBox', `-0.5 -0.5 ${b.w + 1} ${b.h + 1}`);
  $('.fig').style.aspectRatio = `${b.w + 1}/${b.h + 1}`;
  let h = '';
  const anyImg = !!(b.image && b.image.src) || G.frames.some(f => f.image);
  $('#vp').classList.toggle('hide', !anyImg);
  $('#vp').setAttribute('aria-pressed', showPhoto);
  const ph = anyImg && showPhoto;
  $('#map').classList.toggle('ph', ph);
  lastImg = null;
  $('#gp').innerHTML = '';
  h += `<rect class="mat" width="${b.w}" height="${b.h}" rx=".3"${ph ? ' fill-opacity="0"' : ''}/>`;
  if (!ph) for (let x = 6; x < b.w; x += 6) h += `<line class="gl" x1="${x}" y1="0" x2="${x}" y2="${b.h}"/>`;
  if (!ph) for (let y = 6; y < b.h; y += 6) h += `<line class="gl" x1="0" y1="${y}" x2="${b.w}" y2="${y}"/>`;
  for (const s in b.zones) h += `<polygon class="zone" points="${pts(b.zones[s])}" fill="${col(s)}"/>`;
  b.terrain.forEach(
    t =>
      (h += `<polygon class="t-${esc(t.kind || 'ruin')}" points="${pts(t.poly)}"><title>${esc(t.label || '')}</title></polygon>`),
  );
  b.solid.forEach(s => (h += `<polygon class="solid" points="${pts(s)}"/>`));
  b.objectives.forEach(o => (h += `<circle class="orng" cx="${o.x}" cy="${o.y}" r="3.8"/>`));
  $('#gs').innerHTML = h;
  $('#na').textContent = G.sides.a.faction;
  $('#nb').textContent = G.sides.b.faction;
  const r = G.meta.result;
  $('#title').textContent =
    r && r.score
      ? `${G.sides.a.faction} ${r.score[0]} – ${r.score[1]} ${G.sides.b.faction}`
      : G.meta.title || 'Battle replay';
  $('#subtitle').textContent = [
    G.meta.date,
    G.meta.mission,
    [G.meta.deployment, G.meta.layout].filter(Boolean).join(', '),
    G.meta.source,
  ]
    .filter(Boolean)
    .join(' · ');
}
/** Ease-in-out curve for movement; jumps straight to the end when reduced motion is on. */
const ease = t => (RM ? 1 : t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
/**
 * Time window [start, end] (as progress 0..1) in which event i of n is animated, so a frame's
 * events play one after another.
 */
function evWin(i, n) {
  const st = 0.22 + (0.7 * i) / n;
  return [st, st + 0.7 / n + 0.12];
}
/** Progress used for drawing: the builder shows each frame finished unless it is playing. */
function liveP() {
  return playing || view !== 'edit' ? p : 1;
}
/**
 * Where a unit is drawn right now: moving from last frame's position to this frame's during the
 * first 30% of the frame. Units arriving from reserve appear in place.
 */
function posNow(id) {
  const c = F().units[id],
    pr = fi > 0 ? G.frames[fi - 1].units[id] : null;
  if (!c) return null;
  if (drag && drag.id === id) return { x: c.x, y: c.y };
  const e = ease(Math.min(1, liveP() / 0.3));
  return pr && !pr.r && !c.r
    ? { x: pr.x + (c.x - pr.x) * e, y: pr.y + (c.y - pr.y) * e }
    : { x: c.x, y: c.y };
}
/** Progress at which a destroyed unit fades out: when its kill event plays. */
function killTime(id) {
  const f = F(),
    i = f.events.findIndex(e => e.k === 'kill' && e.u === id);
  return i < 0 ? 0.85 : evWin(i, f.events.length)[0];
}
/** Draw every unit token: base, wound ring, label, and fading for destroyed units. */
function drawUnits() {
  const f = F(),
    q = liveP();
  let h = '';
  G.units.forEach(u => {
    const c = f.units[u.id];
    if (!c || c.r) return;
    const pr = fi > 0 ? G.frames[fi - 1].units[u.id] : null;
    const dyingNow = c.w <= 0 && pr && pr.w > 0 && !pr.r;
    if (c.w <= 0 && !dyingNow) return;
    const pos = posNow(u.id);
    let op = 1;
    if (!pr || pr.r) op = ease(Math.min(1, q / 0.3));
    const kt = dyingNow ? killTime(u.id) : 2;
    if (q >= kt) op = Math.max(0.35, 1 - (q - kt) * 2.5);
    const w = q < 0.55 && pr ? pr.w : c.w,
      r = Math.max(0.6, u.r * 0.8),
      C = 2 * Math.PI * (r + 0.3),
      fr = Math.max(0, Math.min(1, w / u.w));
    const hc = fr > 0.5 ? 'var(--ok)' : fr > 0.25 ? 'var(--warn)' : 'var(--bad)';
    h += `<g class="unit${sel === u.id ? ' sel' : ''}" data-id="${esc(u.id)}" transform="translate(${pos.x.toFixed(2)} ${pos.y.toFixed(2)})" opacity="${op.toFixed(2)}"><title>${esc(u.name)}</title>
  <circle r="${(r + 0.3).toFixed(2)}" class="hb"/><circle r="${(r + 0.3).toFixed(2)}" class="hp" stroke="${hc}" stroke-dasharray="${(C * fr).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90)"/>
  <circle r="${r.toFixed(2)}" fill="${col(u.side)}" class="body"/>
  <text class="ul" y="${(Math.min(1.05, r * 0.6) * 0.36).toFixed(2)}" font-size="${Math.min(1.05, r * 0.6).toFixed(2)}">${esc(u.label)}</text>
  ${q >= kt ? `<path class="dead" d="M${-r * 0.7} ${-r * 0.7}L${r * 0.7} ${r * 0.7}M${r * 0.7} ${-r * 0.7}L${-r * 0.7} ${r * 0.7}"/>` : ''}</g>`;
  });
  $('#gu').innerHTML = h;
  const o = G.board.objectives
    .map((ob, i) => {
      const cc = (q < 0.85 && fi > 0 ? G.frames[fi - 1].obj : f.obj)[i];
      return `<circle class="obj" cx="${ob.x}" cy="${ob.y}" r=".85" fill="${cc ? col(cc) : 'var(--mat)'}"><title>${esc(ob.name || 'Objective')}${cc ? ' · held by ' + esc(fac(cc)) : ''}</title></circle>`;
    })
    .join('');
  $('#go').innerHTML = o;
}
/**
 * Draw this frame's events on the board as they play: move trails, shot lines, charge arrows and
 * fight markers.
 */
function drawFx() {
  const f = F(),
    n = f.events.length || 1,
    q = liveP(),
    all = !playing && q >= 1;
  let h = '',
    t = '';
  f.events.forEach((e, i) => {
    const c = col(e.side || (U[e.u] && U[e.u].side));
    if (e.k === 'move' && e.from && e.to)
      t += `<line class="trail" stroke="${c}" x1="${e.from[0]}" y1="${e.from[1]}" x2="${e.to[0]}" y2="${e.to[1]}"/>`;
    const [st, en] = evWin(i, n);
    if (!all && (q < st || q > en)) return;
    const a = posNow(e.u),
      b = e.t ? posNow(e.t) : null,
      lab = (x, y, s) =>
        `<text class="lab" x="${Math.max(5, Math.min(G.board.w - 5, x)).toFixed(2)}" y="${Math.max(1.2, y).toFixed(2)}">${esc(s)}</text>`;
    if (e.k === 'shoot' && a && b)
      h += `<line class="shot" stroke="${c}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/><circle class="hit" stroke="${c}" cx="${b.x}" cy="${b.y}" r="${(U[e.t].r * 0.8 + 0.9).toFixed(2)}"/>`;
    else if (e.k === 'charge' && e.from) {
      const to = e.to || (b ? [b.x, b.y] : e.from);
      h += `<line class="chg${e.ok === false ? ' fail' : ''}" stroke="${c}" marker-end="url(#arr)" x1="${e.from[0]}" y1="${e.from[1]}" x2="${to[0]}" y2="${to[1]}"/>`;
      if (e.ok === false) h += lab(to[0], to[1] - 1.6, 'Failed charge');
      else if (e.hi) h += lab(to[0], to[1] - 1.6, 'Heroic Intervention');
    } else if (e.k === 'fight' && a && b) {
      const mx = (a.x + b.x) / 2,
        my = (a.y + b.y) / 2;
      let d = '';
      for (let k = 0; k < 16; k++) {
        const R = k % 2 ? 0.45 : 1.2,
          an = (k * Math.PI) / 8;
        d += (k ? 'L' : 'M') + (mx + R * Math.cos(an)).toFixed(2) + ' ' + (my + R * Math.sin(an)).toFixed(2);
      }
      h += `<path class="fight" d="${d}Z"/>`;
    } else if (e.k === 'kill' && a) h += lab(a.x, a.y - U[e.u].r - 1, 'Destroyed');
    else if ((e.k === 'strat' || e.k === 'ability') && a) {
      const r = U[e.u].r * 0.8 + 1;
      h +=
        `<circle class="ring" stroke="${c}" cx="${a.x}" cy="${a.y}" r="${r.toFixed(2)}"/>` +
        lab(a.x, a.y - r - 0.5, e.name || '');
    } else if (e.k === 'explode' && a)
      h += `<circle class="boom" cx="${a.x}" cy="${a.y}" r="3"/>` + lab(a.x, a.y - 3.4, 'Explodes');
    else if (e.k === 'arrive' && a)
      h +=
        `<circle class="ring" stroke="${c}" cx="${a.x}" cy="${a.y}" r="${(U[e.u].r * 0.8 + 1.2).toFixed(2)}"/>` +
        lab(a.x, a.y - U[e.u].r - 1.6, 'Arrives');
  });
  $('#gt').innerHTML = t;
  $('#gf').innerHTML = h;
}
/** How many commentary lines of this frame are revealed so far. */
function shown() {
  const L = lines(fi);
  return (!playing && p >= 1) || view === 'edit'
    ? L.length
    : Math.min(L.length, Math.floor((p * L.length) / 0.9) + 1);
}
/** How many of the newest lines the feed shows while watching; older ones fade and go (Full log shows all). */
const FEED_KEEP = 4;
/** One feed line; `age` 0 is the newest, higher ages fade. */
const feedLine = (s, cls) => `<p class="w-${s.who}${cls}">${lineHtml(s)}</p>`;
/** Every line so far, under its frame heading (the Full log). */
function feedLog(k) {
  let h = '';
  for (let i = 0; i <= fi; i++) {
    const Ls = lines(i),
      m = i < fi ? Ls.length : k;
    h +=
      `<h4 data-f="${i}" class="${i === fi ? 'cur' : ''}">${esc(ftitle(G.frames[i]))}</h4>` +
      Ls.slice(0, m)
        .map((s, j) => feedLine(s, i === fi && j === m - 1 && playing ? ' new' : ''))
        .join('');
  }
  return h;
}
/**
 * The newest few lines, older ones fading. Paused, the whole current frame stays readable even if
 * it has more lines than that.
 */
function feedLatest(k) {
  const recent = [];
  for (let i = fi; i >= 0 && recent.length < FEED_KEEP + 8; i--) {
    const Ls = lines(i).slice(0, i === fi ? k : undefined);
    for (let j = Ls.length - 1; j >= 0; j--) recent.push({ s: Ls[j], i, newest: i === fi && j === Ls.length - 1 });
  }
  const keep = playing ? FEED_KEEP : Math.max(FEED_KEEP, Math.min(k, lines(fi).length));
  const show = recent.slice(0, keep).reverse();
  return (
    `<h4 class="cur">${esc(ftitle(G.frames[fi]))}</h4>` +
    show
      .map((x, n) => {
        const age = show.length - 1 - n;
        const fade = x.i === fi && !playing ? 0 : Math.min(age, FEED_KEEP - 1);
        return feedLine(x.s, ` age-${fade}${x.i !== fi ? ' prev' : ''}${x.newest && playing ? ' new' : ''}`);
      })
      .join('')
  );
}
/** Update the scoreboard, phase label and lower-third commentary for the current moment. */
function drawText() {
  const f = F(),
    q = liveP(),
    pv = fi > 0 ? G.frames[fi - 1] : f,
    vp = q < 0.85 ? pv.vp : f.vp;
  $('#vpa').textContent = vp[0];
  $('#vpb').textContent = vp[1];
  $('#rnd').textContent = f.round ? 'Round ' + f.round : 'Pre-game';
  $('#ph').textContent = (f.turn ? fac(f.turn) + ' · ' : '') + (f.phase || '');
  const L = lines(fi),
    k = shown();
  const cur = L[k - 1];
  $('#cap').textContent = cur ? lineText(cur) : '';
  $('#tag').textContent = cur ? (SPEAKER[cur.who] || {}).short || '' : '';
  $('#tag').className = 'tag' + (cur ? ' ' + cur.who : '');
  $('#flab').textContent = `${fi + 1} / ${G.frames.length}`;
  $('#scrub').value = fi;
  $('#play').textContent = playing ? 'Pause' : fi >= G.frames.length - 1 && p >= 1 ? 'Replay' : 'Play';
  const key = fi + ':' + k + ':' + G.frames.length;
  if (key !== feedKey) {
    feedKey = key;
    const fd = $('#feed');
    fd.innerHTML = fullLog ? feedLog(k) : feedLatest(k);
    fd.classList.toggle('log', fullLog);
    const c = fd.querySelector('h4.cur');
    if (fullLog && c) fd.scrollTop = playing ? fd.scrollHeight : c.offsetTop - fd.offsetTop - 8;
    document
      .querySelectorAll('#ticks button')
      .forEach(b => b.classList.toggle('on', +b.dataset.r === F().round));
    drawArmies();
    drawUnitCard();
  }
}
/** Update both army rosters: wounds left, in reserve or destroyed. */
function drawArmies() {
  const f = F();
  $('#armies').innerHTML = ['a', 'b']
    .map(
      s =>
        `<div class="panel"><h3 style="color:${col(s)}">${esc(fac(s))}</h3><ul class="roster">` +
        G.units
          .filter(u => u.side === s)
          .map(u => {
            const c = f.units[u.id];
            const w = c ? Math.max(0, c.w) : 0,
              gone = c && c.w <= 0,
              fr = w / u.w;
            const st = !c ? 'not yet on' : gone ? 'destroyed' : c.r ? 'in reserve' : `${w}/${u.w} W`;
            return `<li data-id="${esc(u.id)}" class="${sel === u.id ? 'sel ' : ''}${gone ? 'gone' : ''}"><span class="chip" style="background:${col(s)}">${esc(u.label)}</span><span><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.name)}</span><span class="bar"><i style="width:${(fr * 100).toFixed(0)}%;background:${fr > 0.5 ? 'var(--ok)' : fr > 0.25 ? 'var(--warn)' : 'var(--bad)'}"></i></span></span><span class="st">${st}</span></li>`;
          })
          .join('') +
        '</ul></div>',
    )
    .join('');
}
/** Photo for the current frame: the latest frame up to now that has one, else the board image. */
function curImg() {
  if (!showPhoto) return null;
  for (let i = fi; i >= 0; i--) if (G.frames[i].image) return G.frames[i].image;
  return (G.board.image && G.board.image.src) || null;
}
/** Put the current photo behind the 2D board (only when it changes). */
function drawPhoto() {
  const im = curImg();
  if (im === lastImg) return;
  lastImg = im;
  const b = G.board;
  $('#gp').innerHTML = im
    ? `<image href="${im}" x="0" y="0" width="${b.w}" height="${b.h}" preserveAspectRatio="none"/>`
    : '';
}
/** Redraw everything that changes over time (2D or 3D, text, rosters, feed). */
function render() {
  if (view3d) {
    if (T)
      try {
        update3d();
      } catch (e) {
        fail3d(e);
      }
  } else {
    drawPhoto();
    drawUnits();
    drawFx();
  }
  drawText();
}
/** Leave the 3D view after an error, say so briefly, and return to 2D. */
function fail3d(e) {
  view3d = false;
  $('#map').classList.remove('hide');
  $('#three').classList.add('hide');
  $('#cams').classList.add('hide');
  $('#v2').setAttribute('aria-pressed', true);
  $('#v3').setAttribute('aria-pressed', false);
  const m = $('#msg3');
  m.textContent = '3D view error: ' + ((e && e.message) || e) + '. Back to 2D.';
  m.classList.remove('hide');
  setTimeout(() => m.classList.add('hide'), 6000);
  lastImg = null;
  drawPhoto();
  drawUnits();
  drawFx();
}
/** Set up the frame slider and the round shortcut buttons for the loaded game. */
function buildScrub() {
  const s = $('#scrub');
  s.max = G.frames.length - 1;
  const rs = [...new Set(G.frames.map(f => f.round))];
  $('#ticks').innerHTML = rs
    .map(
      r =>
        `<button data-f="${G.frames.findIndex(f => f.round === r)}" data-r="${r}">${r ? 'Round ' + r : 'Deploy'}</button>`,
    )
    .join('');
}
