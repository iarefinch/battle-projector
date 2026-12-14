/**
 * Commentary for the replay. The viewer picks any mix of four kinds of line:
 *  - caller:  Rex Varga, the action commentator (play-by-play)
 *  - analyst: Mina Holt, the analysis commentator (odds, points, score swings, round wrap-ups)
 *  - rules:   Mina's rules corner (what a stratagem, rule or enhancement does, once per game)
 *  - report:  the battle report's own hand-written lines (or plain lines from the events if it has none)
 * The first three come from js/commentator/, with the rules from js/dictionary.js. Every line is
 * { who, text }. The choice is kept in this browser.
 */
const KINDS_KEY = 'battle-projector-voices';
const COMMENTARY_KINDS = ['caller', 'analyst', 'rules', 'report'];
const SPEAKER = {
  ...((window.CommentatorVoices && CommentatorVoices.SPEAKERS) || {}),
  report: { name: 'Battle report', short: 'Report', initials: 'BR', label: 'Battle report' },
};
let voices = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KINDS_KEY));
    if (Array.isArray(v) && v.some(k => COMMENTARY_KINDS.includes(k))) return new Set(v);
  } catch {}
  return new Set(['caller', 'analyst', 'rules']);
})();
let BOOK = null, // every rule, once loaded (for the rules corner and the unit card)
  booth = null, // the commentators for the current game (rebuilt after edits)
  fullLog = false; // feed shows every line, not just the newest few

/** Forget the booth commentary, after loading or editing a game. */
function resetBooth() {
  booth = null;
}
/** The commentators for the current game, built on first use. */
function boothFor() {
  if (!booth) booth = Commentator.create(G, { book: BOOK });
  return booth;
}
/** Load the rules once (for the rules corner), then refresh the commentary. */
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
/** Turn one kind of commentary on or off (at least one stays on). */
function toggleVoice(kind) {
  if (voices.has(kind)) {
    if (voices.size > 1) voices.delete(kind);
  } else voices.add(kind);
  try {
    localStorage.setItem(KINDS_KEY, JSON.stringify([...voices]));
  } catch {}
  showVoices();
  feedKey = '';
  render();
}
/** Show which kinds are on, in the commentary panel. */
function showVoices() {
  document.querySelectorAll('#voices button').forEach(b => b.setAttribute('aria-pressed', String(voices.has(b.dataset.kind))));
  const log = $('#fulllog');
  if (log) log.setAttribute('aria-pressed', String(fullLog));
}
/** Set up the commentary panel's controls. */
function initVoices() {
  document.querySelectorAll('#voices button').forEach(b => (b.onclick = () => toggleVoice(b.dataset.kind)));
  $('#fulllog').onclick = () => {
    fullLog = !fullLog;
    showVoices();
    feedKey = '';
    render();
  };
  showVoices();
}
/** The lines for frame i, in the kinds chosen. */
const lines = i => {
  const f = G.frames[i],
    out = [];
  if (voices.has('report')) for (const t of f.say.length ? f.say : autoSay(f, i)) out.push({ who: 'report', text: t });
  if (window.Commentator && (voices.has('caller') || voices.has('analyst') || voices.has('rules')))
    for (const x of boothFor().frame(i)) if (voices.has(x.who)) out.push(x);
  return out;
};
/** A line as plain text, for the lower third. */
const lineText = x => x.text;
/** A line as feed HTML: the speaker's badge and name, then the words. */
const lineHtml = x => {
  const s = SPEAKER[x.who] || { name: '', initials: '' };
  return `<span class="av av-${x.who}" aria-hidden="true">${esc(s.initials)}</span><span class="line"><b class="who">${esc(
    x.who === 'rules' ? 'Rules corner' : s.name,
  )}</b> ${esc(x.text)}</span>`;
};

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

