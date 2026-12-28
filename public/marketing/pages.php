<?php
declare(strict_types=1);

require_once __DIR__ . '/feed.php';
require_once __DIR__ . '/clean.php';

// Landing pages (/p/…), articles (/artikel/…), short links (/go/…) and their sitemap.
// The look comes from two templates that the normal build makes: marketing/landing.html and marketing/article.html.

const MK_PRODUCTS = [
    'bubur' => ['name' => 'Jenang Gemi Bubur', 'path' => '/bubur.html'],
    'jamu' => ['name' => 'Jenang Gemi Jamu', 'path' => '/jamu.html'],
];
const MK_DISCLAIMER = 'Jenang Gemi bukan obat dan kami tidak mengklaim dapat menyembuhkan penyakit apa pun.';

function mk_escape($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function mk_route(): void
{
    $path = (string) strtok((string) ($_SERVER['REQUEST_URI'] ?? '/'), '?');
    if ($path === '/mk/site.json') {
        mk_send_site();
        return;
    }
    header('Content-Type: text/html; charset=utf-8');
    if (!mk_is_on()) {
        mk_send_plain(404, 'Halaman tidak ditemukan', 'Alamat ini tidak tersedia.');
        return;
    }
    if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) {
        header('Allow: GET, HEAD');
        mk_send_plain(405, 'Tidak tersedia', 'Alamat ini hanya untuk dibaca.');
        return;
    }

    if ($path === '/sitemap-pages.xml') mk_send_sitemap();
    elseif (preg_match('~^/go(?:/(.*))?$~D', $path, $match)) mk_send_link(rtrim($match[1] ?? '', '/'));
    elseif (preg_match('~^/p/preview/?$~D', $path)) mk_send_preview();
    elseif ($path === '/artikel') mk_redirect('/artikel/');
    elseif ($path === '/artikel/') mk_send_list();
    elseif (preg_match('~^/(p|artikel)/([^/]+)(/?)$~D', $path, $match) && mk_is_slug($match[2])) {
        if ($match[3] === '') mk_redirect($path . '/');
        else mk_send_page($match[1] === 'p' ? 'landing' : 'article', $match[2]);
    } else mk_send_missing(404);
}

/**
 * Tells the browser where to report a visit, when it cannot learn that from analytics.php (see marketing-attribution.js).
 * "Off" is a normal answer and no 404: an error would stand in the console of the visitor.
 */
function mk_send_site(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: ' . (mk_is_on() ? 'no-store, max-age=0' : 'private, max-age=300'));
    header('X-Robots-Tag: noindex, nofollow');
    echo json_encode(mk_is_on() ? ['ok' => true, 'collect' => mk_collect_url()] : ['ok' => false], JSON_UNESCAPED_SLASHES);
}

/** Only for addresses on this website that were checked before. The question part is kept: it holds the campaign. */
function mk_redirect(string $path): void
{
    $query = (string) ($_SERVER['QUERY_STRING'] ?? '');
    header('Cache-Control: no-cache');
    header('Location: ' . $path . ($query !== '' ? '?' . $query : ''), true, 301);
}

function mk_page_path(string $kind, string $slug): string
{
    return ($kind === 'article' ? '/artikel/' : '/p/') . $slug . '/';
}

// ---- Pages ----

function mk_send_page(string $kind, string $slug): void
{
    $answer = mk_ask_page($kind, $slug);
    header('X-Marketing-Feed: ' . $answer['from']);
    if ($answer['status'] !== 200) {
        mk_send_missing($answer['status']);
        return;
    }
    mk_show($answer['body']['page'], false);
}

function mk_send_preview(): void
{
    header('Cache-Control: private, no-store, max-age=0');
    header('X-Robots-Tag: noindex, nofollow');
    // The address holds the token. Other websites and our own counts only get to see the host name.
    header('Referrer-Policy: origin');
    $token = $_GET['token'] ?? '';
    if (!is_string($token) || preg_match('~^[A-Za-z0-9._\-]{8,300}$~D', $token) !== 1) {
        mk_send_missing(404);
        return;
    }
    $answer = mk_fetch('/preview?token=' . rawurlencode($token));
    $page = $answer['body']['page'] ?? null;
    if ($answer['status'] !== 200 || !mk_is_page($page)) {
        mk_send_missing($answer['status'] === 200 ? 0 : $answer['status']);
        return;
    }
    mk_show($page, true);
}

