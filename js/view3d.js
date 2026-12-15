/**
 * 3D view: lazy-loads three.js and renders the board, units and effects.
 * three.js r128 comes from the site itself (vendor/three.min.js, put there by the deploy) and, where
 * that's missing (GitHub Pages, opened from disk), from cdnjs.
 */
const THREE_SOURCES = ['vendor/three.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'];
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => {
      s.remove();
      rej(new Error(`couldn't load ${src}`));
    };
    document.head.appendChild(s);
  });
}
async function loadThree() {
  for (const src of THREE_SOURCES) {
    if (window.THREE) return;
    try {
      await loadScript(src);
    } catch (e) {
      console.warn('3D view:', e.message);
    }
  }
  if (!window.THREE) throw new Error('three.js could not be loaded from the site or the CDN');
}
/** Turn the 3D view on or off; loads three.js from cdnjs the first time. */
async function set3d(on) {
  view3d = on;
  $('#v2').setAttribute('aria-pressed', !on);
  $('#v3').setAttribute('aria-pressed', on);
  $('#map').classList.toggle('hide', on);
  $('#three').classList.toggle('hide', !on);
  $('#cams').classList.toggle('hide', !on);
  if (on && !T) {
    const m = $('#msg3');
    m.textContent = 'Loading 3D…';
    m.classList.remove('hide');
    try {
      await loadThree();
      init3d();
      build3d();
      m.classList.add('hide');
    } catch (e) {
      console.error('3D view:', e); // the reason, for the browser console
      m.textContent = /webgl/i.test(String(e && e.message))
        ? 'This browser has 3D graphics (WebGL) turned off, so the 3D view can’t start. Check get.webgl.org, or turn on hardware acceleration. The 2D view still works.'
        : 'The 3D view could not load here. The 2D view still works.';
      view3d = false;
      $('#map').classList.remove('hide');
      $('#three').classList.add('hide');
      $('#cams').classList.add('hide');
      $('#v2').setAttribute('aria-pressed', true);
      $('#v3').setAttribute('aria-pressed', false);
      return;
    }
  }
  if (!on) lastImg = null;
  render();
}
/** Board inches → 3D world coordinates (origin at the centre of the board). */
const W3 = (X, Y) => [X - G.board.w / 2, Y - G.board.h / 2];
/** Create the three.js scene, camera, lights, renderer and orbit controls (once). */
function init3d() {
  const host = $('#three'),
    R = new THREE.WebGLRenderer({ antialias: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  R.shadowMap.enabled = true;
  host.appendChild(R.domElement);
  const sc = new THREE.Scene(),
    dt = document.documentElement.dataset.theme,
    dark = dt === 'dark' || (dt !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  sc.background = new THREE.Color(dark ? 0x161816 : 0xdedbd2);
  const cam = new THREE.PerspectiveCamera(38, 1, 0.5, 500);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x555555, 0.85));
  const sun = new THREE.DirectionalLight(0xffffff, 0.75);
  sun.position.set(-25, 60, 35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 35, bottom: -35 });
  sun.shadow.camera.updateProjectionMatrix();
  sc.add(sun);
  const gB = new THREE.Group(),
    gU = new THREE.Group(),
    gF = new THREE.Group(),
    gO = new THREE.Group();
  sc.add(gB, gO, gU, gF);
  T = {
    R,
    sc,
    cam,
    gB,
    gU,
    gF,
    gO,
    units: {},
    fxKey: '',
    orb: { az: 0, el: 0.82, dist: 70, tx: 0, tz: 0 },
    anim: [],
    tex: {},
    img: undefined,
  };
  const ro = new ResizeObserver(() => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  });
  ro.observe(host);
  const pts = new Map();
  let pd = 0;
  R.domElement.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    R.domElement.setPointerCapture(e.pointerId);
    if (camMode !== 'follow') camMode = 'free';
  });
  R.domElement.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const o = pts.get(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) {
      T.orb.az -= (e.clientX - o[0]) * 0.006;
      T.orb.el = Math.max(0.12, Math.min(1.5, T.orb.el + (e.clientY - o[1]) * 0.005));
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()],
        d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pd) T.orb.dist = Math.max(15, Math.min(140, (T.orb.dist * pd) / d));
      pd = d;
    }
  });
  const up = e => {
    pts.delete(e.pointerId);
    pd = 0;
  };
  R.domElement.addEventListener('pointerup', up);
  R.domElement.addEventListener('pointercancel', up);
  R.domElement.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      T.orb.dist = Math.max(15, Math.min(140, T.orb.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
    },
    { passive: false },
  );
  document.querySelectorAll('#cams button').forEach(b => (b.onclick = () => setCam(b.dataset.c)));
}
/** Move the camera to a preset: over the board, from side A, or from side B. */
function setCam(c) {
  const o = T.orb;
  camMode = c;
  document.querySelectorAll('#cams button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === c));
  if (c === 'over') Object.assign(o, { az: 0, el: 0.82, dist: 70, tx: 0, tz: 0 });
  if (c === 'low') Object.assign(o, { az: 0.35, el: 0.32, dist: 58, tx: 0, tz: 0 });
  if (c === 'top') Object.assign(o, { az: 0, el: 1.5, dist: 66, tx: 0, tz: 0 });
}
/** A polygon of board points as a three.js Shape (for flat areas such as zones). */
function shapeOf(P) {
  const s = new THREE.Shape();
  P.forEach((q, i) => {
    const [x, z] = W3(q[0], q[1]);
    i ? s.lineTo(x, -z) : s.moveTo(x, -z);
  });
  return s;
}
/** A flat mesh of polygon P lying on the board at height y. */
function flat(P, mat, y) {
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(P)), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
}
/** The outline of polygon P at height y, solid or dashed. */
function outline(P, col, y, dash) {
  const g = new THREE.BufferGeometry().setFromPoints(
    [...P, P[0]].map(q => {
      const [x, z] = W3(q[0], q[1]);
      return new THREE.Vector3(x, y, z);
    }),
  );
  const l = new THREE.Line(
    g,
    dash
      ? new THREE.LineDashedMaterial({ color: col, dashSize: 0.5, gapSize: 0.35 })
      : new THREE.LineBasicMaterial({ color: col }),
  );
  if (dash) l.computeLineDistances();
  return l;
}
/** Is point q inside polygon P? (ray casting) */
function pipIn(q, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i],
      b = P[j];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/** Remove and dispose every child of a group, keeping shared textures. */
