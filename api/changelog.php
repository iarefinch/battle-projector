<?php
/**
 * Admin: the changelog (data/changelog.json), which data/.htaccess keeps from being read directly.
 *
 *   GET → the file
 */
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

bp_allow(['GET']);
bp_require_admin();

$data = json_decode((string) @file_get_contents(dirname(__DIR__) . '/data/changelog.json'));
if ($data === null) {
    bp_error(500, "The changelog file can't be read.");
}
bp_json($data);