function mk_show(array $page, bool $preview): void
{
    $isArticle = $page['kind'] === 'article';
    $body = mk_clean_html($page['html'], !$isArticle);
    $template = mk_template($isArticle ? 'article' : 'landing');
    if ($body === null || $template === null) {
        mk_send_missing(0);
        return;
    }

    $products = mk_page_products($page, $body);
    $body = mk_place_products($body, $products);
    $slug = mk_is_slug($page['slug'] ?? null) ? $page['slug'] : '';
    $path = $slug === '' ? '/' : mk_page_path($page['kind'], $slug);
    $seo = is_array($page['seo'] ?? null) ? $page['seo'] : [];
    $image = mk_image($seo['image'] ?? null);
    $title = trim((string) ($seo['title'] ?? '')) ?: trim($page['title']) . ' | Jenang Gemi';
    $description = trim((string) ($seo['description'] ?? '')) ?: trim((string) ($page['summary'] ?? ''));
    $robots = !$preview && ($seo['index'] ?? false) === true ? 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1' : 'noindex,nofollow';

    if (!$preview) header('Cache-Control: private, no-cache');
    header('X-Robots-Tag: ' . $robots);
    echo mk_fill($template, [
        'lang' => preg_match('~^[a-z]{2}$~D', (string) ($page['lang'] ?? '')) === 1 ? $page['lang'] : 'id',
        'locale' => ($page['lang'] ?? '') === 'en' ? 'en_ID' : 'id_ID',
        'title' => mk_escape($title),
        'description' => mk_escape($description),
        'robots' => $robots,
        'path' => mk_escape(ltrim($path, '/')),
        'og_type' => $isArticle ? 'article' : 'website',
        'og_image' => $image === '' ? '' : '<meta property="og:image" content="' . mk_escape($image) . '"><meta name="twitter:image" content="' . mk_escape($image) . '">',
        'data' => $isArticle && !$preview ? mk_article_data($page, $path, $title, $description, $image) : '',
        'page_key' => $slug === '' ? '' : $page['kind'] . '/' . $slug,
        'collect_url' => $preview ? '' : mk_escape(mk_collect_url()),
        'preview' => $preview ? '1' : '',
        'preview_bar' => $preview ? mk_preview_bar($page) : '',
        'product' => $products[0] ?? '',
        'nav_button' => $products === []
            ? '<a class="btn btn-primary landing-nav-cta" href="/#produk">Lihat Produk</a>'
            : '<button class="btn btn-primary landing-nav-cta" type="button" data-order-scroll data-cta-location="sticky-nav">Beli Sekarang</button>',
        'menu' => 'active',
        'main' => $isArticle ? mk_article_main($page, $body, $image, $preview) : mk_landing_main($page, $body),
    ]);
}

/** Which of our two products this page sells, in the order of the page. Keys of the other website are left out. */
function mk_page_products(array $page, string $body): array
{
    $keys = [];
    if (preg_match_all('~data-mk-(?:products|buy)="([^"]*)"~', $body, $matches)) $keys = explode(',', implode(',', $matches[1]));
    if (is_array($page['products'] ?? null)) $keys = array_merge($keys, array_filter($page['products'], 'is_string'));
    return array_values(array_unique(array_filter(array_map('trim', $keys), static fn (string $key): bool => isset(MK_PRODUCTS[$key]))));
}