function clear(g) {
  while (g.children.length) {
    const c = g.children.pop();
    c.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        [].concat(o.material).forEach(m => {
          if (m.map && !m.map.userData.keep) m.map.dispose();
          m.dispose();
        });
      }
    });
  }
}
/** A canvas texture with a unit label (and an optional second line). */
function labelTex(text, sub, col) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(20,20,20,.72)';
  x.beginPath();
  if (x.roundRect) x.roundRect(4, 4, 248, 88, 16);
  else x.rect(4, 4, 248, 88);
  x.fill();
  x.fillStyle = col;
  x.fillRect(4, 4, 12, 88);
  x.fillStyle = '#fff';
  x.font = '700 40px "Barlow Condensed",sans-serif';
  x.textAlign = 'center';
  x.fillText(text, 134, 46);
  if (sub) {
    x.font = '600 28px "Barlow Condensed",sans-serif';
    x.fillStyle = '#ddd';
    x.fillText(sub, 134, 82);
  }
  return new THREE.CanvasTexture(c);
}
/** A camera-facing label sprite. */
function sprite(text, sub, col, sc) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: labelTex(text, sub, col), depthTest: false, transparent: true }),
  );
  s.scale.set(3.6 * (sc || 1), 1.35 * (sc || 1), 1);
  s.renderOrder = 5;
  return s;
}
/** Rough model shape for a unit: drone, beast, big (single large model) or infantry. */
function arche(u) {
  const n = (u.name || '').toLowerCase();
  if (/drone/.test(n)) return 'drone';
  if (/fiend|seeker|beast|spawn/.test(n)) return 'beast';
  if (u.m === 1 && u.w >= 8) return 'big';
  return 'inf';
}
/** Colour of side "a" or "b" (3D copy of col, kept local to this file). */
function col2(s) {
  return s === 'b' ? G.sides.b.color : G.sides.a.color;
}
/** 3D group for one unit: models arranged on bases in its colour, with a label. */
function makeUnit(u) {
  const g = new THREE.Group(),
    col = new THREE.Color(col2(u.side)),
    mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, transparent: true }),
    dmat = new THREE.MeshStandardMaterial({
      color: col.clone().multiplyScalar(0.55),
      roughness: 0.8,
      transparent: true,
    }),
    bmat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9, transparent: true });
  const A = arche(u),
    models = [];
  let top = 2.2;
  const add = (m, y) => {
    m.position.y = y;
    m.castShadow = true;
    return m;
  };
  if (A === 'big') {
    const s = Math.min(u.r, 3),
      hgt = /mortarion|keeper/i.test(u.name) ? 5.6 : 4.4;
    top = hgt + 1.6;
    const m = new THREE.Group();
    m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(s * 0.8, s * 0.8, 0.25, 28), bmat), 0.12));
    m.add(
      add(new THREE.Mesh(new THREE.CylinderGeometry(s * 0.32, s * 0.45, hgt * 0.62, 14), mat), hgt * 0.36),
    );
    m.add(add(new THREE.Mesh(new THREE.SphereGeometry(s * 0.3, 14, 10), mat), hgt * 0.78));
    m.add(add(new THREE.Mesh(new THREE.BoxGeometry(s * 1.25, s * 0.28, s * 0.32), dmat), hgt * 0.62));
    if (/wing|mortarion/i.test(u.name)) {
      [-1, 1].forEach(k => {
        const w = new THREE.Mesh(new THREE.BoxGeometry(s * 1.3, 0.12, s * 0.9), dmat);
        w.position.set(k * s * 0.85, hgt * 0.78, -s * 0.25);
        w.rotation.z = k * 0.55;
        w.castShadow = true;
        m.add(w);
      });
    }
    g.add(m);
    models.push(m);
  } else {
    const k = Math.max(1, u.m),
      rr = Math.max(0.8, u.r * 0.85);
    top = A === 'drone' ? 5 : 2.6;
    for (let i = 0; i < k; i++) {
      const m = new THREE.Group(),
        rad = k === 1 ? 0 : rr * Math.sqrt((i + 0.5) / k),
        an = i * 2.39996;
      m.position.set(rad * Math.cos(an), 0, rad * Math.sin(an));
      if (A === 'drone') {
        m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.2, 20), bmat), 0.1));
        m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6), bmat), 1.3));
        const b = add(new THREE.Mesh(new THREE.SphereGeometry(1.3, 18, 12), mat), 3);
        b.scale.set(1, 0.8, 1.2);
        m.add(b);
        const to = add(new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 6, 20), dmat), 3.4);
        to.rotation.x = Math.PI / 2;
        m.add(to);
      } else if (A === 'beast') {
        m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.15, 16), bmat), 0.08));
        const b = add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 8), mat), 0.95);
        b.scale.set(1.5, 0.75, 0.8);
        m.add(b);
        const hd = add(new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), dmat), 1.35);
        hd.position.x = 0.75;
        m.add(hd);
        m.rotation.y = -an;
      } else {
        m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.15, 14), bmat), 0.08));
        m.add(add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 1.2, 10), mat), 0.8));
        m.add(add(new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), dmat), 1.6));
        m.add(add(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.4), dmat), 1.25));
      }
      g.add(m);
      models.push(m);
    }
  }
  const lab = sprite(u.label, '', col2(u.side));
  lab.position.y = top + 1.2;
  g.add(lab);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(1, u.r * 0.9) + 0.25, Math.max(1, u.r * 0.9) + 0.55, 40),
    new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  ring.visible = false;
  g.add(ring);
  return { g, models, mats: [mat, dmat, bmat], lab, labKey: '', top, ring, A };
}
/** Cached texture for a photo path. */
function texFor(src) {
  if (!src) return null;
  if (!T.tex[src]) {
    const t = new THREE.TextureLoader().load(src);
    t.userData.keep = true;
    T.tex[src] = t;
  }
  return T.tex[src];
}
/** Build the 3D board for the loaded game: mat or photo, zones, terrain, objectives and units. */
function build3d() {
  const b = G.board;
  clear(T.gB);
  clear(T.gU);
  clear(T.gO);
  clear(T.gF);
  T.units = {};
  T.fxKey = '';
  T.img = undefined;
  T.plane = new THREE.Mesh(
    new THREE.PlaneGeometry(b.w, b.h),
    new THREE.MeshStandardMaterial({ color: 0x8d887a, roughness: 1 }),
  );
  T.plane.rotation.x = -Math.PI / 2;
  T.plane.receiveShadow = true;
  T.gB.add(T.plane);
  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(b.w + 1, 0.8, b.h + 1),
    new THREE.MeshStandardMaterial({ color: 0x2b2b2b }),
  );
  edge.position.y = -0.42;
  T.gB.add(edge);
  for (const s in b.zones)
    T.gB.add(
      flat(
        b.zones[s],
        new THREE.MeshBasicMaterial({ color: col2(s), transparent: true, opacity: 0.16, depthWrite: false }),
        0.03,
      ),
    );
  const ruins = b.terrain.filter(t => t.kind === 'ruin' && (t.h || 6) >= 4);
  b.terrain.forEach(t => {
    if (t.kind === 'light') T.gB.add(outline(t.poly, 0xe8e2c0, 0.06, true));
    else {
      T.gB.add(
        flat(
          t.poly,
          new THREE.MeshStandardMaterial({
            color: 0x9a958a,
            transparent: true,
            opacity: 0.3,
            depthWrite: false,
          }),
          0.05,
        ),
      );
      T.gB.add(outline(t.poly, 0xf2eccc, 0.07));
    }
  });
  const wm = new THREE.MeshStandardMaterial({ color: 0x4f8f7a, roughness: 0.85 });
  b.solid.forEach(P => {
    const cx = P.reduce((a, q) => a + q[0], 0) / P.length,
      cy = P.reduce((a, q) => a + q[1], 0) / P.length,
      tall = ruins.some(r => pipIn([cx, cy], r.poly));
    const g = new THREE.ExtrudeGeometry(shapeOf(P), { depth: tall ? 5 : 2, bevelEnabled: false }),
      m = new THREE.Mesh(g, wm);
    m.rotation.x = -Math.PI / 2;
    m.castShadow = m.receiveShadow = true;
    T.gB.add(m);
  });
  T.objs = b.objectives.map(o => {
    const [x, z] = W3(o.x, o.y),
      g = new THREE.Group();
    g.position.set(x, 0, z);
    const d = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.85, 0.3, 24),
      new THREE.MeshStandardMaterial({ color: 0xdddddd }),
    );
    d.position.y = 0.15;
    g.add(d);
    const r = new THREE.Mesh(
      new THREE.RingGeometry(3.72, 3.86, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      }),
    );
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.08;
    g.add(r);
    T.gO.add(g);
    return { d, r };
  });
  G.units.forEach(u => {
    const o = makeUnit(u);
    T.units[u.id] = o;
    T.gU.add(o.g);
  });
  update3d();
}
/** Move, fade and relabel 3D units for the current moment. */
function update3d() {
  const f = F(),
    q = liveP(),
    im = curImg();
  if (im !== T.img) {
    T.img = im;
    const m = T.plane.material;
    m.map = texFor(im);
    m.color.set(im ? 0xffffff : 0x8d887a);
    m.needsUpdate = true;
  }
  G.units.forEach(u => {
    const o = T.units[u.id];
    if (!o) return;
    const c = f.units[u.id],
      pr = fi > 0 ? G.frames[fi - 1].units[u.id] : null;
    const dying = c && c.w <= 0 && pr && pr.w > 0 && !pr.r;
    if (!c || c.r || (c.w <= 0 && !dying)) {
      o.g.visible = false;
      return;
    }
    const pos = posNow(u.id),
      [x, z] = W3(pos.x, pos.y);
    o.g.visible = true;
    o.g.position.set(x, 0, z);
    let op = 1;
    if (!pr || pr.r) op = ease(Math.min(1, q / 0.3));
    const kt = dying ? killTime(u.id) : 2;
    if (q >= kt) {
      op = Math.max(0.15, 1 - (q - kt) * 3);
      o.g.position.y = -(q - kt) * 1.5;
    }
    o.mats.forEach(m => (m.opacity = op));
    const w = q < 0.55 && pr ? pr.w : c.w,
      m = q < 0.55 && pr ? (pr.m ?? u.m) : (c.m ?? u.m);
    o.models.forEach((md, i) => (md.visible = o.A === 'big' || i < Math.max(w > 0 ? 1 : 0, m)));
    const key = u.label + ':' + Math.max(0, w);
    if (key !== o.labKey) {
      o.labKey = key;
      o.lab.material.map.dispose();
      o.lab.material.map = labelTex(u.label, `${Math.max(0, w)}/${u.w} W`, col2(u.side));
      o.lab.material.needsUpdate = true;
    }
    o.lab.material.opacity = op;
    o.ring.visible = sel === u.id;
  });
  T.objs.forEach((o, i) => {
    const cc = ((q < 0.85 && fi > 0 ? G.frames[fi - 1].obj : f.obj) || [])[i];
    o.d.material.color.set(cc ? col2(cc) : 0xdddddd);
    o.r.material.color.set(cc ? col2(cc) : 0xffffff);
  });
  fx3d();
}
/** Draw this frame's events in 3D as they play: trails, shots, charges and fights. */
function fx3d() {
  const f = F(),
    n = f.events.length || 1,
    q = liveP(),
    all = !playing && q >= 1;
  const act = f.events
    .map((e, i) => {
      const [st, en] = evWin(i, n);
      return all || (q >= st && q <= en) ? i : -1;
    })
    .filter(i => i >= 0);
  const key = fi + ':' + act.join(',') + ':' + (all ? 1 : 0);
  if (key === T.fxKey) return;
  T.fxKey = key;
  clear(T.gF);
  T.anim = [];
  const P = (id, y) => {
    const p = posNow(id);
    if (!p) return null;
    const [x, z] = W3(p.x, p.y);
    return new THREE.Vector3(x, y, z);
  };
  const hgt = id => (T.units[id] ? T.units[id].top - 0.8 : 1.5);
  f.events.forEach(e => {
    if (e.k === 'move' && e.from && e.to) {
      const a = W3(...e.from),
        b = W3(...e.to);
      const l = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(a[0], 0.15, a[1]),
          new THREE.Vector3(b[0], 0.15, b[1]),
        ]),
        new THREE.LineDashedMaterial({ color: col2(U[e.u] && U[e.u].side), dashSize: 0.5, gapSize: 0.3 }),
      );
      l.computeLineDistances();
      T.gF.add(l);
    }
  });
  act.forEach(i => {
    const e = f.events[i],
      c = new THREE.Color(col2(e.side || (U[e.u] && U[e.u].side)));
    if (e.k === 'shoot' && e.t) {
      const a = P(e.u, hgt(e.u)),
        b = P(e.t, 1.2);
      if (!a || !b) return;
      T.gF.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 8, 0.09, 6, false),
          new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75 }),
        ),
      );
      const tr = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff2a8 }),
      );
      T.gF.add(tr);
      T.anim.push(t => {
        tr.position.lerpVectors(a, b, (t / 700) % 1);
      });
      const hit = new THREE.Mesh(
        new THREE.RingGeometry(0.6, 1, 24),
        new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true }),
      );
      hit.position.copy(b);
      T.gF.add(hit);
      T.anim.push(t => {
        const s = 1 + ((t / 500) % 1) * 1.6;
        hit.scale.set(s, s, s);
        hit.material.opacity = 1 - ((t / 500) % 1);
        hit.lookAt(T.cam.position);
      });
    } else if (e.k === 'charge' && e.from) {
      const a = W3(...e.from),
        to = e.to ? W3(...e.to) : a,
        A = new THREE.Vector3(a[0], 0.4, a[1]),
        B = new THREE.Vector3(to[0], 0.4, to[1]),
        M = A.clone().lerp(B, 0.5);
      M.y = 3 + A.distanceTo(B) * 0.15;
      const curve = new THREE.QuadraticBezierCurve3(A, M, B),
        fail = e.ok === false,
        mm = new THREE.MeshBasicMaterial({
          color: fail ? 0x888888 : c,
          transparent: true,
          opacity: fail ? 0.6 : 0.95,
        });
      T.gF.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.18, 8, false), mm));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 12), mm);
      cone.position.copy(B);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangent(1));
      T.gF.add(cone);
      if (fail || e.hi) {
        const s = sprite(fail ? 'Failed' : 'Heroic', '', fail ? '#888' : '#ffd23f', 0.8);
        s.position.set(B.x, 4, B.z);
        T.gF.add(s);
      }
    } else if (e.k === 'fight' && e.t) {
      const a = P(e.u, 1.5),
        b = P(e.t, 1.5);
      if (!a || !b) return;
      const m = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1, 0),
        new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.85 }),
      );
      m.position.copy(a.clone().lerp(b, 0.5));
      T.gF.add(m);
      T.anim.push(t => {
        const s = 0.8 + 0.5 * Math.abs(Math.sin(t / 120));
        m.scale.set(s, s, s);
        m.rotation.y = t / 300;
      });
    } else if (e.k === 'kill') {
      const a = P(e.u, hgt(e.u) + 1.5);
      if (!a) return;
      const s = sprite('Destroyed', '', '#c2382c', 1);
      s.position.copy(a);
      T.gF.add(s);
    } else if ((e.k === 'strat' || e.k === 'ability') && e.u) {
      const a = P(e.u, 0.3);
      if (!a) return;
      const r = Math.max(1.2, U[e.u].r * 0.9) + 1;
      const tor = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.12, 8, 48),
        new THREE.MeshBasicMaterial({ color: c }),
      );
      tor.rotation.x = Math.PI / 2;
      tor.position.copy(a);
      T.gF.add(tor);
      T.anim.push(t => {
        tor.position.y = 0.3 + Math.abs(Math.sin(t / 400)) * 1.2;
      });
      const s = sprite(e.name || 'Ability', '', e.k === 'strat' ? '#ffd23f' : '#9bd', 1.25);
      s.scale.set(6, 1.6, 1);
      s.position.set(a.x, hgt(e.u) + 3.4, a.z);
      T.gF.add(s);
    } else if (e.k === 'explode' && e.u) {
      const a = P(e.u, 1);
      if (!a) return;
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(3, 20, 14),
        new THREE.MeshBasicMaterial({ color: 0xff9a2e, transparent: true, opacity: 0.35 }),
      );
      m.position.copy(a);
      T.gF.add(m);
      T.anim.push(t => {
        const s = 0.6 + ((t / 600) % 1) * 0.6;
        m.scale.set(s, s, s);
      });
    } else if (e.k === 'arrive' && e.u) {
      const a = P(e.u, 0.2);
      if (!a) return;
      const m = new THREE.Mesh(
        new THREE.RingGeometry(1.5, 1.8, 32),
        new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.copy(a);
      T.gF.add(m);
      T.anim.push(t => {
        const s = 1 + ((t / 600) % 1) * 1.5;
        m.scale.set(s, s, s);
      });
    }
  });
}
/** Render one 3D frame. */
function frame3d(t) {
  const o = T.orb;
  if (camMode === 'follow') {
    const f = F(),
      q = liveP(),
      n = f.events.length;
    let tgt = null;
    for (let i = 0; i < n; i++) {
      const [st, en] = evWin(i, n);
      if (q >= st && q <= en && f.events[i].u && f.events[i].k !== 'move') {
        const p = posNow(f.events[i].u);
        if (p) tgt = W3(p.x, p.y);
        break;
      }
    }
    if (tgt) {
      o.tx += (tgt[0] - o.tx) * 0.05;
      o.tz += (tgt[1] - o.tz) * 0.05;
      o.dist += (36 - o.dist) * 0.03;
    }
  }
  T.cam.position.set(
    o.tx + o.dist * Math.cos(o.el) * Math.sin(o.az),
    o.dist * Math.sin(o.el),
    o.tz + o.dist * Math.cos(o.el) * Math.cos(o.az),
  );
  T.cam.lookAt(o.tx, 0, o.tz);
  T.anim.forEach(a => a(t));
  T.R.render(T.sc, T.cam);
}
$('#v2').onclick = () => set3d(false);
$('#v3').onclick = () => set3d(true);
$('#vp').onclick = () => {
  showPhoto = !showPhoto;
  drawStatic();
  render();
};
