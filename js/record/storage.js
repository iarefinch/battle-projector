/**
 * Record page: keeping recordings safe.
 *
 * Every change is saved in this browser at once (localStorage, one entry per recording), so a closed tab
 * or a flat phone loses nothing. Photos are kept as files in IndexedDB until the game is saved to the
 * server, which uploads them (js/api.js photos) and puts their paths in the frames.
 *
 *   RecordStorage.list()                 -> [{ id, title, date, phase }] recordings in this browser, newest first
 *   RecordStorage.load(id) / save(rec) / remove(id)
 *   RecordStorage.putPhoto(id, frame, blob) / getPhoto(id, frame) -> Blob | null
 *   RecordStorage.toServer(rec)          -> uploads photos not yet uploaded, then saves the game file
 *   RecordStorage.toReplay(game)         -> leaves the game for replay.html?recorded=1 and returns that URL
 */
const RecordStorage = (() => {
  'use strict';

  const PREFIX = 'battle-projector-record:';
  const REPLAY_KEY = 'battle-projector-recorded';
  const DB = 'battle-projector-record-photos';

  function list() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k.startsWith(PREFIX)) continue;
        const r = JSON.parse(localStorage.getItem(k));
        const L = r.live;
        out.push({ id: r.game.meta.id, title: r.game.meta.title, date: r.game.meta.date, phase: L.round ? `Round ${L.round}, ${L.phase}` : L.phase, saved: r.saved });
      }
    } catch {
      /* storage off */
    }
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  function load(id) {
    try {
      return JSON.parse(localStorage.getItem(PREFIX + id));
    } catch {
      return null;
    }
  }

  function save(rec) {
    try {
      localStorage.setItem(PREFIX + rec.game.meta.id, JSON.stringify(rec));
      return true;
    } catch {
      return false; // full or off: the page warns
    }
  }

  function remove(id) {
    try {
      localStorage.removeItem(PREFIX + id);
    } catch {
      /* nothing to remove */
    }
  }

  // ---------- photos (IndexedDB) ----------

  function db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('photos', mode);
      const req = fn(t.objectStore('photos'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  const putPhoto = (id, frame, blob) => tx('readwrite', s => s.put(blob, `${id}/${frame}`));
  const getPhoto = (id, frame) => tx('readonly', s => s.get(`${id}/${frame}`)).catch(() => null);

  // ---------- server ----------

  /** Upload photos not uploaded yet (frame.image starting "local:"), then save the game. Needs a login. */
  async function toServer(rec, game) {
    if (!Api.user()) throw new Error('Log in (top right) to save games on the server.');
    const id = rec.game.meta.id;
    for (const [i, f] of rec.game.frames.entries()) {
      if (!String(f.image || '').startsWith('local:')) continue;
      const blob = await getPhoto(id, i);
      if (!blob) continue;
      const name = `frame-${String(i).padStart(2, '0')}.jpg`;
      const up = await Api.photos.upload(id, blob, name);
      f.image = up.path;
    }
    save(rec);
    await Api.games.save(game());
    rec.saved = new Date().toISOString();
    save(rec);
  }

  function toReplay(game) {
    localStorage.setItem(REPLAY_KEY, JSON.stringify(game));
    return 'replay.html?recorded=1';
  }

  return { list, load, save, remove, putPhoto, getPhoto, toServer, toReplay, REPLAY_KEY };
})();
