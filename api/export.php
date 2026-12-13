<?php
/**
 * Admin: everything stored on the server, for backups and for moving shared edits into the repo.
 *
 *   GET  ?what=changes      → a changes bundle for tools/apply-changes.js (same format as the pages' Export)
 *   GET  ?what=games        → { games: [game files] }
 *   POST { action: "clear-changes" } → { cleared }   after the bundle has been applied and pushed
 */
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

bp_allow(['GET', 'POST']);
bp_require_admin();

if (bp_method() === 'POST') {
    $b = bp_body(1000);
    if (($b['action'] ?? '') !== 'clear-changes') {
        bp_error(400, 'Unknown action.');
    }
    $n = bp_q('DELETE FROM changes')->rowCount();
    bp_json(['cleared' => $n]);
}

$what = $_GET['what'] ?? 'changes';
$date = gmdate('Y-m-d');
if ($what === 'games') {
    header("Content-Disposition: attachment; filename=\"battle-projector-games-$date.json\"");
    bp_json(['games' => array_map(fn($r) => json_decode($r['data']), bp_q('SELECT data FROM games ORDER BY date')->fetchAll())]);
}
$files = new stdClass();
$deleted = [];
foreach (bp_q('SELECT path, data FROM changes ORDER BY path') as $r) {
    if ($r['data'] === null) {
        $deleted[] = $r['path'];
    } else {
        $files->{$r['path']} = json_decode($r['data']);
    }
}
header("Content-Disposition: attachment; filename=\"battle-projector-changes-$date.json\"");
bp_json(['format' => 'battle-projector-changes', 'version' => 1, 'created' => bp_now(), 'files' => $files, 'deleted' => $deleted]);
