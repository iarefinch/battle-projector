/**
 * Game model: upgrade old files (migrate), fill defaults (normalize), load a game.
 * The file format is documented in docs/game-format.md.
 */
/** Upgrade to the current format version, then fill in defaults the viewer relies on. */
function normalize(g) {
  g = BattleFormat.migrate(g);
  if (!Array.isArray(g.frames) || !g.frames.length) throw new Error('The file has no frames.');
  g.meta = g.meta || {};
  g.sides = g.sides || {};
  g.sides.a = Object.assign({ faction: 'Side A', player: '', color: '#6f8a2a' }, g.sides.a);
  g.sides.b = Object.assign({ faction: 'Side B', player: '', color: '#b98a1f' }, g.sides.b);
  g.board = Object.assign({ w: 60, h: 44, zones: {}, objectives: [], terrain: [], solid: [] }, g.board || {});
  g.units = (g.units || []).map(u =>
    Object.assign({ label: String(u.id).slice(0, 4), r: 1.5, w: 1, m: 1, pts: 0, side: 'a' }, u),
  );
  g.damage = g.damage || [];
  g.frames.forEach(f => {
    f.units = f.units || {};
    f.events = f.events || [];
    f.say = f.say || [];
    f.obj = f.obj || [];
    f.vp = f.vp || [0, 0];
    f.round = +f.round || 0;
    f.turn = f.turn || '';
    f.phase = f.phase || '';
  });
  return g;
}
/**
 * Load a game into the viewer: normalise it, index its units, reset playback
 * (or keep the current frame when `keep` is true) and redraw everything.
 */
function load(g, keep) {
  G = normalize(g);
  U = {};
  G.units.forEach(u => (U[u.id] = u));
  fi = keep ? Math.min(fi, G.frames.length - 1) : 0;
  p = 1;
  playing = false;
  sel = null;
  feedKey = '';
  resetBooth();
  document.documentElement.style.setProperty('--a', G.sides.a.color);
  document.documentElement.style.setProperty('--b', G.sides.b.color);
  drawStatic();
  buildScrub();
  if (T)
    try {
      build3d();
    } catch (e) {
      fail3d(e);
    }
  render();
  if (view === 'report') drawReport();
  if (view === 'edit') drawEditor();
  if (view === 'data') {
    listPanel.render();
    serverPanel.render();
  }
}
/** Faction name of side "a" or "b". */
const fac = s => (s ? G.sides[s].faction : '');
/** Colour of side "a" or "b". */
const col = s => (s === 'b' ? G.sides.b.color : G.sides.a.color);
/** Display name of a unit id. */
const nm = id => (U[id] ? U[id].name : id || 'someone');
/** The current frame. */
const F = () => G.frames[fi];
/** Heading for a frame, e.g. "Round 2 · Death Guard Shooting". */
function ftitle(f) {
  return f.round
    ? `Round ${f.round} · ${f.turn ? fac(f.turn) : ''} ${f.phase}`.replace('  ', ' ')
    : f.phase || 'Deployment';
}
