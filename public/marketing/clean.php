<?php
declare(strict_types=1);

// The text of a page comes from Marketing and is shown next to the shop's order form. So only the plain
// building blocks of a page get through here: no scripts, no forms, no styles, no foreign frames.

const MK_TAGS = [
    'a', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'col', 'colgroup', 'dd', 'del', 'details', 'div', 'dl', 'dt',
    'em', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'iframe', 'img', 'ins', 'li', 'mark',
    'ol', 'p', 'picture', 'q', 's', 'section', 'small', 'source', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot',
    'th', 'thead', 'time', 'tr', 'u', 'ul', 'video',
];
const MK_VOID_TAGS = ['br', 'col', 'hr', 'img', 'source'];
// Dropped with everything in them. Other unknown tags only lose the tag and keep their text.
const MK_DROPPED_TAGS = ['script', 'style', 'template', 'noscript', 'object', 'embed', 'applet', 'svg', 'math', 'form', 'select', 'textarea', 'title', 'head', 'frameset', 'audio', 'canvas'];
const MK_ATTRIBUTES = [
    'class', 'id', 'lang', 'title', 'role', 'alt', 'width', 'height', 'loading', 'decoding', 'sizes', 'datetime', 'cite', 'open', 'start', 'reversed', 'value',
    'colspan', 'rowspan', 'scope', 'span', 'controls', 'preload', 'playsinline', 'muted', 'loop', 'type', 'media', 'allowfullscreen',
];
const MK_FRAMES = ['www.youtube-nocookie.com', 'www.youtube.com'];

/** The cleaned HTML, or null when it cannot be read. For articles the page title is the only h1. */
function mk_clean_html(string $html, bool $keepH1 = true): ?string
{
    if (!class_exists('DOMDocument')) {
        error_log('Marketing: PHP has no DOM extension.');
        return null;
    }
    $document = new DOMDocument();
    $before = libxml_use_internal_errors(true);
    $read = $document->loadHTML(
        '<!DOCTYPE html><html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>' . $html . '</body></html>',
        LIBXML_NONET | LIBXML_COMPACT
    );
    libxml_clear_errors();
    libxml_use_internal_errors($before);
    $body = $read ? $document->getElementsByTagName('body')->item(0) : null;
    if ($body === null) return null;

    $clean = '';
    foreach ($body->childNodes as $node) $clean .= mk_clean_node($node, $keepH1, 0);
    return trim($clean);
}

function mk_clean_node(DOMNode $node, bool $keepH1, int $depth): string
{
    if ($node instanceof DOMText) return htmlspecialchars($node->data, ENT_NOQUOTES | ENT_SUBSTITUTE, 'UTF-8');
    if (!$node instanceof DOMElement || $depth > 40) return '';

    $tag = strtolower($node->tagName);
    if (in_array($tag, MK_DROPPED_TAGS, true)) return '';

    $inside = '';
    foreach ($node->childNodes as $child) $inside .= mk_clean_node($child, $keepH1, $depth + 1);
    if (!in_array($tag, MK_TAGS, true)) return $inside;
    if ($tag === 'h1' && !$keepH1) $tag = 'h2';

    $attributes = mk_clean_attributes($node, $tag);
    if ($tag === 'iframe') {
        // Without an address that is allowed, the frame would be an empty box.
        return isset($attributes['src']) ? '<iframe' . mk_write_attributes($attributes) . '></iframe>' : '';
    }
    if ($tag === 'img' && !isset($attributes['src'])) return '';
    if (in_array($tag, MK_VOID_TAGS, true)) return '<' . $tag . mk_write_attributes($attributes) . '>';
    return '<' . $tag . mk_write_attributes($attributes) . '>' . $inside . '</' . $tag . '>';
}

function mk_clean_attributes(DOMElement $node, string $tag): array
{
    $clean = [];
    $noFollow = false;
    foreach ($node->attributes as $attribute) {
        $name = strtolower($attribute->nodeName);
        $value = trim((string) $attribute->nodeValue);
        if ($name === 'href' && $tag === 'a') {
            if (mk_is_link($value)) $clean['href'] = $value;
        } elseif ($name === 'src' && $tag === 'iframe') {
            if (mk_is_frame($value)) $clean['src'] = $value;
        } elseif (($name === 'src' && in_array($tag, ['img', 'video', 'source'], true)) || ($name === 'poster' && $tag === 'video')) {
            if (mk_is_media($value)) $clean[$name] = $value;
        } elseif ($name === 'srcset' && in_array($tag, ['img', 'source'], true)) {
            $all = array_map('trim', explode(',', $value));
            if (array_filter($all, static fn (string $one): bool => !mk_is_media((string) strtok($one, ' '))) === []) $clean['srcset'] = $value;
        } elseif ($name === 'target' && $tag === 'a') {
            if ($value === '_blank') $clean['target'] = '_blank';
        } elseif ($name === 'rel' && $tag === 'a') {
            $noFollow = preg_match('~\bnofollow\b~i', $value) === 1;
        } elseif (in_array($name, MK_ATTRIBUTES, true) || preg_match('~^(?:data-mk|aria)-[a-z\-]+$~D', $name) === 1) {
            $clean[$name] = $value;
        }
    }
    if ($tag === 'a' && isset($clean['href']) && preg_match('~^https://~i', $clean['href']) === 1) {
        $clean['rel'] = $noFollow ? 'noopener nofollow' : 'noopener';
    }
    if ($tag === 'iframe') {
        $clean += ['loading' => 'lazy', 'title' => 'Video'];
        $clean['allow'] = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
        $clean['referrerpolicy'] = 'strict-origin-when-cross-origin';
    }
    return $clean;
}

function mk_write_attributes(array $attributes): string
{
    $html = '';
    foreach ($attributes as $name => $value) {
        $html .= ' ' . $name . '="' . htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '"';
    }
    return $html;
}

/** https, a place on this website or this page, mail or telephone. Never //host, never javascript. */
function mk_is_link(string $url): bool
{
    if (preg_match('~[\x00-\x20\x7f\\\\]~', $url) === 1) return false;
    return preg_match('~^(?:https://[^/]|/(?!/)|#|mailto:|tel:)~i', $url) === 1;
}

function mk_is_media(string $url): bool
{
    if (preg_match('~[\x00-\x20\x7f\\\\]~', $url) === 1) return false;
    if (preg_match('~^(?:https://[^/]|/(?!/))~i', $url) === 1) return true;
    // Pictures of a Marketing that runs on the same computer, for tests.
    return str_starts_with(mk_feed_base(), 'http://') && str_starts_with($url, mk_feed_base() . '/');
}

function mk_is_frame(string $url): bool
{
    $parts = parse_url($url);
    return is_array($parts)
        && ($parts['scheme'] ?? '') === 'https'
        && in_array(strtolower((string) ($parts['host'] ?? '')), MK_FRAMES, true)
        && preg_match('~^/embed/[\w-]{5,40}$~D', (string) ($parts['path'] ?? '')) === 1;
}
