<?php
/**
 * Shared edits to the rules catalogue and datasheets, made on the Rules and Units pages.
 * Stored by repo path and laid over the repo's files by js/library.js, so everyone sees them.
 * An admin exports them into the repo with export.php and tools/apply-changes.js.
 *
 *   GET                              → { files: { path: json }, deleted: [path], updated: { path: { at, by } } }
 *   PUT { path, data }               → { ok }   save an edit; data null marks a repo file deleted
 *   DELETE ?path=<path>              → { ok }   drop the edit (back to the repo's version)
 */
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

bp_allow(['GET', 'PUT', 'DELETE']);

switch (bp_method()) {
    case 'GET':
        $out = ['files' => new stdClass(), 'deleted' => [], 'updated' => new stdClass()];
        foreach (bp_q('SELECT path, data, updated, updated_by FROM changes ORDER BY path') as $r) {
            if ($r['data'] === null) {
                $out['deleted'][] = $r['path'];
            } else {
                $out['files']->{$r['path']} = json_decode($r['data']);
            }
            $out['updated']->{$r['path']} = ['at' => $r['updated'], 'by' => $r['updated_by']];
        }
        bp_json($out);

    case 'PUT':
        $u = bp_require_user();
        $b = bp_body((int) bp_config()['max_change_bytes'] + 1000);
        $path = (string) ($b['path'] ?? '');
        if (!bp_change_path_ok($path)) {
            bp_error(400, 'Only data/rules/rules.json and files in data/armies/ can be edited.');
        }
        $data = $b['data'] ?? null;
        if ($data !== null && !is_array($data)) {
            bp_error(400, 'data must be a JSON object, or null to delete.');
        }
        bp_q(
            'INSERT INTO changes (path, data, updated, updated_by) VALUES (?, ?, ?, ?)
             ON CONFLICT (path) DO UPDATE SET data = excluded.data, updated = excluded.updated, updated_by = excluded.updated_by',
            [$path, $data === null ? null : json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), bp_now(), $u['name']],
        );
        bp_json(['ok' => true]);

    case 'DELETE':
        bp_require_user();
        bp_q('DELETE FROM changes WHERE path = ?', [(string) ($_GET['path'] ?? '')]);
        bp_json(['ok' => true]);
}
