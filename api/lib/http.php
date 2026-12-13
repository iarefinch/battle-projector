<?php
/**
 * Requests and responses: JSON in and out, errors, and the check that every write comes from the
 * site's own pages.
 *
 * Writes must carry the header "X-Battle-Projector: 1". Browsers only send custom headers on
 * cross-site requests after a CORS check this service never approves, so together with the
 * SameSite session cookie this stops other sites from acting as a logged-in player (CSRF).
 */
declare(strict_types=1);

/** Send a JSON response and stop. */
function bp_json($data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** Send an error ({ "error": message }) and stop. */
function bp_error(int $status, string $message): never
{
    bp_json(['error' => $message], $status);
}

function bp_method(): string
{
    return $_SERVER['REQUEST_METHOD'] ?? 'GET';
}

/** Only these methods are allowed for this endpoint. */
function bp_allow(array $methods): void
{
    if (!in_array(bp_method(), $methods, true)) {
        header('Allow: ' . implode(', ', $methods));
        bp_error(405, 'Method not allowed.');
    }
}

/** Refuse writes that don't come from the site's own pages (see the file comment). */
function bp_require_same_site(): void
{
    if (in_array(bp_method(), ['GET', 'HEAD'], true)) {
        return;
    }
    if (($_SERVER['HTTP_X_BATTLE_PROJECTOR'] ?? '') !== '1') {
        bp_error(403, 'Writes must come from the Battle Projector pages.');
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && parse_url($origin, PHP_URL_HOST) !== parse_url('//' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_HOST)) {
        bp_error(403, 'Writes must come from the Battle Projector pages.');
    }
}

/** The request body as decoded JSON (an array), or an error when it's too big or not JSON. */
function bp_body(int $maxBytes): array
{
    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len > $maxBytes) {
        bp_error(413, 'That is too large to save.');
    }
    $raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
    if ($raw === false || strlen($raw) > $maxBytes) {
        bp_error(413, 'That is too large to save.');
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        bp_error(400, 'Expected JSON.');
    }
    return $data;
}

/** Turn uncaught problems into a plain 500 without leaking details to the browser. */
function bp_handle_errors(): void
{
    ini_set('display_errors', '0');
    set_exception_handler(function (Throwable $e) {
        error_log('[battle-projector] ' . $e);
        bp_error(500, 'Something went wrong on the server.');
    });
    set_error_handler(function (int $no, string $str, string $file, int $line) {
        if (!(error_reporting() & $no)) {
            return false; // silenced with @ (e.g. probing an upload that isn't an image)
        }
        throw new ErrorException($str, 0, $no, $file, $line);
    });
}
