<?php
/**
 * Loaded first by every endpoint: the libraries, error handling and the same-site check for writes.
 */
declare(strict_types=1);

require __DIR__ . '/config.php';
require __DIR__ . '/http.php';
require __DIR__ . '/db.php';
require __DIR__ . '/auth.php';
require __DIR__ . '/validate.php';

bp_handle_errors();
bp_require_same_site();