/** Puts plain links in the product places, for search engines and slow phones. The script turns them into the order form. */
function mk_place_products(string $body, array $products): string
{
    $pattern = '~<div\b[^>]*\bdata-mk-products="([^"]*)"[^>]*>.*?</div>~s';
    // A button can name a product that stands in no place. It gets one at the end, because the button jumps to its order form.
    preg_match_all($pattern, $body, $places);
    $missing = array_diff($products, array_map('trim', explode(',', implode(',', $places[1]))));
    if ($missing !== []) $body .= '<div class="mk-products" data-mk-products="' . implode(',', $missing) . '"></div>';
    $hasPlace = str_contains($body, 'id="produk"');
    return (string) preg_replace_callback($pattern, static function (array $match) use (&$hasPlace): string {
        $keys = array_values(array_filter(array_map('trim', explode(',', $match[1])), static fn (string $key): bool => isset(MK_PRODUCTS[$key])));
        if ($keys === []) return '';
        $links = array_map(static fn (string $key): string => '<a href="' . MK_PRODUCTS[$key]['path'] . '">' . MK_PRODUCTS[$key]['name'] . '</a>', $keys);
        $id = $hasPlace ? '' : ' id="produk"';
        $hasPlace = true;
        return '<div class="mk-products"' . $id . ' data-mk-products="' . implode(',', $keys) . '">' . implode(' ', $links) . '</div>';
    }, $body);
}

function mk_landing_main(array $page, string $body): string
{
    // Every page needs one main title, also when somebody made it without a hero.
    $head = str_contains($body, '<h1') ? '' : '<section class="mk-hero"><h1>' . mk_escape($page['title']) . '</h1><p>' . mk_escape($page['summary'] ?? '') . '</p></section>';
    return '<div class="mk-page">' . $head . $body . '</div>';
}

function mk_article_main(array $page, string $body, string $image, bool $preview): string
{
    $facts = array_filter([
        trim((string) ($page['author'] ?? '')),
        mk_date($page['published_at'] ?? null),
        (int) ($page['minutes'] ?? 0) > 0 ? (int) $page['minutes'] . ' menit baca' : '',
    ]);
    $topic = trim((string) ($page['topic'] ?? ''));
    $summary = trim((string) ($page['summary'] ?? ''));
    // No cover when the text already starts with a picture or shows this one.
    $hasCover = $image !== '' && !str_contains($body, mk_escape($image)) && preg_match('~^\s*<[a-z]+ class="mk-(?:hero|image|video|gallery)"~', $body) !== 1;

    $html = '<main class="mk-article"><div class="container mk-article-container">'
        . '<nav class="breadcrumb-nav" aria-label="Breadcrumb"><a href="/">Beranda</a><span>/</span><a href="/artikel/">Artikel</a></nav>'
        . '<header class="mk-article-head">'
        . ($topic !== '' ? '<span class="eyebrow">' . mk_escape($topic) . '</span>' : '')
        . '<h1>' . mk_escape($page['title']) . '</h1>'
        . ($summary !== '' ? '<p class="mk-article-summary">' . mk_escape($summary) . '</p>' : '')
        . ($facts !== [] ? '<p class="mk-article-facts">' . implode('<span aria-hidden="true">•</span>', array_map(static fn ($fact): string => '<span>' . mk_escape($fact) . '</span>', $facts)) . '</p>' : '')
        . '</header>'
        . ($hasCover ? '<img class="mk-article-cover" src="' . mk_escape($image) . '" alt="">' : '')
        . '<div class="mk-page">' . $body . '</div>'
        . '<p class="mk-disclaimer">' . MK_DISCLAIMER . '</p>'
        . '</div>';

    if (!$preview) {
        // The other articles are an extra. When this article already took its time, nobody waits for them too.
        $mayWait = microtime(true) - (float) ($_SERVER['REQUEST_TIME_FLOAT'] ?? 0) < 1;
        $others = array_filter(mk_list_items(mk_ask_list('article', $mayWait), 'article'), static fn (array $item): bool => $item['slug'] !== ($page['slug'] ?? ''));
        if ($others !== []) {
            $html .= '<section class="mk-more"><div class="container"><h2>Artikel lainnya</h2><div class="mk-cards">'
                . implode('', array_map('mk_card', array_slice($others, 0, 3))) . '</div></div></section>';
        }
    }
    return $html . '</main>';
}

function mk_card(array $item): string
{
    $image = mk_image($item['image'] ?? null);
    $topic = trim((string) ($item['topic'] ?? ''));
    return '<a class="mk-card" href="' . mk_page_path('article', $item['slug']) . '">'
        . ($image !== '' ? '<img src="' . mk_escape($image) . '" alt="" loading="lazy">' : '<span class="mk-card-blank" aria-hidden="true"></span>')
        . '<span class="mk-card-text">'
        . ($topic !== '' ? '<span class="mk-card-topic">' . mk_escape($topic) . '</span>' : '')
        . '<strong>' . mk_escape($item['title']) . '</strong>'
        . '<span class="mk-card-summary">' . mk_escape($item['summary'] ?? '') . '</span>'
        . '<span class="mk-card-date">' . mk_escape(mk_date($item['published_at'] ?? null)) . '</span>'
        . '</span></a>';
}

