/**
 * Tests for js/homography.js: corners map exactly, points round-trip, and a known
 * perspective (made by projecting a board through a tilted camera) is recovered.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Hm = require('../js/homography.js');

const close = (a, b, eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
// A photo taken at an angle: the far edge of the mat looks shorter than the near edge.
const PHOTO = [
  [412, 230],
  [1590, 262],
  [1880, 1180],
  [130, 1120],
];
const BOARD = Hm.boardCorners(60, 44);

test('the four corners land exactly on the board corners', () => {
  const H = Hm.solve(PHOTO, BOARD);
  PHOTO.forEach((p, i) => assert.ok(close(Hm.apply(H, p), BOARD[i]), `corner ${i}`));
});

test('board → photo → board round-trips', () => {
  const H = Hm.solve(PHOTO, BOARD),
    Hi = Hm.invert(H);
  for (const pt of [
    [30, 22],
    [3.5, 40],
    [57, 1.2],
  ]) {
    assert.ok(close(Hm.apply(H, Hm.apply(Hi, pt)), pt));
  }
});

test('recovers a known perspective', () => {
  // Project board points with a hand-made homography, then solve from the projected corners only.
  const K = [24, 3, 400, -1, 21, 230, 0.0002, 0.004, 1];
  const photo = BOARD.map(p => Hm.apply(K, p));
  const H = Hm.solve(photo, BOARD);
  const centre = Hm.apply(K, [30, 22]);
  assert.ok(close(Hm.apply(H, centre), [30, 22]));
});

test('rejects corners that are in a line', () => {
  assert.throws(
    () =>
      Hm.solve(
        [
          [0, 0],
          [1, 1],
          [2, 2],
          [3, 3],
        ],
        BOARD,
      ),
    /in a line/,
  );
});
