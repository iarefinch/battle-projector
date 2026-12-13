/**
 * Pointer handling on the 2D map: select and drag units (used by the builder).
 */
const svg = $('#map');
/** Pointer position in board inches. */
function svgPt(ev) {
  const pt = svg.createSVGPoint();
  pt.x = ev.clientX;
  pt.y = ev.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}
svg.addEventListener('pointerdown', ev => {
  const g = ev.target.closest('.unit');
  if (!g) return;
  sel = g.dataset.id;
  if (view === 'edit') {
    drag = { id: sel, moved: false };
    svg.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  }
  feedKey = '';
  render();
  if (view === 'edit') drawEditor();
});
svg.addEventListener('pointermove', ev => {
  if (!drag) return;
  const q = svgPt(ev),
    c = F().units[drag.id];
  c.x = +Math.max(0, Math.min(G.board.w, q.x)).toFixed(2);
  c.y = +Math.max(0, Math.min(G.board.h, q.y)).toFixed(2);
  drag.moved = true;
  drawUnits();
});
svg.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.moved) return;
  const f = F(),
    c = f.units[d.id],
    pv = fi > 0 ? G.frames[fi - 1].units[d.id] : null;
  let e = f.events.find(x => x.k === 'move' && x.u === d.id);
  if (pv && !pv.r) {
    if (!e) {
      e = { k: 'move', u: d.id, from: [pv.x, pv.y] };
      f.events.unshift(e);
    }
    e.to = [c.x, c.y];
  }
  changed();
});
