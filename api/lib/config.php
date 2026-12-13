<?php
/**
 * Settings for the save service.
 *
 * Defaults live here. The server's own values go in api/config.local.php (copy config.example.php),
 * which is never committed and never overwritten by a deploy. BP_STORAGE_DIR in the environment
 * overrides the storage folder (used by the tests).
 */
declare(strict_types=1);

function bp_config(): array
{
    static $cfg = null;
    if ($cfg !== null) {
        return $cfg;
    }
    $cfg = [
        // Where the database, sessions and photos live. Best outside the web root (see docs/server.md).
        'storage_dir' => dirname(__DIR__, 2) . '/storage',
        'session_days' => 30,                 // how long a login lasts
        'max_game_bytes' => 5 * 1024 * 1024,  // one game file
        'max_change_bytes' => 1024 * 1024,    // one datasheet or the rules catalogue
        'max_photo_bytes' => 15 * 1024 * 1024,
        'photo_max_side' => 2400,             // photos are resized to fit within this (px)
        'photo_quality' => 85,                // JPEG quality after re-encoding
        'login_attempts' => 10,               // failed logins allowed per IP …
        'login_window' => 900,                // … within this many seconds
    ];
    $local = dirname(__DIR__) . '/config.local.php';
    if (is_file($local)) {
        $over = require $local;
        if (is_array($over)) {
            $cfg = array_merge($cfg, $over);
        }
    }
    $env = getenv('BP_STORAGE_DIR');
    if ($env) {
        $cfg['storage_dir'] = $env;
    }
    return $cfg;
}

/**
 * The storage folder (created on first use, with a rule that stops the web server serving it
 * if it happens to sit inside the web root). Returns the path without a trailing slash.
 */
function bp_storage(string $sub = ''): string
{
    $dir = rtrim(bp_config()['storage_dir'], '/');
    if (!is_dir($dir)) {
        mkdir($dir, 0750, true);
    }
    if (!is_file("$dir/.htaccess")) {
        file_put_contents("$dir/.htaccess", "Require all denied\n");
    }
    if ($sub === '') {
        return $dir;
    }
    $path = "$dir/$sub";
    if (!is_dir($path)) {
        mkdir($path, 0750, true);
    }
    return $path;
}
