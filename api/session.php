<?php
/**
 * Who is logged in, logging in and out, and changing your own password.
 *
 *   GET                                    → { user: { name, role } | null }
 *   POST   { name, password }              → { user }            log in
 *   POST   { action: "password", current, password } → { ok }   change your password
 *   DELETE                                 → { user: null }      log out
 */
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

bp_allow(['GET', 'POST', 'DELETE']);
$public = fn(?array $u) => $u ? ['name' => $u['name'], 'role' => $u['role']] : null;

switch (bp_method()) {
    case 'GET':
        bp_json(['user' => $public(bp_user())]);

    case 'POST':
        $b = bp_body(10_000);
        if (($b['action'] ?? '') === 'password') {
            $u = bp_require_user();
            $row = bp_q('SELECT hash FROM users WHERE id = ?', [$u['id']])->fetch();
            if (!password_verify((string) ($b['current'] ?? ''), $row['hash'])) {
                bp_error(400, 'Your current password is wrong.');
            }
            $problem = bp_password_problem((string) ($b['password'] ?? ''));
            if ($problem) {
                bp_error(400, $problem);
            }
            bp_q('UPDATE users SET hash = ? WHERE id = ?', [password_hash((string) $b['password'], PASSWORD_DEFAULT), $u['id']]);
            bp_json(['ok' => true]);
        }
        $user = bp_login((string) ($b['name'] ?? ''), (string) ($b['password'] ?? ''));
        bp_json(['user' => $public($user)]);

    case 'DELETE':
        bp_logout();
        bp_json(['user' => null]);
}
