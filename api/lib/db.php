<?php
/**
 * The SQLite database (storage/battle-projector.sqlite) and its schema.
 *
 * Migrations run in order on first use; PRAGMA user_version records which have run, so adding a
 * migration at the end of MIGRATIONS is all a schema change needs.
 */
declare(strict_types=1);

const BP_MIGRATIONS = [
    // 1: users, games, shared edits to datasheets/rules, photos, login throttling.
    "CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'player')),
        created TEXT NOT NULL
     );
     CREATE TABLE games (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        date TEXT,
        data TEXT NOT NULL,
        updated TEXT NOT NULL,
        updated_by TEXT NOT NULL
     );
     CREATE TABLE changes (
        path TEXT PRIMARY KEY,
        data TEXT,               -- NULL marks a repo file deleted
        updated TEXT NOT NULL,
        updated_by TEXT NOT NULL
     );
     CREATE TABLE photos (
        id INTEGER PRIMARY KEY,
        game TEXT NOT NULL,
        file TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        uploaded TEXT NOT NULL,
        uploaded_by TEXT NOT NULL,
        UNIQUE (game, file)
     );
     CREATE TABLE login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);
     CREATE INDEX login_attempts_ip ON login_attempts (ip, at);",
];

function bp_db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $pdo = new PDO('sqlite:' . bp_storage() . '/battle-projector.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    $version = (int) $pdo->query('PRAGMA user_version')->fetchColumn();
    for ($i = $version; $i < count(BP_MIGRATIONS); $i++) {
        $pdo->beginTransaction();
        $pdo->exec(BP_MIGRATIONS[$i]);
        $pdo->exec('PRAGMA user_version = ' . ($i + 1));
        $pdo->commit();
    }
    return $pdo;
}

/** Run a statement with parameters and return it (for fetch/fetchAll/rowCount). */
function bp_q(string $sql, array $params = []): PDOStatement
{
    $st = bp_db()->prepare($sql);
    $st->execute($params);
    return $st;
}

/** Current time as an ISO 8601 string (UTC). */
function bp_now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}
