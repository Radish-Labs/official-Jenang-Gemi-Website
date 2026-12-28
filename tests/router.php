<?php
// Only for tests: does with PHP's own web server what public/.htaccess does on the real one.
$path = strtok($_SERVER['REQUEST_URI'], '?');
$root = $_SERVER['DOCUMENT_ROOT'];
if (preg_match('~^/(?:p|artikel|go)(?:/.*)?$~', $path) || in_array($path, ['/sitemap-pages.xml', '/mk/site.json'], true)) {
    require $root . '/marketing.php';
    return true;
}
if (str_starts_with($path, '/marketing/')) {
    http_response_code(403);
    return true;
}
return false;
