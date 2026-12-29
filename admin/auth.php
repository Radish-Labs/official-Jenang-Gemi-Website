<?php
declare(strict_types=1);

const JG_ADMIN_CODE_HASH = 'ba7e42d060466c149e331452cc58339e64b62a3b61ed953e90f3ec274495f59d';

require_once __DIR__ . '/staff-pass.php';

/*
 * Who is here comes from the personal accounts, which live in Executive (staff-pass.php). Everything here that asks
 * for the code is the login from before. It counts until the owner switches the accounts on, and again if they switch back.
 */
JgStaffPass::configure([
    'app' => 'website',
    'service' => rtrim(jg_admin_setting('accounts_url') ?: 'https://admin.jenanggemi.com', '/'),
    'memory' => dirname(__DIR__) . '/data/staff-login.php',
    'session' => 'jg_admin_start_session',
    'switch' => jg_admin_setting('staff_accounts'),
    'home' => '/admin/dashboard/',
    'door' => '/admin/staff/',
]);

/** Private settings beside the admin folder, not in git: accounts_url, site_url, staff_accounts. */
function jg_admin_setting(string $name): string
{
    static $settings = null;
    $file = dirname(__DIR__) . '/config.runtime.php';
    $settings ??= is_file($file) ? (array) require $file : [];
    return trim((string) ($settings[$name] ?? ''));
}

function jg_admin_start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
        'httponly' => true,
        'samesite' => 'Strict',
    ]);

    session_name('jg_admin_session');
    session_start();
}

function jg_admin_is_authenticated(): bool
{
    $mode = JgStaffPass::mode();
    $here = JgStaffPass::state();
    if ($here['status'] === 'in') return true;
    // There is a pass, and nobody can say right now whether it counts. That never ends in a login page.
    if ($here['status'] === 'unknown' && $mode !== 'old') JgStaffPass::wait();
    if ($mode === 'on') {
        // A page goes to the sign-in. A request for data gets its plain "no".
        $path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
        if (PHP_SAPI !== 'cli' && !headers_sent() && ($_SERVER['REQUEST_METHOD'] ?? '') === 'GET' && !str_contains($path, '/api/') && !str_ends_with($path, '/analytics.php')) {
            JgStaffPass::begin((string) ($_SERVER['REQUEST_URI'] ?? '/admin/dashboard/'));
        }
        return false;
    }

    jg_admin_start_session();
    return !empty($_SESSION['jg_admin_authenticated']);
}

/** With personal accounts, whoever has the level "Look" may not change anything. */
function jg_admin_can_edit(): bool
{
    return JgStaffPass::person() === null || JgStaffPass::may('website', 'edit');
}

/** What the button to leave says. */
function jg_admin_leave_label(): string
{
    $person = JgStaffPass::person();
    return $person === null ? 'Lock Dashboard' : 'Sign out · ' . htmlspecialchars($person['name'], ENT_QUOTES, 'UTF-8');
}

/** The address of the website, and what shows it who is asking. */
function jg_admin_site(string $path): string
{
    return rtrim(jg_admin_setting('site_url') ?: 'https://jenanggemi.com', '/') . $path;
}

function jg_admin_site_header(): string
{
    return JgStaffPass::person() === null
        ? 'X-JG-Admin-Token: ' . JG_ADMIN_CODE_HASH
        : 'X-JG-Machine-Pass: ' . (string) ($_COOKIE[JgStaffPass::cookieName('jg_staff')] ?? '');
}

function jg_admin_attempt_login(string $code): bool
{
    // A login page from before the switch is still open somewhere: on to the new sign-in.
    if (JgStaffPass::mode() === 'on') JgStaffPass::begin('/admin/dashboard/');
    jg_admin_start_session();
    $normalized = trim($code);
    $candidateHash = hash('sha256', $normalized);

    if (!hash_equals(JG_ADMIN_CODE_HASH, $candidateHash)) {
        $_SESSION['jg_admin_authenticated'] = false;
        return false;
    }

    session_regenerate_id(true);
    $_SESSION['jg_admin_authenticated'] = true;
    $_SESSION['jg_admin_login_at'] = gmdate(DATE_ATOM);
    return true;
}

function jg_admin_logout(): void
{
    if (JgStaffPass::mode() === 'on' || JgStaffPass::person() !== null) {
        // A link on a strange site must not sign anybody out. Executive asks first in that case.
        if (in_array($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin', ['same-origin', 'none'], true)) JgStaffPass::end();
        JgStaffPass::go(JgStaffPass::signOutAddress());
    }
    jg_admin_start_session();
    $_SESSION = [];

    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'] ?? '', $params['secure'], $params['httponly']);
    }

    session_destroy();
}

function jg_admin_require_auth_json(): void
{
    if (jg_admin_is_authenticated()) {
        return;
    }

    http_response_code(401);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Unauthorized'], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

function jg_admin_require_auth_page(): void
{
    if (jg_admin_is_authenticated()) {
        return;
    }

    header('Location: ./dashboard');
    exit;
}

function jg_admin_require_edit_json(): void
{
    jg_admin_require_auth_json();
    if (jg_admin_can_edit()) return;
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'You can look at this, but not change it.'], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}
