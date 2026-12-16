/**
 * Record page: the board. Draws the mat, deployment zones, terrain, objectives and unit tokens in an
 * SVG measured in inches, and handles touch and mouse:
 *
 *   - tap a token: select it (onTapUnit)
 *   - drag a token (when moving is allowed): a ruler shows the distance; onMove(id, { x, y }) on release
 *   - tap the board: onTapBoard({ x, y }) (placing a selected unit during deployment or arriving from reserve)
 *
 *   const map = RecordMap.create(svgElement, { board, onTapUnit, onTapBoard, onMove })
 *   map.draw({ units, selected, targets, canDrag, colors })   units: [{ id, label, side, r, pos, w, m }]
 */
const RecordMap = (() => {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const pts = a => a.map(p => p.join(',')).join(' ');
  const TAP = 0.4; // inches a pointer may wander and still count as a tap

  function create(svg, { board, onTapUnit, onTapBoard, onMove }) {
    svg.setAttribute('viewBox', `-0.5 -0.5 ${board.w + 1} ${board.h + 1}`);
    let state = { units: [], selected: null, targets: [], canDrag: false, colors: { a: '#2f6f4f', b: '#7a3b8f' } };
    let drag = null;

    const point = ev => {
      const p = svg.createSVGPoint();
      p.x = ev.clientX;
      p.y = ev.clientY;
      const q = p.matrixTransform(svg.getScreenCTM().inverse());
      return { x: Math.max(0, Math.min(board.w, q.x)), y: Math.max(0, Math.min(board.h, q.y)) };
    };

    function staticLayer() {
      let h = `<rect class="mat" width="${board.w}" height="${board.h}" rx=".3"/>`;
      for (let x = 6; x < board.w; x += 6) h += `<line class="gl" x1="${x}" y1="0" x2="${x}" y2="${board.h}"/>`;
      for (let y = 6; y < board.h; y += 6) h += `<line class="gl" x1="0" y1="${y}" x2="${board.w}" y2="${y}"/>`;
      for (const s of Object.keys(board.zones || {}))
        h += `<polygon class="zone" points="${pts(board.zones[s])}" fill="${state.colors[s]}"/>`;
      for (const t of board.terrain || []) h += `<polygon class="terrain ${esc(t.kind || 'ruin')}" points="${pts(t.poly)}"/>`;
      (board.objectives || []).forEach((o, i) => {
        h += `<circle class="obj" cx="${o.x}" cy="${o.y}" r="3.79"/><circle class="obj-c" cx="${o.x}" cy="${o.y}" r=".8"/>`;
        h += `<text class="obj-n" x="${o.x}" y="${o.y + 0.35}">${i + 1}</text>`;
      });
      return h;
    }

    function draw(next) {
      state = { ...state, ...next };
      let h = `<g class="static">${staticLayer()}</g><g class="units">`;
      for (const u of state.units) {
        if (!u.pos || u.w <= 0) continue;
        const cls = ['tok', u.id === state.selected ? 'sel' : '', state.targets.includes(u.id) ? 'target' : ''].join(' ');
        // A tap target of at least 2.2" round, so small tokens can be hit on a phone.
        h += `<g class="${cls}" data-id="${esc(u.id)}" transform="translate(${u.pos.x} ${u.pos.y})">
          <circle class="hit" r="${Math.max(u.r, 2.2)}"/>
          <circle r="${u.r}" fill="${state.colors[u.side]}"/>
          <text y=".45">${esc(u.label)}</text></g>`;
      }
      h += `</g><g class="ruler"></g>`;
      svg.innerHTML = h;
    }

    function ruler(from, to, move) {
      const g = svg.querySelector('.ruler');
      const d = Math.hypot(to.x - from.x, to.y - from.y);
      const over = move && d > move;
      g.innerHTML = `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" class="${over ? 'over' : ''}"/>
        <text x="${(from.x + to.x) / 2}" y="${(from.y + to.y) / 2 - 1}" class="${over ? 'over' : ''}">${d.toFixed(1)}"</text>`;
    }

    svg.addEventListener('pointerdown', ev => {
      const tok = ev.target.closest('.tok');
      const p = point(ev);
      const u = tok && state.units.find(x => x.id === tok.dataset.id);
      drag = { id: u ? u.id : null, start: p, from: u ? { ...u.pos } : null, moved: false, move: u ? u.move : 0 };
      if (u && state.canDrag) svg.setPointerCapture(ev.pointerId);
      ev.preventDefault();
    });
    svg.addEventListener('pointermove', ev => {
      if (!drag || !drag.id || !state.canDrag) return;
      const p = point(ev);
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < TAP) return;
      drag.moved = true;
      const g = svg.querySelector(`.tok[data-id="${CSS.escape(drag.id)}"]`);
      const to = { x: drag.from.x + p.x - drag.start.x, y: drag.from.y + p.y - drag.start.y };
      drag.to = to;
      if (g) g.setAttribute('transform', `translate(${to.x} ${to.y})`);
      ruler(drag.from, to, drag.move);
    });
    svg.addEventListener('pointerup', ev => {
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.id && d.moved && d.to) return onMove(d.id, { x: Math.max(0, Math.min(board.w, d.to.x)), y: Math.max(0, Math.min(board.h, d.to.y)) });
      if (d.id) return onTapUnit(d.id);
      onTapBoard(point(ev));
    });
    svg.addEventListener('pointercancel', () => {
      drag = null;
      draw({});
    });

    return { draw };
  }

  return { create };
})();
