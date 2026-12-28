# Marketing on jenanggemi.com

Zero Foods Indonesia Marketing is a separate program with its own address. With it, this website gets these addresses:

| Address | What it is |
| --- | --- |
| `/p/<name>/` | Landing page |
| `/artikel/` and `/artikel/<name>/` | List of articles, one article |
| `/p/preview/?token=…` | A draft for the reviewer. It is marked as a preview, never kept, never counted, and nobody can order there |
| `/go/<code>` | Short link to a marketplace, to WhatsApp or to a page |
| `/sitemap-pages.xml` | The pages and articles that search engines may show |
| `/mk/site.json` | Tells the browser whether Marketing is on, and where to count |

The website also remembers which campaign link brought a visitor, sends that along with the order, and counts visits, carts and orders for Marketing.

People write and approve the pages in Marketing. PHP on this website fetches them and shows them in our own look, with our own products, prices and order flow.

## The one setting

`MARKETING_URL` is the address of Marketing, exactly as people open it. Marketing puts the same address into its pictures, and this website shows no pictures from anywhere else.

Put it into a file called `marketing-config.php`, in the folder that contains the web root. Example: when the website is in `/home/u123/domains/jenanggemi.com/public_html`, the file is `/home/u123/domains/jenanggemi.com/marketing-config.php`.

```php
<?php
return [
    'MARKETING_URL' => 'https://marketing.example.id',
];
```

The file is not in Git, and a deployment does not touch it. An environment variable `MARKETING_URL` works too. The file wins when both exist.

Optional: `MARKETING_CACHE_DIR`, a folder for the copies (see below). Never use a folder inside the web root.

## Switching it on

1. Deploy this version without the setting. Nothing changes for visitors. Check the shop: open a product, put it into the cart, start an order.
   Then open **Affiliate Profiles** in the admin dashboard once. That writes the pages of the affiliates again. They still name the script files of the version before, so without this their buttons do nothing. This is needed after every deployment, with or without Marketing.
2. Make sure that Marketing is running and has at least one published page for Jenang Gemi.
3. Create `marketing-config.php`. It counts at once, without a deployment.
4. Check:
   - `/artikel/` opens. Its answer has the header `X-Marketing-Feed: fresh` or `copy`.
   - A published landing page opens, and its button leads to the right product.
   - `/go/<code>` of a real link leads to the right place.
   - `/sitemap-pages.xml` lists the pages.
   - Open the home page with the developer tools. `analytics.php` answers with the header `X-Marketing-Collect`.

`X-Marketing-Feed` says where an answer came from: `fresh` from Marketing, `copy` from the last minute, `old` a copy because Marketing does not answer, `none` nothing at all.

Problems are in the PHP error log. The lines start with `Marketing:`.

## Switching it off

Set `'MARKETING_URL' => ''` in `marketing-config.php`. All pages and links above answer 404 at once, and the website sends nothing to Marketing anymore. Only pages that are still open in somebody's browser keep counting until they are closed.

To remove the code as well, revert the commits on `main` and deploy. There is no database change. The setting and the copies can stay.

## Without the setting

- All addresses in the table answer 404, except `/mk/site.json`, which answers `{"ok":false}`. The website sends no new request, with one exception: after an advertisement with `utm_campaign`, the browser asks this website for that small file.
- `robots.txt` already names `/sitemap-pages.xml`. Search engines get a 404 there until the setting exists.
- Orders look exactly as before. Somebody who comes through an advertisement with `utm_campaign` gets two notes in their own browser (`mk_attribution_v1`, and `mk_visit_v1` until the tab is closed). Nobody reads them until Marketing is on.

## When Marketing is down

The website waits 3 seconds at most. When there is no answer at all, it does not ask again for 30 seconds, so the next visitors do not wait. For 5 minutes after that, somebody who can see a copy waits for one second at most.

| | Asked again after | Last good copy stays for |
| --- | --- | --- |
| Pages, articles, lists | 60 seconds | 7 days |
| Short links | 5 minutes | 30 days |

