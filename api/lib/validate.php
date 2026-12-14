<?php
/**
 * Checks on what players send, before anything is stored. Deliberately structural: the detailed
 * format checks live in js/format.js and js/datasheet-check.js, which the pages run before saving.
 */
declare(strict_types=1);

const BP_SLUG = '/^[a-z0-9]+(?:-[a-z0-9]+)*$/';

/** Problem with a game file, or null when it can be stored. */
function bp_game_problem(array $g): ?string
{
    if (($g['format'] ?? '') !== 'battle-replay') {
        return 'Not a battle-replay game file.';
    }
    if (($g['version'] ?? null) !== 2) {
        return 'Game files must be format version 2 (the viewer upgrades older files; save from there).';
    }
    $id = $g['meta']['id'] ?? '';
    if (!is_string($id) || strlen($id) > 120 || !preg_match(BP_SLUG, $id)) {
        return 'meta.id must be lowercase letters, digits and dashes.';
    }
    if (!is_string($g['meta']['title'] ?? null) || $g['meta']['title'] === '') {
        return 'meta.title is missing.';
    }
    if (!is_array($g['units'] ?? null) || !is_array($g['frames'] ?? null) || !$g['frames']) {
        return 'A game needs units and frames.';
    }
    return null;
}

/** Only the rules catalogue and datasheet files can be edited through the service. */
function bp_change_path_ok(string $path): bool
{
    return $path === 'data/rules/rules.json'
        || (bool) preg_match('#^data/armies/[a-z0-9-]+/(lists/)?[a-z0-9_-]+\.json$#', $path);
}

/** A safe photo file name: lowercase letters, digits, dashes and underscores, .jpg. */
function bp_photo_name(string $name): ?string
{
    $base = strtolower(preg_replace('/\.[a-z0-9]+$/i', '', $name));
    $base = trim(preg_replace('/[^a-z0-9_-]+/', '-', $base), '-');
    return $base === '' || strlen($base) > 80 ? null : "$base.jpg";
}