function mk_send_list(): void
{
    $answer = mk_ask_list('article');
    header('X-Marketing-Feed: ' . $answer['from']);
    if ($answer['status'] !== 200) {
        mk_send_missing(0);
        return;
    }
    $items = mk_list_items($answer, 'article');
    $main = '<main class="mk-article"><div class="container">'
        . '<header class="mk-list-head"><span class="eyebrow">Artikel</span><h1>Artikel Jenang Gemi</h1>'
        . '<p class="mk-article-summary">Panduan, cara penyajian, dan cerita seputar pati umbi garut untuk rutinitas harian Anda.</p></header>'
        . ($items === []
            ? '<p class="mk-list-empty">Belum ada artikel. Silakan kembali lagi nanti.</p>'
            : '<div class="mk-cards mk-cards-list">' . implode('', array_map('mk_card', $items)) . '</div>')
        . '<p class="mk-disclaimer">' . MK_DISCLAIMER . '</p></div></main>';
    header('Cache-Control: private, no-cache');
    mk_send_shell($main, [
        'title' => 'Artikel | Jenang Gemi',
        'description' => 'Panduan, cara penyajian, dan cerita seputar pati umbi garut dari Jenang Gemi.',
        'robots' => $items === [] ? 'noindex,follow' : 'index,follow,max-image-preview:large',
        'path' => 'artikel/',
        'menu' => 'active',
        'collect_url' => mk_escape(mk_collect_url()),
    ]);
}

/** 404 there is no such page, 410 it was taken offline, 0 Marketing is down and there is no copy. */
function mk_send_missing(int $status): void
{
    $status = in_array($status, [404, 410], true) ? $status : 503;
    if ($status === 503) header('Retry-After: 60');
    [$title, $text] = $status === 503
        ? ['Halaman sedang tidak tersedia', 'Silakan coba lagi sebentar lagi. Toko kami tetap buka.']
        : ['Halaman tidak ditemukan', 'Halaman ini tidak tersedia atau sudah berakhir.'];
    http_response_code($status);
    header('Cache-Control: no-store, max-age=0');
    mk_send_shell(
        '<main class="mk-article"><div class="container mk-message"><h1>' . $title . '</h1><p class="mk-article-summary">' . $text . '</p>'
        . '<p class="mk-message-links"><a class="btn btn-primary" href="/bubur.html">Jenang Gemi Bubur</a><a class="btn btn-outline" href="/jamu.html">Jenang Gemi Jamu</a></p></div></main>',
        ['title' => $title . ' | Jenang Gemi', 'description' => $text, 'robots' => 'noindex,nofollow']
    );
}

/** A page of our own text with the menu and the footer of the website. Values must already be escaped. */
function mk_send_shell(string $main, array $values): void
{
    $template = mk_template('article');
    header('X-Robots-Tag: ' . $values['robots']);
    if ($template === null) {
        mk_send_plain((int) http_response_code() ?: 503, strtok($values['title'], '|'), $values['description']);
        return;
    }
    echo mk_fill($template, $values + [
        'lang' => 'id', 'locale' => 'id_ID', 'path' => '', 'og_type' => 'website', 'og_image' => '', 'data' => '', 'page_key' => '', 'collect_url' => '',
        'preview' => '', 'preview_bar' => '', 'product' => '', 'nav_button' => '', 'menu' => '', 'main' => $main,
    ]);
}

/** Without template: while Marketing is switched off, or when the build is incomplete. */
function mk_send_plain(int $status, string $title, string $text): void
{
    http_response_code($status);
    header('Cache-Control: no-store, max-age=0');
    header('X-Robots-Tag: noindex, nofollow');
    echo '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
        . '<title>' . mk_escape(trim($title)) . ' | Jenang Gemi</title></head><body><h1>' . mk_escape(trim($title)) . '</h1><p>' . mk_escape($text) . '</p><p><a href="/">Jenang Gemi</a></p></body></html>';
}

