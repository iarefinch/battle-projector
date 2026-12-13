<?php
/**
 * Logins: PHP sessions kept in storage/sessions, passwords hashed with password_hash, and a limit
 * on failed attempts per IP address. Accounts are created on the server (api/bin/users.php).
 *
 * Roles: "player" can save games, photos and edits; "admin" can also delete anyone's games and
 * export or clear the shared edits.
 */
declare(strict_types=1);

function bp_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $days = (int) bp_config()['session_days'];
    $https = ($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off'
        || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    session_save_path(bp_storage('sessions'));
    session_name('bp_session');
    ini_set('session.gc_maxlifetime', (string) ($days * 86400));
    ini_set('session.use_strict_mode', '1');
    session_set_cookie_params([
        'lifetime' => $days * 86400,
        'path' => '/',
        'secure' => $https,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/** The logged-in user ({ id, name, role }) or null. */
function bp_user(): ?array
{
    static $user = false;
    if ($user !== false) {
        return $user;
    }
    bp_session_start();
    $id = $_SESSION['uid'] ?? null;
    $user = $id ? (bp_q('SELECT id, name, role FROM users WHERE id = ?', [$id])->fetch() ?: null) : null;
    return $user;
}

function bp_require_user(): array
{
    $u = bp_user();
    if (!$u) {
        bp_error(401, 'Log in to save.');
    }
    return $u;
}

function bp_require_admin(): array
{
    $u = bp_require_user();
    if ($u['role'] !== 'admin') {
        bp_error(403, 'Only an admin can do that.');
    }
    return $u;
}

/** Check a name and password; on success start a fresh session. Returns the user or an error. */
function bp_login(string $name, string $password): array
{
    $cfg = bp_config();
    $ip = $_SERVER['REMOTE_ADDR'] ?? '?';
    $since = time() - (int) $cfg['login_window'];
    bp_q('DELETE FROM login_attempts WHERE at < ?', [$since]);
    $tries = (int) bp_q('SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND at >= ?', [$ip, $since])->fetchColumn();
    if ($tries >= (int) $cfg['login_attempts']) {
        bp_error(429, 'Too many failed logins. Try again in a few minutes.');
    }
    $row = bp_q('SELECT id, name, role, hash FROM users WHERE name = ?', [trim($name)])->fetch();
    if (!$row || !password_verify($password, $row['hash'])) {
        bp_q('INSERT INTO login_attempts (ip, at) VALUES (?, ?)', [$ip, time()]);
        bp_error(401, 'Wrong name or password.');
    }
    if (password_needs_rehash($row['hash'], PASSWORD_DEFAULT)) {
        bp_q('UPDATE users SET hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $row['id']]);
    }
    bp_session_start();
    session_regenerate_id(true);
    $_SESSION['uid'] = (int) $row['id'];
    return ['id' => (int) $row['id'], 'name' => $row['name'], 'role' => $row['role']];
}

function bp_logout(): void
{
    bp_session_start();
    $_SESSION = [];
    session_destroy();
    setcookie('bp_session', '', ['expires' => time() - 3600, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax']);
}

/** Minimum password rules, shared by the CLI and the change-password endpoint. */
function bp_password_problem(string $password): ?string
{
    if (strlen($password) < 10) {
        return 'Use at least 10 characters.';
    }
    return null;
}
