<?php
declare(strict_types=1);

require_once __DIR__ . '/settings.php';

// Asks Marketing for pages and links, and keeps the last good answer for when Marketing is down.

const MK_TIMEOUT_SECONDS = 3;
const MK_FRESH_PAGE = 60;
const MK_KEEP_PAGE = 604800;      // 7 days
const MK_FRESH_LINK = 300;
const MK_KEEP_LINK = 2592000;     // 30 days
const MK_PAUSE_WHEN_DOWN = 30;    // after a failed call nobody waits for Marketing for this long
const MK_MAX_BYTES = 4194304;

/** null when the folder cannot be used. The pages then still work, but without a copy for bad times. */
function mk_cache_dir(): ?string
{
    static $dir = false;
    if ($dir !== false) return $dir;

    $path = mk_setting('MARKETING_CACHE_DIR') ?: mk_private_dir() . '/.marketing-cache';
    if (!@is_dir($path)) @mkdir($path, 0700, true);
    if (!@is_dir($path) || !@is_writable($path)) {
        error_log('Marketing: the cache folder cannot be used: ' . $path);
        return $dir = null;
    }
    return $dir = $path;
}

function mk_copy_file(string $path): ?string
{
    $dir = mk_cache_dir();
    if ($dir === null) return null;
    $name = trim((string) preg_replace('~[^a-z0-9]+~', '-', strtolower($path)), '-');
    return $dir . '/' . substr($name, 0, 90) . '-' . substr(hash('sha256', $path), 0, 12) . '.json';
}

function mk_read_copy(?string $file): ?array
{
    if ($file === null || !@is_file($file)) return null;
    $copy = json_decode((string) @file_get_contents($file), true);
    return is_array($copy) && isset($copy['status'], $copy['at'], $copy['check']) ? $copy : null;
}

function mk_write_copy(?string $file, array $copy): void
{
    if ($file === null) return;
    $temp = @tempnam(dirname($file), 'new');
    if ($temp === false) return;
    $json = json_encode($copy, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($json === false || @file_put_contents($temp, $json) === false || !@rename($temp, $file)) @unlink($temp);
    if (random_int(1, 100) === 1) mk_sweep(dirname($file));
}

function mk_sweep(string $dir): void
{
    foreach (glob($dir . '/*') ?: [] as $file) {
        if (time() - (int) @filemtime($file) > MK_KEEP_LINK) @unlink($file);
    }
}

/**
 * One call to Marketing.
 * status: 200 with a body, 404 there is no such thing, 410 it was taken offline, 0 no usable answer.
 * no_answer: Marketing could not be reached at all, so asking again right away only makes visitors wait.
 */
function mk_fetch(string $path): array
{
    $nothing = ['status' => 0, 'body' => null, 'no_answer' => false];
    if (!mk_is_on()) return $nothing;
    if (!function_exists('curl_init')) {
        error_log('Marketing: PHP has no cURL extension.');
        return $nothing;
    }

    $curl = curl_init(mk_feed_base() . $path);
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => MK_TIMEOUT_SECONDS,
        CURLOPT_TIMEOUT => MK_TIMEOUT_SECONDS,
        CURLOPT_MAXFILESIZE => MK_MAX_BYTES,
        CURLOPT_HTTPHEADER => ['Accept: application/json', 'User-Agent: JenangGemi-Website/1.0'],
    ]);
    $body = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    $problem = curl_error($curl);
    unset($curl);

    $data = is_string($body) && strlen($body) <= MK_MAX_BYTES ? json_decode($body, true, 64) : null;
    if ($status === 200 && is_array($data) && ($data['ok'] ?? false) === true) return ['status' => 200, 'body' => $data];
    if ($status === 410) return ['status' => 410, 'body' => null];
    // A 404 only counts when Marketing itself says so. A broken deployment answers 404 with a web page.
    if ($status === 404 && is_array($data) && ($data['ok'] ?? null) === false) return ['status' => 404, 'body' => null];

    error_log('Marketing: no usable answer for ' . strtok($path, '?') . ' (' . ($problem !== '' ? $problem : 'status ' . $status) . ')');
    return ['no_answer' => $problem !== ''] + $nothing;
}

function mk_down_file(): ?string
{
    $dir = mk_cache_dir();
    return $dir === null ? null : $dir . '/down';
}

function mk_is_paused(): bool
{
    $file = mk_down_file();
    if ($file === null) return false;
    clearstatcache(true, $file);
    return time() - (int) @filemtime($file) < MK_PAUSE_WHEN_DOWN;
}

/**
 * The answer of Marketing, or the last good copy.
 * A failed call never means "taken offline": only a real 404 or 410 replaces a copy.
 * `from` is fresh, copy, old (Marketing is down) or none.
 *
 * $isGood checks the body, so that a wrong answer never replaces a good copy.
 */
