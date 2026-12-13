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
  const f = G.frames[i];
  return f.say.length ? f.say : autoSay(f, i);
};
