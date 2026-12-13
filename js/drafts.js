/**
 * Changes made on the Rules and Units pages, kept in this browser until they're saved to the repo.
 *
 * The site is static, so pages can't write files. Each changed file is stored here by its repo path
 * (e.g. data/datasheets/death-guard/plague-marines.json); js/library.js reads these over the repo's
 * files, so the simulator uses them straight away. "Export changes" downloads one bundle that
 * tools/apply-changes.js writes into the repo.
 *
 * Storage can be unavailable (private mode, some embedded views): every call degrades to an
 * in-memory store and `Drafts.persistent` says which one is in use.
 */
const Drafts = (() => {
  'use strict';

  const KEY = 'battle-projector-drafts';
  let memory = { files: {}, deleted: [] };
  let persistent = true;

  function read() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : { files: {}, deleted: [] };
    } catch (e) {
      persistent = false;
      return memory;
    }
  }
  function write(d) {
    memory = d;
    try {
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch (e) {
      persistent = false;
    }
    window.dispatchEvent(new CustomEvent('drafts-changed'));
  }

  return {
    get persistent() {
      read();
      return persistent;
    },
    /** Every change: { files: { path: json }, deleted: [path] }. */
    all: read,
    get: path => read().files[path],
    isDeleted: path => read().deleted.includes(path),
    count() {
      const d = read();
      return Object.keys(d.files).length + d.deleted.length;
    },
    /** Save a changed or new file. */
    set(path, json) {
      const d = read();
      d.files[path] = json;
      d.deleted = d.deleted.filter(p => p !== path);
      write(d);
    },
    /** Mark a repo file for deletion (and drop any draft of it). */
    remove(path, existsInRepo) {
      const d = read();
      delete d.files[path];
      if (existsInRepo && !d.deleted.includes(path)) d.deleted.push(path);
      write(d);
    },
    /** Forget the change to one file, going back to the repo's version. */
    revert(path) {
      const d = read();
      delete d.files[path];
      d.deleted = d.deleted.filter(p => p !== path);
      write(d);
    },
    clear() {
      write({ files: {}, deleted: [] });
    },
    /** One file holding every change, for tools/apply-changes.js. */
    bundle() {
      const d = read();
      return {
        format: 'battle-projector-changes',
        version: 1,
        created: new Date().toISOString(),
        files: d.files,
        deleted: d.deleted,
      };
    },
    /** Download the bundle as battle-projector-changes-<date>.json. */
    download() {
      const blob = new Blob([JSON.stringify(this.bundle(), null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `battle-projector-changes-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
  };
})();
