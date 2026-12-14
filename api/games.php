<?php
/**
 * Games saved by players (the same battle-replay files as games/ in the repo).
 *
 *   GET                 → { games: [{ id, title, date, factions, players, detachments, mission, deployment,
 *                            score, winner, updated, updated_by }] } (the same fields as games/index.json)
 *   GET  ?id=<id>       → the game file
 *   PUT  <game file>    → { id, updated }      save (create or replace); logged in
 *   DELETE ?id=<id>     → { ok }               the player who last saved it, or an admin
 */
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

bp_allow(['GET', 'PUT', 'DELETE']);

switch (bp_method()) {
    case 'GET':
        $id = $_GET['id'] ?? null;
        if ($id !== null) {
            $row = bp_q('SELECT data FROM games WHERE id = ?', [(string) $id])->fetch();
            if (!$row) {
                bp_error(404, 'No such game.');
            }
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-cache');
            header('X-Content-Type-Options: nosniff');
            echo $row['data'];
            exit;
        }
        $games = [];
        foreach (bp_q('SELECT id, title, date, data, updated, updated_by FROM games ORDER BY date DESC, updated DESC') as $r) {
            $g = json_decode($r['data'], true);
            $side = fn ($s, $k) => $g['sides'][$s][$k] ?? '';
            $games[] = [
                'id' => $r['id'], 'title' => $r['title'], 'date' => $r['date'],
                'factions' => [$side('a', 'faction'), $side('b', 'faction')],
                'players' => [$side('a', 'player'), $side('b', 'player')],
                'detachments' => [$side('a', 'detachment'), $side('b', 'detachment')],
                'mission' => $g['meta']['mission'] ?? '',
                'deployment' => $g['meta']['deployment'] ?? '',
                'score' => $g['meta']['result']['score'] ?? null,
                'winner' => $g['meta']['result']['winner'] ?? '',
                'updated' => $r['updated'], 'updated_by' => $r['updated_by'],
            ];
        }
        bp_json(['games' => $games]);

    case 'PUT':
        $u = bp_require_user();
        $g = bp_body((int) bp_config()['max_game_bytes']);
        $problem = bp_game_problem($g);
        if ($problem) {
            bp_error(400, $problem);
        }
        $now = bp_now();
        bp_q(
            'INSERT INTO games (id, title, date, data, updated, updated_by) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET title = excluded.title, date = excluded.date, data = excluded.data,
               updated = excluded.updated, updated_by = excluded.updated_by',
            [$g['meta']['id'], $g['meta']['title'], $g['meta']['date'] ?? null, json_encode($g, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $now, $u['name']],
        );
        bp_json(['id' => $g['meta']['id'], 'updated' => $now]);

    case 'DELETE':
        $u = bp_require_user();
        $row = bp_q('SELECT updated_by FROM games WHERE id = ?', [(string) ($_GET['id'] ?? '')])->fetch();
        if (!$row) {
            bp_error(404, 'No such game.');
        }
        if ($u['role'] !== 'admin' && strcasecmp($row['updated_by'], $u['name']) !== 0) {
            bp_error(403, 'Only the player who saved it last, or an admin, can delete this game.');
        }
        bp_q('DELETE FROM games WHERE id = ?', [(string) $_GET['id']]);
        bp_json(['ok' => true]);
}