function mk_preview_bar(array $page): string
{
    return '<div class="mk-preview-bar" role="status"><strong>Pratinjau</strong><span>Halaman ini belum terbit. Jangan bagikan alamat ini.</span>'
        . '<span>Versi ' . (int) ($page['revision'] ?? 0) . '</span></div>';
}

// ---- Templates ----

function mk_template(string $name): ?string
{
    $html = @file_get_contents(__DIR__ . '/' . $name . '.html');
    if ($html === false || $html === '') {
        error_log('Marketing: the template ' . $name . '.html is missing. Was the website built?');
        return null;
    }
    // Notes in the template are for us. The build writes ../assets/, which is wrong under /p/<slug>/.
    return (string) preg_replace(['~\s*<!--.*?-->~s', '~((?:src|href)=")(?:\.\./)+(assets/)~'], ['', '$1/$2'], $html);
}

/** One pass, so text like {{title}} or Rp$1 inside a page stays what it is. */
function mk_fill(string $template, array $values): string
{
    return (string) preg_replace_callback('~\{\{([a-z_]+)\}\}~', static fn (array $match): string => (string) ($values[$match[1]] ?? ''), $template);
}

function mk_image($url): string
{
    return is_string($url) && preg_match('~^https?://~i', $url) === 1 && mk_is_media($url) ? $url : '';
}

function mk_date($milliseconds): string
{
    if (!is_numeric($milliseconds) || $milliseconds <= 0) return '';
    $months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    $day = (new DateTimeImmutable('@' . intdiv((int) $milliseconds, 1000)))->setTimezone(new DateTimeZone('Asia/Jakarta'));
    return $day->format('j') . ' ' . $months[(int) $day->format('n') - 1] . ' ' . $day->format('Y');
}

function mk_iso_date($milliseconds): string
{
    return is_numeric($milliseconds) && $milliseconds > 0 ? gmdate('Y-m-d\TH:i:s\Z', intdiv((int) $milliseconds, 1000)) : '';
}

