/**
 * Tests for the PHP save service (api/), against PHP's built-in web server with a throwaway
 * storage folder. Skipped when PHP isn't installed.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const hasPhp = spawnSync('php', ['-v']).status === 0;
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}/api`;
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-api-'));
const env = { ...process.env, BP_STORAGE_DIR: storage };
let server;

/** A tiny client that keeps the session cookie, like a browser tab. */
function client() {
  let cookie = '';
  return async (method, url, body, { header = true, form } = {}) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (header) headers['X-Battle-Projector'] = '1';
    if (body && !form) headers['content-type'] = 'application/json';
    const res = await fetch(BASE + url, {
      method,
      headers,
      body: form || (body ? JSON.stringify(body) : undefined),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return {
      status: res.status,
      body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()),
    };
  };
}

const users = (...args) =>
  execFileSync('php', [path.join(ROOT, 'api/bin/users.php'), ...args], {
    env: { ...env, BP_PASSWORD: 'correct horse battery' },
  }).toString();
const game = require('../games/2026-12-07-death-guard-vs-emperors-children.json');

test('save service', { skip: !hasPhp && 'PHP not installed' }, async t => {
  server = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', ROOT], { env, stdio: 'ignore' });
  t.after(() => {
    server.kill();
    fs.rmSync(storage, { recursive: true, force: true });
  });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`${BASE}/session.php`);
      break;
    } catch (e) {
      await new Promise(r => setTimeout(r, 100));
    }
  }
  users('add', 'Adam', '--admin');
  users('add', 'Bea');
  assert.match(users('list'), /Adam\s+admin/);

  const adam = client(),
    bea = client(),
    anon = client();

  await t.test('nobody is logged in at first; wrong passwords are refused', async () => {
    assert.deepEqual((await anon('GET', '/session.php')).body, { user: null });
    assert.equal((await anon('POST', '/session.php', { name: 'Adam', password: 'nope' })).status, 401);
  });

  await t.test('log in, case-insensitive names', async () => {
    const r = await adam('POST', '/session.php', { name: 'adam', password: 'correct horse battery' });
    assert.deepEqual(r.body, { user: { name: 'Adam', role: 'admin' } });
    assert.deepEqual((await adam('GET', '/session.php')).body.user.name, 'Adam');
    assert.equal(
      (await bea('POST', '/session.php', { name: 'Bea', password: 'correct horse battery' })).status,
      200,
    );
  });

  await t.test('writes need the site header and a login', async () => {
    assert.equal((await adam('PUT', '/games.php', game, { header: false })).status, 403);
    assert.equal((await anon('PUT', '/games.php', game)).status, 401);
  });

  await t.test('games: save, list, fetch, refuse bad files', async () => {
    assert.equal((await bea('PUT', '/games.php', game)).status, 200);
    const list = (await anon('GET', '/games.php')).body.games;
    assert.equal(list.length, 1);
    assert.equal(list[0].updated_by, 'Bea');
    assert.deepEqual(list[0].factions, [game.sides.a.faction, game.sides.b.faction]);
    const one = await anon('GET', `/games.php?id=${game.meta.id}`);
    assert.equal(one.body.meta.id, game.meta.id);
    assert.equal(one.body.frames.length, game.frames.length);
    assert.equal((await bea('PUT', '/games.php', { ...game, version: 1 })).status, 400);
    assert.equal(
      (await bea('PUT', '/games.php', { ...game, meta: { ...game.meta, id: '../evil' } })).status,
      400,
    );
  });

  await t.test('games: only the last saver or an admin can delete', async () => {
    const mallory = client();
    users('add', 'Mallory');
    await mallory('POST', '/session.php', { name: 'Mallory', password: 'correct horse battery' });
    assert.equal((await mallory('DELETE', `/games.php?id=${game.meta.id}`)).status, 403);
    assert.equal((await adam('DELETE', `/games.php?id=${game.meta.id}`)).status, 200);
    assert.equal((await anon('GET', '/games.php')).body.games.length, 0);
  });

  await t.test('shared edits: save, read, refuse other paths, export as a bundle, clear', async () => {
    const ds = {
      id: 'test-legion/new-unit',
      name: 'New Unit',
      profiles: [{ name: 'X', M: 6, T: 4, Sv: 3, W: 1, Ld: 7, OC: 1 }],
    };
    assert.equal(
      (await bea('PUT', '/changes.php', { path: 'data/armies/test-legion/new-unit.json', data: ds }))
        .status,
      200,
    );
    assert.equal(
      (
        await bea('PUT', '/changes.php', {
          path: 'data/armies/test-legion/siege-walker.json',
          data: null,
        })
      ).status,
      200,
    );
    assert.equal((await bea('PUT', '/changes.php', { path: 'js/sim/engine.js', data: {} })).status, 400);
    assert.equal(
      (await bea('PUT', '/changes.php', { path: 'data/armies/../../api/x.json', data: {} })).status,
      400,
    );
    const all = (await anon('GET', '/changes.php')).body;
    assert.equal(all.files['data/armies/test-legion/new-unit.json'].name, 'New Unit');
    assert.deepEqual(all.deleted, ['data/armies/test-legion/siege-walker.json']);
    assert.equal(all.updated['data/armies/test-legion/new-unit.json'].by, 'Bea');
    assert.equal((await bea('GET', '/export.php')).status, 403);
    const bundle = (await adam('GET', '/export.php')).body;
    assert.equal(bundle.format, 'battle-projector-changes');
    assert.ok(bundle.files['data/armies/test-legion/new-unit.json']);
    assert.equal((await adam('POST', '/export.php', { action: 'clear-changes' })).body.cleared, 2);
  });

  await t.test('photos: upload is re-encoded as JPEG, listed, served; non-images refused', async () => {
    const png = fs.readFileSync(path.join(ROOT, 'tests/fixtures/tiny.png'));
    const form = new FormData();
    form.set('game', 'test-game');
    form.set('name', 'Round 1 TOP.png');
    form.set('photo', new Blob([png], { type: 'image/png' }), 'Round 1 TOP.png');
    const up = await bea('POST', '/photos.php', null, { form });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.file, 'round-1-top.jpg');
    const again = new FormData();
    again.set('game', 'test-game');
    again.set('photo', new Blob([png], { type: 'image/png' }), 'Round 1 TOP.png');
    assert.equal((await bea('POST', '/photos.php', null, { form: again })).body.file, 'round-1-top-2.jpg');
    const got = await anon('GET', '/photos.php?game=test-game&file=round-1-top.jpg');
    assert.equal(got.status, 200);
    assert.deepEqual([...got.body.subarray(0, 3)], [0xff, 0xd8, 0xff], 'JPEG');
    assert.equal((await anon('GET', '/photos.php?game=test-game')).body.photos.length, 2);
    const bad = new FormData();
    bad.set('game', 'test-game');
    bad.set('photo', new Blob(['not an image'], { type: 'image/png' }), 'x.png');
    assert.equal((await bea('POST', '/photos.php', null, { form: bad })).status, 400);
    assert.equal((await anon('GET', '/photos.php?game=../x&file=a.jpg')).status, 400);
  });

  await t.test('the changelog is for admins only', async () => {
    assert.equal((await anon('GET', '/changelog.php')).status, 401);
    assert.equal((await bea('GET', '/changelog.php')).status, 403);
    const r = await adam('GET', '/changelog.php');
    assert.equal(r.status, 200);
    assert.ok(r.body.entries.length);
  });

  await t.test('change password, log out', async () => {
    assert.equal(
      (
        await bea('POST', '/session.php', {
          action: 'password',
          current: 'wrong',
          password: 'something longer',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await bea('POST', '/session.php', {
          action: 'password',
          current: 'correct horse battery',
          password: 'short',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await bea('POST', '/session.php', {
          action: 'password',
          current: 'correct horse battery',
          password: 'a much longer one',
        })
      ).status,
      200,
    );
    assert.deepEqual((await bea('DELETE', '/session.php')).body, { user: null });
    assert.deepEqual((await bea('GET', '/session.php')).body, { user: null });
  });

  await t.test('too many failed logins are throttled', async () => {
    const x = client();
    let last;
    for (let i = 0; i < 11; i++) last = await x('POST', '/session.php', { name: 'Adam', password: 'bad' });
    assert.equal(last.status, 429);
  });
});