function mk_ask(string $path, int $fresh, int $keep, callable $isGood): array
{
    $file = mk_copy_file($path);
    $copy = mk_read_copy($file);
    $now = time();
    if ($copy !== null && $now - (int) $copy['at'] > $keep) $copy = null;
    if ($copy !== null && $now < (int) $copy['check']) return $copy + ['from' => 'copy'];

    $old = $copy !== null ? ['from' => 'old'] + $copy : ['status' => 0, 'body' => null, 'from' => 'none'];
    if (mk_is_paused()) return $old;

    // Say first that somebody is asking. The others get the old copy at once and do not wait too.
    if ($copy !== null) mk_write_copy($file, ['check' => $now + MK_TIMEOUT_SECONDS + 2] + $copy);

    $answer = mk_fetch($path);
    if ($answer['status'] === 200 && !$isGood($answer['body'])) {
        error_log('Marketing: the answer for ' . strtok($path, '?') . ' does not have the agreed form.');
        $answer['status'] = 0;
    }
    if ($answer['status'] === 0) {
        if (!empty($answer['no_answer']) && ($down = mk_down_file()) !== null) @touch($down);
        if ($copy !== null) mk_write_copy($file, ['check' => $now + MK_PAUSE_WHEN_DOWN] + $copy);
        return $old;
    }

    $kept = ['status' => $answer['status'], 'body' => $answer['body'], 'at' => $now, 'check' => $now + $fresh];
    // Invented addresses are not kept. Otherwise anybody could fill the disk with them.
    if ($answer['status'] !== 404 || $copy !== null) mk_write_copy($file, $kept);
    return $kept + ['from' => 'fresh'];
}

function mk_is_page($page, string $kind = '', string $slug = ''): bool
{
    return is_array($page)
        && ($page['brand'] ?? '') === MK_BRAND
        && in_array($page['kind'] ?? '', ['landing', 'article'], true)
        && ($kind === '' || $page['kind'] === $kind)
        && ($slug === '' || ($page['slug'] ?? '') === $slug)
        && is_string($page['title'] ?? null) && trim($page['title']) !== ''
        && is_string($page['html'] ?? null);
}

function mk_ask_page(string $kind, string $slug): array
{
    return mk_ask(
        '/page?kind=' . $kind . '&slug=' . $slug,
        MK_FRESH_PAGE,
        MK_KEEP_PAGE,
        static fn (array $body): bool => mk_is_page($body['page'] ?? null, $kind, $slug)
    );
}

function mk_ask_list(string $kind): array
{
    return mk_ask('/pages?kind=' . $kind, MK_FRESH_PAGE, MK_KEEP_PAGE, static fn (array $body): bool => is_array($body['pages'] ?? null));
}

function mk_ask_link(string $code): array
{
    return mk_ask('/link/' . $code, MK_FRESH_LINK, MK_KEEP_LINK, static fn (array $body): bool => mk_safe_target($body['url'] ?? null) !== null);
}

/** Only the published items of this brand that have a usable address. */
function mk_list_items(array $answer, string $kind): array
{
    $items = [];
    foreach ((array) ($answer['body']['pages'] ?? []) as $item) {
        if (!is_array($item) || ($item['kind'] ?? '') !== $kind || ($item['brand'] ?? '') !== MK_BRAND) continue;
        if (!mk_is_slug($item['slug'] ?? null) || trim((string) ($item['title'] ?? '')) === '') continue;
        $items[] = $item;
    }
    return $items;
}

function mk_is_slug($slug): bool
{
    return is_string($slug) && strlen($slug) <= 100 && $slug !== 'preview' && preg_match('~^[a-z0-9]+(?:-[a-z0-9]+)*$~D', $slug) === 1;
}

/** An address that /go/ may send somebody to: always from Marketing, always https. Otherwise null. */
function mk_safe_target($url): ?string
{
    if (!is_string($url) || strlen($url) > 2000 || preg_match('~[\x00-\x20\x7f\\\\]~', $url)) return null;
    $parts = parse_url($url);
    if (!is_array($parts) || strtolower((string) ($parts['scheme'] ?? '')) !== 'https' || ($parts['host'] ?? '') === '') return null;
    if (isset($parts['user']) || isset($parts['pass'])) return null;
    return $url;
}

/** Tells Marketing that somebody went on to a marketplace or to WhatsApp. Call it when the visitor has the answer. */
function mk_count_handoff(string $code, string $page): void
{
    if (!mk_is_on() || !function_exists('curl_init') || mk_is_paused()) return;
    $event = ['event' => 'handoff', 'link' => $code, 'page' => $page, 'brand' => MK_BRAND, 'mark' => bin2hex(random_bytes(12))];
    $curl = curl_init(mk_collect_url());
    curl_setopt_array($curl, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => (string) json_encode(['events' => [$event]], JSON_UNESCAPED_SLASHES),
        CURLOPT_HTTPHEADER => ['Content-Type: text/plain; charset=utf-8', 'Origin: ' . MK_ORIGIN, 'User-Agent: JenangGemi-Website/1.0'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 2,
        CURLOPT_TIMEOUT => 2,
    ]);
    curl_exec($curl);
    unset($curl);
}