- A page that somebody takes offline in Marketing answers 410 here, after 60 seconds at most. Its copy is dropped.
- Only a clear answer from Marketing replaces a copy. An error page, a timeout or a broken answer does not.
- A page without a copy answers 503. Search engines then come back later instead of forgetting it.
- A short link without a copy leads to the home page. The code goes along, so the order still knows its link.

The copies are in `.marketing-cache`, next to `marketing-config.php`. The folder can be deleted at any time.

## Which link gets the order

The last campaign link that somebody clicked in the 30 days before the order. The first one is sent too. Coming back directly, through a search or through a link without campaign fields changes nothing.

A campaign link has `mk=<code>` or `utm_campaign=…`. Reloading a page or going back to it is no second click. The order request carries the link in the field `attribution`, never in a header. Executive stores it beside the order.

Affiliate pages work as before. Their code goes into the WhatsApp text and the analytics. A campaign link and an affiliate code do not replace each other.

## What is counted

`visit`, `product`, `cart`, `checkout` and `handoff` (going on to a marketplace or to WhatsApp). Each one has the link code, the page and a random mark that belongs to one browser tab.

A visit belongs to the page where it starts. Everything after it belongs to the landing page or article that was opened last in the same tab, also when the customer orders on `/bubur.html`. A browser that refuses storage is not counted.

No name, address, phone number or device number is stored or sent. A utm field that looks like an email address or a phone number is dropped. Like every server, Marketing sees the network address of the browser that calls it.

`checkout` is only counted when Executive returned an order number. Paid orders come from Executive, not from here.

## Look

`marketing.css` gives every `mk-*` block its look. Marketing's editor has a copy of these rules for its preview. **Whoever changes `marketing.css` must tell the people who look after Marketing.**

A buy button leads to the order form of its own product. When that product stands in no place of the page, its form is added at the end.

The sentence “Jenang Gemi bukan obat dan kami tidak mengklaim dapat menyembuhkan penyakit apa pun.” is at the bottom of every page and article. Authors cannot remove it.

`public/marketing/clean.php` lets only the agreed tags, attributes and addresses through. A new kind of block needs a change there.

## Files

| File | Job |
| --- | --- |
| `marketing-attribution.js` | Campaign link, counts |
| `marketing-products.js`, `marketing-article.js` | Product cards on pages and articles |
| `marketing.css`, `marketing/*.html` | Look and frame. The build turns them into `dist/marketing/` |
| `public/marketing.php` | Entrance for all addresses. `public/.htaccess` leads there |
| `public/marketing/settings.php` | The setting |
| `public/marketing/feed.php` | Calls to Marketing, copies |
| `public/marketing/clean.php` | Safety check of the HTML |
| `public/marketing/pages.php` | Pages, list, preview, sitemap, short links |

Import `marketing-attribution.js` without `?v=`. Two addresses would load it twice.

## Limits

- Ad blockers can stop `analytics.php`. Visits on the older pages are then not counted. The campaign still goes along with the order.
- Clicks on `/go/` are not counted while Marketing is down. The link itself still works.
- “Artikel” is in the menu of the articles only. The older pages do not link there yet, because the link would lead to a 404 until the setting exists. Add it to their menus when Marketing is on.
- A staging copy can have its own `marketing-config.php`. Marketing ignores its counts unless `SITE_JENANG_GEMI` over there is the address of the copy.

## To confirm on the hosting account before the first deployment

This could not be checked without access:

1. The rules in `public/.htaccess` were only tested with a stand-in, not on LiteSpeed. After the first deployment, `/artikel/` must show our own short 404 text “Halaman tidak ditemukan”.
2. PHP may read and write in the folder that contains the web root. If not, use the environment variable and `MARKETING_CACHE_DIR`.
3. PHP has the extensions cURL and DOM, and may call other servers over https.
4. How a deployment happens: which branch, which folder, and whether a push goes online at once.

## Tests

```
npm install
npm test
```

The tests build the website into a temporary folder and start a small stand-in for Marketing (`tests/fake-marketing.mjs`). They need PHP 8.1 or newer. They never call a real server. The tests in the browser are skipped when Playwright is not installed.

To look at the pages by hand, run `node tests/look.mjs`. It prints the addresses.

Do not start PHP in `dist` for this. That folder also holds the settings of the live website, so your visits would end up in the live analytics.
