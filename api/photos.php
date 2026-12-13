<?php
/**
 * Table photos for games. Uploads are checked to be real images, resized to fit within
 * photo_max_side and re-encoded as JPEG, which also strips camera data such as GPS location.
 *
 *   GET  ?game=<id>                 → { photos: [{ file, path, bytes, uploaded, uploaded_by }] }
 *   GET  ?game=<id>&file=<name>     → the JPEG
 *   POST multipart: game, photo, [name]  → { file, path }   logged in; path goes in a frame's "image"
 *   DELETE ?game=<id>&file=<name>   → { ok }                 admin, or whoever uploaded it
 */
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

bp_allow(['GET', 'POST', 'DELETE']);

$game = (string) ($_GET['game'] ?? $_POST['game'] ?? '');
if (!preg_match(BP_SLUG, $game) || strlen($game) > 120) {
    bp_error(400, 'Which game? (?game=<id>)');
}
$dir = fn() => bp_storage("photos/$game");
$path = fn(string $file) => 'api/photos.php?game=' . rawurlencode($game) . '&file=' . rawurlencode($file);

switch (bp_method()) {
    case 'GET':
        if (isset($_GET['file'])) {
            $file = bp_photo_name((string) $_GET['file']);
            $full = $file ? bp_storage() . "/photos/$game/$file" : null;
            if (!$full || !is_file($full)) {
                bp_error(404, 'No such photo.');
            }
            header('Content-Type: image/jpeg');
            header('Content-Length: ' . filesize($full));
            header('Cache-Control: public, max-age=86400');
            header('X-Content-Type-Options: nosniff');
            readfile($full);
            exit;
        }
        $rows = bp_q('SELECT file, bytes, uploaded, uploaded_by FROM photos WHERE game = ? ORDER BY file', [$game])->fetchAll();
        bp_json(['photos' => array_map(fn($r) => $r + ['path' => $path($r['file'])], $rows)]);

    case 'POST':
        $u = bp_require_user();
        $up = $_FILES['photo'] ?? null;
        if (!$up || $up['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($up['tmp_name'])) {
            bp_error(400, 'No photo received (or it was larger than the server allows).');
        }
        if ($up['size'] > (int) bp_config()['max_photo_bytes']) {
            bp_error(413, 'That photo is too large.');
        }
        $info = @getimagesize($up['tmp_name']);
        if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) {
            bp_error(400, 'Send a JPEG, PNG or WebP image.');
        }
        $src = match ($info[2]) {
            IMAGETYPE_JPEG => imagecreatefromjpeg($up['tmp_name']),
            IMAGETYPE_PNG => imagecreatefrompng($up['tmp_name']),
            IMAGETYPE_WEBP => imagecreatefromwebp($up['tmp_name']),
        };
        [$w, $h] = [$info[0], $info[1]];
        $max = (int) bp_config()['photo_max_side'];
        $k = min(1, $max / max($w, $h));
        $dst = imagecreatetruecolor((int) round($w * $k), (int) round($h * $k));
        imagecopyresampled($dst, $src, 0, 0, 0, 0, imagesx($dst), imagesy($dst), $w, $h);

        $file = bp_photo_name((string) ($_POST['name'] ?? $up['name'] ?? 'photo')) ?? 'photo.jpg';
        $base = substr($file, 0, -4);
        for ($n = 2; is_file($dir() . "/$file"); $n++) {   // never overwrite: photo-2.jpg, photo-3.jpg …
            $file = "$base-$n.jpg";
        }
        imagejpeg($dst, $dir() . "/$file", (int) bp_config()['photo_quality']);
        bp_q('INSERT INTO photos (game, file, bytes, uploaded, uploaded_by) VALUES (?, ?, ?, ?, ?)',
            [$game, $file, filesize($dir() . "/$file"), bp_now(), $u['name']]);
        bp_json(['file' => $file, 'path' => $path($file)]);

    case 'DELETE':
        $u = bp_require_user();
        $file = bp_photo_name((string) ($_GET['file'] ?? ''));
        $row = $file ? bp_q('SELECT uploaded_by FROM photos WHERE game = ? AND file = ?', [$game, $file])->fetch() : null;
        if (!$row) {
            bp_error(404, 'No such photo.');
        }
        if ($u['role'] !== 'admin' && strcasecmp($row['uploaded_by'], $u['name']) !== 0) {
            bp_error(403, 'Only whoever uploaded it, or an admin, can delete this photo.');
        }
        @unlink($dir() . "/$file");
        bp_q('DELETE FROM photos WHERE game = ? AND file = ?', [$game, $file]);
        bp_json(['ok' => true]);
}
