/**
 * Commentary for the replay, in two voices the viewer can switch between:
 *  - 'booth': the commentators (js/commentator/), play-by-play, analyst and rules corner,
 *    worked out from the events, with the dictionary for the rules corner;
 *  - 'report': the file's own hand-written lines, or plain lines from the events when it has none.
 * A line is a string (report) or { who, text } (booth); lineText/lineHtml show either.
 */
const VOICE_KEY = 'battle-projector-voice';
let voice = (() => {
  try {
    return localStorage.getItem(VOICE_KEY) || 'booth';
  } catch {
    return 'booth';
  }
})();
let BOOK = null, // the dictionary, once loaded
  booth = null; // the commentators for the current game (rebuilt after edits)

/** Forget the booth commentary, after loading or editing a game. */
function resetBooth() {
  booth = null;
}
/** The commentators for the current game, built on first use. */
function boothFor() {
  if (!booth) booth = Commentator.create(G, { book: BOOK });
  return booth;
}
/** Load the dictionary once (for the rules corner), then refresh the commentary. */
function loadBook() {
  if (BOOK || !window.Dictionary) return;
  Dictionary.load(p => fetch(p).then(r => (r.ok ? r.json() : Promise.reject(new Error(p)))))
    .then(b => {
      BOOK = b;
      resetBooth();
      feedKey = '';
      if (G) render();
    })
    .catch(() => {}); // no rules corner without it; the rest still works
}
/** Switch between 'booth' and 'report'. */
function setVoice(v) {
  voice = v;
  try {
    localStorage.setItem(VOICE_KEY, v);
  } catch {}
  document.querySelectorAll('#voice button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.voice === v)));
  feedKey = '';
  render();
}
const SPEAKER = { caller: 'Play-by-play', analyst: 'Analyst', rules: 'Rules corner' };
/** A line as plain text. */
const lineText = x => (typeof x === 'string' ? x : x.who === 'caller' ? x.text : `${SPEAKER[x.who]}: ${x.text}`);
/** A line as feed HTML. */
const lineHtml = x =>
  typeof x === 'string' ? esc(x) : `<b class="who">${esc(SPEAKER[x.who])}</b> ${esc(x.text)}`;

/**
 * Automatic commentary: turns a frame's events into plain lines
 * when the file has no hand-written 'say' lines.
 */
function autoSay(f, i) {
  const out = [],
    mv = f.events.filter(e => e.k === 'move').map(e => nm(e.u));
  if (mv.length) out.push(list(mv) + (mv.length > 1 ? ' move.' : ' moves.'));
  f.events.forEach(e => {
    const u = nm(e.u),
      t = nm(e.t);
    const s = {
      arrive: `${u} arrives from reserve.`,
      shoot: `${u} shoots ${t}${e.dmg ? `: ${e.dmg} wound${e.dmg > 1 ? 's' : ''}` : ''}.`,
      charge:
        e.ok === false
          ? `${u} fails the charge into ${t}.`
          : e.hi
            ? `${u} Heroically Intervenes into ${t}.`
            : `${u} charges ${t}${e.roll ? ` (rolled ${e.roll})` : ''}.`,
      fight: `${u} fights ${t}${e.dmg ? `: ${e.dmg} wound${e.dmg > 1 ? 's' : ''}` : ''}.`,
      kill: `${u} is destroyed${e.by && U[e.by] ? ` by ${nm(e.by)}` : ''}!`,
      strat: `${fac(e.side || (U[e.u] && U[e.u].side))}: ${e.name}${e.u ? ` on ${u}` : ''}${e.cp ? ` (${e.cp} CP)` : ''}.`,
      ability: `${u}: ${e.name || 'ability'}.`,
      explode: `${u} explodes!`,
      leave: `${u} leaves the battlefield.`,
      note: e.name || '',
    }[e.k];
    if (s) out.push(s);
  });
  const pv = G.frames[i - 1];
  if (pv && (pv.vp[0] !== f.vp[0] || pv.vp[1] !== f.vp[1]))
    out.push(`Score: ${fac('a')} ${f.vp[0]}, ${fac('b')} ${f.vp[1]}.`);
  if (!out.length) out.push(ftitle(f) + '.');
  return out;
}
/** Join names as "A, B and C". */
function list(a) {
  return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
}
/** Commentary lines for frame i: the file's own lines, or generated ones when it has none. */
const lines = i => {
  if (voice === 'booth' && window.Commentator) return boothFor().frame(i);
  const f = G.frames[i];
  return f.say.length ? f.say : autoSay(f, i);
};
