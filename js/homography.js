/**
 * Perspective maths for straightening table photos.
 *
 * A homography is the 3×3 matrix that maps one flat quadrilateral onto another, which is exactly
 * what a photo of a flat mat taken at an angle is. Given the four mat corners in the photo (pixels)
 * and the same corners on the board (inches), it maps any photo point to board inches and back.
 *
 * Shared by the alignment page (global `Homography`) and Node tests. No dependencies, no DOM.
 *
 *   const H = Homography.solve(photoCorners, boardCorners);  // 4 × [x, y] each, same order
 *   Homography.apply(H, [px, py])   → [x, y] on the board
 *   Homography.invert(H)            → the matrix for board → photo
 */
(function (root) {
  'use strict';

  /** Solve A·x = b for a small square system by Gaussian elimination with partial pivoting. */
  function solveLinear(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12)
        throw new Error('The four corners are in a line or repeated; place them on the mat corners.');
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    const x = new Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
      x[r] = s / M[r][r];
    }
    return x;
  }

  /**
   * The homography H (row-major, 9 numbers, H[8] = 1) taking each src[i] to dst[i].
   * Uses the standard direct linear transform: 2 equations per point pair, 8 unknowns.
   */
  function solve(src, dst) {
    if (src.length !== 4 || dst.length !== 4) throw new Error('Need exactly four corners.');
    const A = [],
      b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i],
        [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      b.push(v);
    }
    return [...solveLinear(A, b), 1];
  }

  /** Map a point through H. */
  function apply(H, [x, y]) {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  /** Inverse of H (adjugate / determinant), normalised so the last element is 1. */
  function invert(H) {
    const [a, b, c, d, e, f, g, h, i] = H;
    const A = e * i - f * h,
      B = -(d * i - f * g),
      C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) throw new Error('This mapping cannot be inverted.');
    const inv = [
      A,
      -(b * i - c * h),
      b * f - c * e,
      B,
      a * i - c * g,
      -(a * f - c * d),
      C,
      -(a * h - b * g),
      a * e - b * d,
    ];
    const k = inv[8];
    return inv.map(v => v / k);
  }

  /** The board's corners in inches, in the order the alignment page asks for them: TL, TR, BR, BL. */
  const boardCorners = (w, h) => [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];

  const api = { solve, apply, invert, boardCorners };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Homography = api;
})(this);