function mk_article_data(array $page, string $path, string $title, string $description, string $image): string
{
    $publisher = ['@type' => 'Organization', 'name' => 'Jenang Gemi', 'url' => MK_ORIGIN . '/'];
    $author = trim((string) ($page['author'] ?? ''));
    $article = array_filter([
        '@type' => 'Article',
        'headline' => $page['title'],
        'description' => $description,
        'image' => $image !== '' ? [$image] : null,
        'datePublished' => mk_iso_date($page['published_at'] ?? null),
        'dateModified' => mk_iso_date($page['updated_at'] ?? null),
        'author' => $author !== '' ? ['@type' => 'Person', 'name' => $author] : $publisher,
        'publisher' => $publisher,
        'mainEntityOfPage' => MK_ORIGIN . $path,
        'inLanguage' => ($page['lang'] ?? '') === 'en' ? 'en' : 'id-ID',
    ]);
    $trail = ['@type' => 'BreadcrumbList', 'itemListElement' => [
        ['@type' => 'ListItem', 'position' => 1, 'name' => 'Beranda', 'item' => MK_ORIGIN . '/'],
        ['@type' => 'ListItem', 'position' => 2, 'name' => 'Artikel', 'item' => MK_ORIGIN . '/artikel/'],
        ['@type' => 'ListItem', 'position' => 3, 'name' => $page['title'], 'item' => MK_ORIGIN . $path],
    ]];
    $json = json_encode(['@context' => 'https://schema.org', '@graph' => [$trail, $article]], JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    return '<script type="application/ld+json">' . $json . '</script>';
}

// ---- Sitemap ----

function mk_send_sitemap(): void
{
    $urls = [];
    foreach (['landing', 'article'] as $kind) {
        $answer = mk_ask_list($kind);
        if ($answer['status'] !== 200) {
            // An empty list would tell search engines that all pages are gone.
            header('Retry-After: 300');
            mk_send_plain(503, 'Sedang tidak tersedia', 'Silakan coba lagi nanti.');
            return;
        }
        $items = array_filter(mk_list_items($answer, $kind), static fn (array $item): bool => ($item['index'] ?? false) === true);
        if ($kind === 'article' && $items !== []) $urls['/artikel/'] = max(array_map(static fn (array $item): int => (int) ($item['updated_at'] ?? 0), $items));
        foreach ($items as $item) $urls[mk_page_path($kind, $item['slug'])] = (int) ($item['updated_at'] ?? 0);
    }
    header('Content-Type: application/xml; charset=utf-8');
    header('Cache-Control: no-cache');
    echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
    foreach ($urls as $path => $updated) {
        $day = substr(mk_iso_date($updated), 0, 10);
        echo '  <url><loc>' . MK_ORIGIN . $path . '</loc>' . ($day !== '' ? '<lastmod>' . $day . '</lastmod>' : '') . "</url>\n";
    }
    echo "</urlset>\n";
}

// ---- Short links ----

function mk_send_link(string $code): void
{
    $code = strtolower($code);
    header('Cache-Control: no-store, max-age=0');
    header('X-Robots-Tag: noindex, nofollow');
    if (preg_match('~^[a-hjkmnp-z2-9]{6}$~D', $code) !== 1) {
        header('Location: /', true, 302);
        return;
    }
    $answer = mk_ask_link($code);
    header('X-Marketing-Feed: ' . $answer['from']);
    if ($answer['status'] !== 200) {
        // While Marketing is down, the code still travels along. The order then keeps its campaign link.
        header('Location: /' . ($answer['status'] === 0 ? '?mk=' . $code : ''), true, 302);
        return;
    }

    $link = $answer['body'];
    header('Location: ' . mk_with_code((string) mk_safe_target($link['url']), $code), true, 302);
    if (!in_array($link['kind'] ?? '', ['marketplace', 'whatsapp'], true) || !mk_is_visitor()) return;
    mk_let_go();
    mk_count_handoff($code, mk_referring_page());
}

/** A link to one of our two shops must carry its code, or the order cannot be matched with it. */
function mk_with_code(string $url, string $code): string
{
    $parts = parse_url($url);
    $host = preg_replace('~^www\.~', '', strtolower((string) ($parts['host'] ?? '')));
    if (!in_array($host, ['jenanggemi.com', 'zerofoods.id'], true)) return $url;
    parse_str((string) ($parts['query'] ?? ''), $query);
    if (($query['mk'] ?? '') !== '') return $url;
    [$address, $anchor] = array_pad(explode('#', $url, 2), 2, null);
    return $address . (str_contains($address, '?') ? '&' : '?') . 'mk=' . $code . ($anchor !== null ? '#' . $anchor : '');
}

/** Chat apps and search engines open a link to make a preview. That is nobody going to a shop. */
function mk_is_visitor(): bool
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') return false;
    if (stripos(($_SERVER['HTTP_SEC_PURPOSE'] ?? '') . ($_SERVER['HTTP_PURPOSE'] ?? ''), 'prefetch') !== false) return false;
    $agent = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
    return $agent !== '' && preg_match('~bot\b|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-external|^whatsapp/|telegrambot|preview|curl/|wget/|python~i', $agent) !== 1;
}

/** The landing page or article whose button was pressed, or ''. */
function mk_referring_page(): string
{
    $parts = parse_url((string) ($_SERVER['HTTP_REFERER'] ?? ''));
    $host = strtolower((string) ($parts['host'] ?? '')) . (isset($parts['port']) ? ':' . $parts['port'] : '');
    if ($host === '' || $host !== strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''))) return '';
    if (preg_match('~^/(p|artikel)/([^/]+)/?$~D', (string) ($parts['path'] ?? ''), $match) !== 1 || !mk_is_slug($match[2])) return '';
    return ($match[1] === 'p' ? 'landing/' : 'article/') . $match[2];
}

/** Sends the answer to the visitor now, so counting never makes anybody wait. */
function mk_let_go(): void
{
    ignore_user_abort(true);
    if (function_exists('litespeed_finish_request')) litespeed_finish_request();
    elseif (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    else {
        header('Content-Length: 0');
        header('Connection: close');
        while (ob_get_level() > 0) ob_end_flush();
        flush();
    }
}
