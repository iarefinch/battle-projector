/**
 * Photo alignment page (align.html).
 *
 * 1. Load a table photo and set the board size.
 * 2. Tap the four mat corners (top-left, top-right, bottom-right, bottom-left), drag to fine-tune.
 * 3. Straighten: every pixel of a top-down board image is looked up in the photo through the
 *    homography (js/homography.js) and sampled bilinearly. Download it for photos/<game id>/.
 * 4. Tap units on the straightened board to read positions in inches, as JSON for a frame's units.
 *
 * Everything runs in the browser; the photo is never uploaded.
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const CORNER_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  const MAX_SRC = 4000; // longest side kept from the photo (px); bigger photos are scaled down
  const MAX_DISPLAY = 1600; // drawing size of the photo canvas (px)
  const MAX_OUT = 1800; // longest side of the straightened image (px)
  const HANDLE_HIT = 28; // how close (CSS px) a tap must be to grab a corner
  const LOUPE_ZOOM = 3;

  const st = {
    src: null, // offscreen canvas holding the photo at working size
    srcData: null, // its pixels, for sampling
    k: 1, // display px per working px
    corners: [], // up to 4 [x, y] in working px, in the order tapped
    rot: 0, // which tapped corner is the board's top-left (Turn board 90°)
    drag: -1, // index of the corner being dragged
    board: { w: 60, h: 44 },
    ppi: 25, // pixels per inch of the straightened image
    out: null, // offscreen canvas with the straightened board (no overlays)
    positions: {}, // label → { x, y } inches
    game: null, // game loaded for unit names (optional)
  };

  const srcCv = $('#src'),
    sctx = srcCv.getContext('2d');
  const loupe = $('#loupe'),
    lctx = loupe.getContext('2d');
  const outCv = $('#out'),
    octx = outCv.getContext('2d');
  const show = (id, on = true) => $(id).classList.toggle('hide', !on);

  /** Corners in board order (TL, TR, BR, BL) after applying Turn board 90°. */
  const ordered = () => [0, 1, 2, 3].map(i => st.corners[(i + st.rot) % 4]);

  // ---------- 1. photo ----------

  $('#photo').onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SRC / Math.max(img.naturalWidth, img.naturalHeight));
      st.src = document.createElement('canvas');
      st.src.width = Math.round(img.naturalWidth * scale);
      st.src.height = Math.round(img.naturalHeight * scale);
      const c = st.src.getContext('2d');
      c.drawImage(img, 0, 0, st.src.width, st.src.height);
      st.srcData = c.getImageData(0, 0, st.src.width, st.src.height);
      st.k = Math.min(1, MAX_DISPLAY / st.src.width);
      srcCv.width = Math.round(st.src.width * st.k);
      srcCv.height = Math.round(st.src.height * st.k);
      URL.revokeObjectURL(img.src);
      st.corners = [];
      st.rot = 0;
      show('#s2');
      show('#s3', false);
      show('#s4', false);
      drawSrc();
      $('#s2').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    img.src = URL.createObjectURL(file);
  };

  const readBoard = () => {
    st.board = { w: Math.max(1, +$('#bw').value || 60), h: Math.max(1, +$('#bh').value || 44) };
  };
  $('#bw').onchange = $('#bh').onchange = readBoard;

  // ---------- 2. corners ----------

  /** Redraw the photo with the corner polygon, handles and labels. */
  function drawSrc() {
    if (!st.src) return;
    sctx.drawImage(st.src, 0, 0, srcCv.width, srcCv.height);
    const pts = st.corners.map(([x, y]) => [x * st.k, y * st.k]);
    const r = Math.max(8, srcCv.width / 120);
    if (pts.length > 1) {
      sctx.beginPath();
      pts.forEach(([x, y], i) => (i ? sctx.lineTo(x, y) : sctx.moveTo(x, y)));
      if (pts.length === 4) sctx.closePath();
      sctx.lineWidth = Math.max(2, r / 3);
      sctx.strokeStyle = '#ffd23f';
      sctx.stroke();
    }
    const order = pts.length === 4 ? ordered().map(c => st.corners.indexOf(c)) : null;
    pts.forEach(([x, y], i) => {
      sctx.beginPath();
      sctx.arc(x, y, r, 0, Math.PI * 2);
      sctx.fillStyle = 'rgba(255,210,63,.35)';
      sctx.fill();
      sctx.lineWidth = 2;
      sctx.strokeStyle = '#111';
      sctx.stroke();
      const label = order ? ['TL', 'TR', 'BR', 'BL'][order.indexOf(i)] : String(i + 1);
      sctx.font = `700 ${Math.round(r * 1.6)}px Barlow Condensed, sans-serif`;
      sctx.lineWidth = 4;
      sctx.strokeStyle = '#111';
      sctx.fillStyle = '#ffd23f';
      sctx.strokeText(label, x + r * 1.3, y - r * 1.1);
      sctx.fillText(label, x + r * 1.3, y - r * 1.1);
    });
    $('#prompt').textContent =
      st.corners.length < 4
        ? `Tap the mat's ${CORNER_NAMES[st.corners.length]} corner (${st.corners.length + 1} of 4)`
        : 'All four corners placed. Drag to adjust, then Straighten.';
    $('#go').disabled = st.corners.length < 4;
  }

  /** Pointer position in working-image pixels, plus CSS→canvas scale for hit testing. */
  function toSrc(e) {
    const r = srcCv.getBoundingClientRect();
    const cssToCanvas = srcCv.width / r.width;
    return {
      x: ((e.clientX - r.left) * cssToCanvas) / st.k,
      y: ((e.clientY - r.top) * cssToCanvas) / st.k,
      cssToCanvas,
    };
  }

  /** Magnified view around a working-image point, so corners can be placed precisely. */
  function drawLoupe(x, y) {
    const size = loupe.width / (LOUPE_ZOOM * st.k); // working px shown across the loupe
    lctx.imageSmoothingEnabled = false;
    lctx.fillStyle = '#000';
    lctx.fillRect(0, 0, loupe.width, loupe.height);
    lctx.drawImage(st.src, x - size / 2, y - size / 2, size, size, 0, 0, loupe.width, loupe.height);
    const c = loupe.width / 2;
    lctx.strokeStyle = '#ffd23f';
    lctx.lineWidth = 1.5;
    lctx.beginPath();
    lctx.moveTo(c, 0);
    lctx.lineTo(c, loupe.height);
    lctx.moveTo(0, c);
    lctx.lineTo(loupe.width, c);
    lctx.stroke();
    // Keep the loupe away from the finger: move it to the other side of the photo.
    loupe.style.left = x * st.k < srcCv.width / 2 ? 'auto' : '8px';
    loupe.style.right = x * st.k < srcCv.width / 2 ? '8px' : 'auto';
  }

  srcCv.addEventListener('pointerdown', e => {
    if (!st.src) return;
    const p = toSrc(e);
    const hit = (HANDLE_HIT * p.cssToCanvas) / st.k;
    st.drag = st.corners.findIndex(([x, y]) => Math.hypot(x - p.x, y - p.y) < hit);
    if (st.drag < 0 && st.corners.length < 4) {
      st.corners.push([p.x, p.y]);
      st.drag = st.corners.length - 1;
    }
    if (st.drag < 0) return;
    srcCv.setPointerCapture(e.pointerId);
    show('#loupe');
    drawLoupe(p.x, p.y);
    drawSrc();
  });
  srcCv.addEventListener('pointermove', e => {
    if (st.drag < 0) return;
    const p = toSrc(e);
    st.corners[st.drag] = [
      Math.max(0, Math.min(st.src.width, p.x)),
      Math.max(0, Math.min(st.src.height, p.y)),
    ];
    drawLoupe(p.x, p.y);
    drawSrc();
  });
  const endDrag = () => {
    st.drag = -1;
    show('#loupe', false);
  };
  srcCv.addEventListener('pointerup', endDrag);
  srcCv.addEventListener('pointercancel', endDrag);

  $('#turn').onclick = () => {
    st.rot = (st.rot + 1) % 4;
    drawSrc();
  };
  $('#reset').onclick = () => {
    st.corners = [];
    st.rot = 0;
    drawSrc();
  };

  // ---------- 3. straighten ----------

  /** Bilinear sample of the working image at (x, y); writes RGB into out at offset o. */
  function sample(x, y, out, o) {
    const { width: w, height: h, data } = st.srcData;
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) {
      out[o] = out[o + 1] = out[o + 2] = 40;
      return;
    }
    const x0 = x | 0,
      y0 = y | 0,
      x1 = Math.min(x0 + 1, w - 1),
      y1 = Math.min(y0 + 1, h - 1);
    const fx = x - x0,
      fy = y - y0;
    const i00 = (y0 * w + x0) * 4,
      i10 = (y0 * w + x1) * 4,
      i01 = (y1 * w + x0) * 4,
      i11 = (y1 * w + x1) * 4;
    for (let c = 0; c < 3; c++) {
      const top = data[i00 + c] + (data[i10 + c] - data[i00 + c]) * fx;
      const bot = data[i01 + c] + (data[i11 + c] - data[i01 + c]) * fx;
      out[o + c] = top + (bot - top) * fy;
    }
  }

  function straighten() {
    readBoard();
    const { w, h } = st.board;
    st.ppi = Math.max(5, Math.floor(MAX_OUT / Math.max(w, h)));
    const W = Math.round(w * st.ppi),
      H = Math.round(h * st.ppi);
    let Hb; // board inches → photo pixels
    try {
      Hb = Homography.solve(Homography.boardCorners(w, h), ordered());
    } catch (err) {
      $('#prompt').textContent = err.message;
      return;
    }
    st.out = document.createElement('canvas');
    st.out.width = W;
    st.out.height = H;
    const ctx = st.out.getContext('2d');
    const img = ctx.createImageData(W, H),
      px = img.data;
    const [a, b, c, d, e, f, g, hh, i] = Hb;
    for (let row = 0; row < H; row++) {
      const by = (row + 0.5) / st.ppi;
      for (let col = 0; col < W; col++) {
        const bx = (col + 0.5) / st.ppi;
        const z = g * bx + hh * by + i; // inline Homography.apply for speed
        const o = (row * W + col) * 4;
        sample((a * bx + b * by + c) / z, (d * bx + e * by + f) / z, px, o);
        px[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    outCv.width = W;
    outCv.height = H;
    drawOut();
    show('#s3');
    show('#s4');
    $('#omsg').textContent =
      `${w} × ${h} inches at ${st.ppi} px per inch (${W} × ${H} px). Tap anywhere to read its position.`;
    $('#s3').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#go').onclick = straighten;

  /** Redraw the straightened board with the optional grid and the recorded positions. */
  function drawOut(cursor) {
    if (!st.out) return;
    octx.drawImage(st.out, 0, 0);
    const s = st.ppi;
    if ($('#grid').checked) {
      octx.strokeStyle = 'rgba(255,255,255,.45)';
      octx.lineWidth = 1;
      octx.beginPath();
      for (let x = 6; x < st.board.w; x += 6) {
        octx.moveTo(x * s, 0);
        octx.lineTo(x * s, outCv.height);
      }
      for (let y = 6; y < st.board.h; y += 6) {
        octx.moveTo(0, y * s);
        octx.lineTo(outCv.width, y * s);
      }
      octx.stroke();
    }
    const dot = (x, y, label, colour) => {
      octx.beginPath();
      octx.arc(x * s, y * s, s * 0.6, 0, Math.PI * 2);
      octx.fillStyle = colour;
      octx.fill();
      octx.lineWidth = 2;
      octx.strokeStyle = '#111';
      octx.stroke();
      octx.font = `700 ${Math.round(s * 0.9)}px Barlow Condensed, sans-serif`;
      octx.lineWidth = 4;
      octx.strokeText(label, x * s + s * 0.8, y * s - s * 0.5);
      octx.fillStyle = '#fff';
      octx.fillText(label, x * s + s * 0.8, y * s - s * 0.5);
    };
    for (const [label, p] of Object.entries(st.positions)) dot(p.x, p.y, label, '#ffd23f');
    if (cursor) dot(cursor.x, cursor.y, `${cursor.x}, ${cursor.y}`, 'rgba(255,255,255,.6)');
  }
  $('#grid').onchange = () => drawOut();

  $('#dl').onclick = () =>
    st.out &&
    st.out.toBlob(
      blob => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `board-${st.board.w}x${st.board.h}.jpg`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      },
      'image/jpeg',
      0.88,
    );

  $('#copyc').onclick = () => {
    // Corners as fractions of the photo, so they stay valid for the full-size original.
    const corners = ordered().map(([x, y]) => [
      +(x / st.src.width).toFixed(5),
      +(y / st.src.height).toFixed(5),
    ]);
    copy(
      JSON.stringify({
        board: st.board,
        corners,
        order: 'TL, TR, BR, BL (fractions of photo width and height)',
      }),
      '#omsg',
    );
  };

  // ---------- 4. positions ----------

  /** Tap position on the straightened board in inches (one decimal). */
  function toBoard(e) {
    const r = outCv.getBoundingClientRect();
    const x = ((e.clientX - r.left) * (outCv.width / r.width)) / st.ppi;
    const y = ((e.clientY - r.top) * (outCv.height / r.height)) / st.ppi;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }

  outCv.addEventListener('pointerdown', e => {
    if (!st.out) return;
    const p = toBoard(e);
    const label = st.game ? $('#unit').value : $('#label').value.trim();
    if (label) {
      st.positions[label] = p;
      renderPositions();
      if (st.game) {
        // move on to the next unit not yet placed
        const opts = [...$('#unit').options];
        const next = opts.find(o => !st.positions[o.value]);
        if (next) $('#unit').value = next.value;
      }
      drawOut();
    } else {
      drawOut(p);
    }
    $('#omsg').textContent = `x ${p.x}", y ${p.y}"${label ? ` → ${label}` : ' (pick a unit to record it)'}`;
  });

  function renderPositions() {
    $('#pos').value = Object.keys(st.positions).length ? JSON.stringify(st.positions, null, 1) : '';
  }
  $('#copyp').onclick = () => copy($('#pos').value, '#omsg');
  $('#clearp').onclick = () => {
    st.positions = {};
    renderPositions();
    drawOut();
  };

  /** Optional: load a game so units can be picked by name, and photos saved to it. */
  async function loadGames() {
    const esc = s =>
      String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const games = await GameIndex.list();
    $('#game').insertAdjacentHTML(
      'beforeend',
      games
        .map(
          g =>
            `<option value="${esc(g.file)}" data-id="${esc(g.id)}">${esc(g.date)} · ${esc(g.title)}${g.source === 'saved' ? ' (saved)' : ''}</option>`,
        )
        .join(''),
    );
    setGame();
  }

  /** Save the straightened board as a photo of the game picked in step 4 (save service, logged in). */
  function uploadPhoto() {
    const opt = $('#game').selectedOptions[0];
    if (!opt || !opt.dataset.id) {
      $('#omsg').textContent = 'Pick the game in step 4 first.';
      return;
    }
    const name = prompt('Name for this photo, e.g. round-2-death-guard:', 'round-1');
    if (!name) return;
    st.out.toBlob(
      async blob => {
        try {
          const r = await Api.photos.upload(opt.dataset.id, blob, `${name}.jpg`);
          $('#omsg').textContent =
            `Saved as ${r.file}. In the game file, set that frame's "image" to: ${r.path}`;
        } catch (e) {
          $('#omsg').textContent = `Couldn't save the photo: ${e.message}`;
        }
      },
      'image/jpeg',
      0.9,
    );
  }
  $('#up').onclick = uploadPhoto;
  const showUpload = () => show('#up', !!Api.user());
  window.addEventListener('account-changed', showUpload);
  Api.status().then(showUpload);
  async function setGame() {
    const file = $('#game').value;
    st.game = null;
    if (file) {
      try {
        st.game = await (await fetch(file, { cache: 'no-cache' })).json();
      } catch (e) {
        st.game = null;
      }
    }
    show('#unit', !!st.game);
    show('#label', !st.game);
    if (st.game) {
      $('#unit').innerHTML = st.game.units
        .map(u => `<option value="${u.id}">${u.id} · ${u.name.replace(/</g, '&lt;')}</option>`)
        .join('');
      if (st.game.board) {
        $('#bw').value = st.game.board.w;
        $('#bh').value = st.game.board.h;
      }
    }
  }
  $('#game').onchange = setGame;

  async function copy(text, msgSel) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      $(msgSel).textContent = 'Copied.';
    } catch (e) {
      $(msgSel).textContent = 'Copy was blocked; select the text and copy it by hand.';
    }
  }

  loadGames();
})();
