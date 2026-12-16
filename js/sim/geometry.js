/**
 * Board geometry for the simulator: distances, line of sight, cover and movement.
 *
 * Units are circles: a centre (x, y) and a radius r in inches (their footprint). Distances
 * between units are edge to edge. The board is a battle-replay board (docs/game-format.md):
 * `solid` polygons block line of sight; `terrain` polygons give cover.
 *
 * Shared by browser, worker and Node (global `SimGeo`).
 */
(function (root) {
  'use strict';

  /** Engagement Range in inches (11th edition: 2", was 1"). */
  const ENGAGEMENT = 2;

  const dist = (a, b) => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); // much faster than hypot
  /** Edge-to-edge distance between two units (0 when touching or overlapping). */
  const gap = (u, v) => Math.max(0, dist(u.pos, v.pos) - u.r - v.r);

  /** Is point p inside polygon P ([[x, y], …])? Ray casting. */
  function inside(p, P) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [ax, ay] = P[i],
        [bx, by] = P[j];
      if (ay > p.y !== by > p.y && p.x < ((bx - ax) * (p.y - ay)) / (by - ay) + ax) c = !c;
    }
    return c;
  }

  /** Do segments p1–p2 and p3–p4 cross? */
  function crosses(p1, p2, p3, p4) {
    const d = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const d1 = d(p3, p4, p1),
      d2 = d(p3, p4, p2),
      d3 = d(p1, p2, p3),
      d4 = d(p1, p2, p4);
    return d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0;
  }

  /** Does segment a–b pass through polygon P (crossing an edge, or lying inside it)? Plain numbers: this runs a lot. */
  function segmentHits(a, b, P) {
    const ax = a.x,
      ay = a.y,
      dx = b.x - ax,
      dy = b.y - ay,
      n = P.length;
    let px = P[n - 1][0],
      py = P[n - 1][1],
      ps = dx * (py - ay) - dy * (px - ax); // which side of the line the previous corner is on
    for (let i = 0; i < n; i++) {
      const qx = P[i][0],
        qy = P[i][1],
        qs = dx * (qy - ay) - dy * (qx - ax);
      if (ps > 0 !== qs > 0) {
        const ex = qx - px,
          ey = qy - py;
        if (ex * (ay - py) - ey * (ax - px) > 0 !== ex * (b.y - py) - ey * (b.x - px) > 0) return true;
      }
      px = qx;
      py = qy;
      ps = qs;
    }
    return inside({ x: ax + dx / 2, y: ay + dy / 2 }, P);
  }

  /** A polygon's bounding box, worked out once. Most lines miss most walls, so this saves nearly all the work. */
  const boxes = new WeakMap();
  function box(P) {
    let b = boxes.get(P);
    if (!b) {
      const xs = P.map(p => p[0]),
        ys = P.map(p => p[1]);
      boxes.set(P, (b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]));
    }
    return b;
  }
  const nearLine = (a, b, P) => {
    const q = box(P);
    return !(
      (a.x < q[0] && b.x < q[0]) ||
      (a.x > q[2] && b.x > q[2]) ||
      (a.y < q[1] && b.y < q[1]) ||
      (a.y > q[3] && b.y > q[3])
    );
  };

  /** Distance from point p to the segment a–b. */
  function toSegment(p, a, b) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    const ex = p.x - a.x - t * dx,
      ey = p.y - a.y - t * dy;
    return Math.sqrt(ex * ex + ey * ey);
  }

  /** Is the straight path a–b free of these units? They block it where it would cross their footprint. */
  const pathClear = (a, b, units) => !units.some(v => dist(v.pos, a) > v.r && toSegment(v.pos, a, b) < v.r * 0.8);

  /**
   * Can unit u see unit v? Checks three lines (centre to centre and both edges); visible if any
   * misses every line-of-sight blocker.
   */
  function canSee(board, u, v) {
    const blockers = board.solid || [];
    if (!blockers.length) return true;
    const dx = v.pos.x - u.pos.x,
      dy = v.pos.y - u.pos.y,
      L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L,
      ny = dx / L;
    for (const s of [0, 0.8, -0.8]) {
      const a = { x: u.pos.x + nx * u.r * s, y: u.pos.y + ny * u.r * s };
      const b = { x: v.pos.x + nx * v.r * s, y: v.pos.y + ny * v.r * s };
      if (!blockers.some(P => nearLine(a, b, P) && segmentHits(a, b, P))) return true;
    }
    return false;
  }

  /** Does v get cover against u? Standing in any terrain, or seen across a wall or light ruin. */
  function hasCover(board, u, v) {
    for (const t of board.terrain || []) {
      if (!nearLine(u.pos, v.pos, t.poly)) continue;
      if (inside(v.pos, t.poly)) return true;
      if (
        (t.kind === 'wall' || t.kind === 'light') &&
        !inside(u.pos, t.poly) &&
        segmentHits(u.pos, v.pos, t.poly)
      )
        return true;
    }
    return false;
  }

  /** Keep a unit's circle on the board. */
  function clamp(board, pos, r) {
    return { x: Math.max(r, Math.min(board.w - r, pos.x)), y: Math.max(r, Math.min(board.h - r, pos.y)) };
  }

  /** Move from `from` toward `to` by at most `max` inches, stopping `stop` inches short of it. */
  function toward(from, to, max, stop = 0) {
    const d = dist(from, to),
      go = Math.max(0, Math.min(max, d - stop));
    if (d < 1e-9 || go === 0) return { ...from };
    return { x: from.x + ((to.x - from.x) * go) / d, y: from.y + ((to.y - from.y) * go) / d };
  }

  /** A random point inside polygon P, at least `margin` inches from the board edge (rejection sampling). */
  function randomIn(P, rng, board, margin = 0) {
    const xs = P.map(p => p[0]),
      ys = P.map(p => p[1]);
    const x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys);
    for (let i = 0; i < 500; i++) {
      const p = { x: x0 + rng.next() * (x1 - x0), y: y0 + rng.next() * (y1 - y0) };
      if (
        inside(p, P) &&
        p.x >= margin &&
        p.y >= margin &&
        p.x <= board.w - margin &&
        p.y <= board.h - margin
      )
        return p;
    }
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  }

  const api = { ENGAGEMENT, dist, gap, inside, crosses, segmentHits, canSee, hasCover, toSegment, pathClear, clamp, toward, randomIn };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimGeo = api;
})(this);
