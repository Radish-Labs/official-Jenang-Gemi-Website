<?php
declare(strict_types=1);

/*
 * Who may use the admin addresses of this website (admin-*.php).
 *
 * With personal accounts it is Executive itself, with a pass that it signs for two minutes, or somebody who is
 * signed in to the website admin, as far as their level goes. The fixed code from before counts only until the
 * owner switches the accounts on. staff-pass.php is the same file as in admin/ and in the other dashboards.
 */

require_once __DIR__ . '/staff-pass.php';

function jg_website_admin_require(string $oldToken, bool $changes): void
{
    $file = __DIR__ . '/config.runtime.php';
    $settings = is_file($file) ? (array) require $file : [];
    JgStaffPass::configure([
        'app' => 'website',
        'service' => rtrim((string) ($settings['accounts_url'] ?? '') ?: 'https://admin.jenanggemi.com', '/'),
        'memory' => __DIR__ . '/data/staff-login.php',
        'session' => static fn (): bool => true,
        'switch' => (string) ($settings['staff_accounts'] ?? ''),
    ]);
    $mode = JgStaffPass::mode();
    $level = JgStaffPass::caller((string) ($_SERVER['HTTP_X_JG_MACHINE_PASS'] ?? ''), 'website');
    if (JgStaffPass::reaches($level, $changes ? 'edit' : 'read')) return;
    if ($mode === 'old' && hash_equals($oldToken, (string) ($_SERVER['HTTP_X_JG_ADMIN_TOKEN'] ?? ''))) return;

    if ($level !== '') analyticsJsonResponse(['error' => 'You can look at this, but not change it.'], 403);
    if ($mode === 'unknown') analyticsJsonResponse(['error' => 'The accounts cannot be reached right now. Try again in a moment.'], 503);
    analyticsJsonResponse(['error' => 'Unauthorized'], 401);
}
