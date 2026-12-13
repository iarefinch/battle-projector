<?php
/**
 * Manage accounts from the server's command line (over SSH). Not reachable from the web.
 *
 *   php api/bin/users.php add <name> [--admin]   create an account (asks for the password)
 *   php api/bin/users.php passwd <name>          set a new password
 *   php api/bin/users.php role <name> admin|player
 *   php api/bin/users.php remove <name>
 *   php api/bin/users.php list
 *
 * BP_PASSWORD in the environment supplies the password without a prompt (used by the tests).
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require __DIR__ . '/../lib/config.php';
require __DIR__ . '/../lib/db.php';
require __DIR__ . '/../lib/auth.php';

function fail(string $msg): never
{
    fwrite(STDERR, "$msg\n");
    exit(1);
}

/** Read a password twice without echoing it. */
function ask_password(): string
{
    $env = getenv('BP_PASSWORD');
    if ($env !== false) {
        return $env;
    }
    $read = function (string $label): string {
        fwrite(STDOUT, $label);
        @shell_exec('stty -echo');
        $v = rtrim((string) fgets(STDIN), "\r\n");
        @shell_exec('stty echo');
        fwrite(STDOUT, "\n");
        return $v;
    };
    $a = $read('Password: ');
    if ($a !== $read('Again: ')) {
        fail('The passwords differ.');
    }
    return $a;
}

[$cmd, $name] = [$argv[1] ?? '', $argv[2] ?? ''];
$find = fn(string $n) => bp_q('SELECT id, name, role FROM users WHERE name = ?', [$n])->fetch();

switch ($cmd) {
    case 'add':
        if (!preg_match('/^[\p{L}\p{N} ._-]{2,40}$/u', $name)) {
            fail('Names are 2–40 letters, digits, spaces, dots, dashes or underscores.');
        }
        if ($find($name)) {
            fail("$name already exists.");
        }
        $pw = ask_password();
        if ($p = bp_password_problem($pw)) {
            fail($p);
        }
        $role = in_array('--admin', $argv, true) ? 'admin' : 'player';
        bp_q('INSERT INTO users (name, hash, role, created) VALUES (?, ?, ?, ?)', [$name, password_hash($pw, PASSWORD_DEFAULT), $role, bp_now()]);
        echo "Added $name ($role).\n";
        break;
    case 'passwd':
        $u = $find($name) ?: fail("No user $name.");
        $pw = ask_password();
        if ($p = bp_password_problem($pw)) {
            fail($p);
        }
        bp_q('UPDATE users SET hash = ? WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $u['id']]);
        echo "Password changed for {$u['name']}.\n";
        break;
    case 'role':
        $u = $find($name) ?: fail("No user $name.");
        $role = $argv[3] ?? '';
        if (!in_array($role, ['admin', 'player'], true)) {
            fail('Role is admin or player.');
        }
        bp_q('UPDATE users SET role = ? WHERE id = ?', [$role, $u['id']]);
        echo "{$u['name']} is now $role.\n";
        break;
    case 'remove':
        $u = $find($name) ?: fail("No user $name.");
        bp_q('DELETE FROM users WHERE id = ?', [$u['id']]);
        echo "Removed {$u['name']}.\n";
        break;
    case 'list':
        foreach (bp_q('SELECT name, role, created FROM users ORDER BY name') as $u) {
            printf("%-24s %-7s %s\n", $u['name'], $u['role'], $u['created']);
        }
        break;
    default:
        fail("Usage: php api/bin/users.php add|passwd|role|remove|list <name>");
}
