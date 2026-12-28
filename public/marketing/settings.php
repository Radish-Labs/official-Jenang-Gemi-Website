<?php
declare(strict_types=1);

// The one setting of the Marketing pages: MARKETING_URL. Without it nothing in this folder does anything.
//
// It comes from marketing-config.php in the folder that contains the web root, or from the environment.
// See docs/MARKETING-INTEGRATION.md.

const MK_SITE = 'jenang-gemi';
const MK_BRAND = 'jenang-gemi';
const MK_ORIGIN = 'https://jenanggemi.com';

/** The folder that contains the web root. A new deployment replaces the web root, but not this folder. */
function mk_private_dir(): string
{
    $root = rtrim((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''), '/');
    return $root !== '' ? dirname($root) : dirname(__DIR__, 2);
}

function mk_config(): array
{
    static $config = null;
    if ($config !== null) return $config;

    $config = [];
    $file = mk_private_dir() . '/marketing-config.php';
    if (!@is_file($file)) return $config;

    // PHP can keep the old file in its memory for a while. A change must count at once, because it is also the kill switch.
    if (time() - (int) @filemtime($file) < 300 && function_exists('opcache_invalidate')) @opcache_invalidate($file, true);

    // A typing mistake in that file must not break the shop or its analytics.
    ob_start();
    try {
        $loaded = require $file;
        if (is_array($loaded)) $config = $loaded;
    } catch (Throwable $error) {
        error_log('Marketing: marketing-config.php cannot be read: ' . $error->getMessage());
    } finally {
        ob_end_clean();
    }
    return $config;
}

function mk_setting(string $name): string
{
    $config = mk_config();
    // The file wins, also when it is empty there. That makes it a kill switch.
    if (array_key_exists($name, $config)) return trim((string) $config[$name]);
    foreach ([getenv($name), $_SERVER[$name] ?? null, $_ENV[$name] ?? null] as $value) {
        if (is_string($value) && trim($value) !== '') return trim($value);
    }
    return '';
}

/** https://marketing.example.id/api/site/jenang-gemi, or '' while Marketing is switched off. */
function mk_feed_base(): string
{
    static $base = null;
    if ($base !== null) return $base;

    $url = rtrim(mk_setting('MARKETING_URL'), '/');
    if ($url === '') return $base = '';

    $parts = parse_url($url);
    $host = strtolower((string) ($parts['host'] ?? ''));
    $isLocal = in_array($host, ['127.0.0.1', 'localhost'], true);
    // No user name, no query, nothing unusual. Plain http is only for tests on the same computer.
    $isAddress = $host !== ''
        && preg_match('~^https?://[a-z0-9:/.\-_]+$~iD', $url) === 1
        && (strtolower($parts['scheme']) === 'https' || $isLocal);
    if (!$isAddress) {
        error_log('Marketing: MARKETING_URL is not an https address. The Marketing pages stay off.');
        return $base = '';
    }
    return $base = $url . '/api/site/' . MK_SITE;
}

function mk_is_on(): bool
{
    return mk_feed_base() !== '';
}

/** Where the browser reports a visit. '' while Marketing is switched off. */
function mk_collect_url(): string
{
    return mk_is_on() ? mk_feed_base() . '/collect' : '';
}
