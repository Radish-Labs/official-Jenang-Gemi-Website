// Real visits in Chromium: from a campaign link to the order. Needs Playwright and is skipped without it.
// Nothing leaves this computer: every address outside is answered here or refused.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { startFakeMarketing } from './fake-marketing.mjs';
import { PHONE, buildSite, startPhp, until, writeSetting } from './site.mjs';

let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch (_) {}

const PRICES = { 15: 121000, 30: 195000, 60: 379000 };
const catalog = [
  ...[['original', 'Original'], ['gula-aren', 'Gula Aren'], ['vanilla', 'Vanilla'], ['klepon', 'Klepon']].map((option) => ['bubur', 'Jenang Gemi Bubur', ...option]),
  ['jamu', 'Jenang Gemi Jamu', 'gula-aren', 'Gula Aren']
].flatMap(([slug, name, optionId, option]) => Object.entries(PRICES).map(([size, price]) => {
  const soldOut = option === 'Klepon' && size === '60';
  return {
    item_key: `${slug}:${optionId}:${size}-sachet`, product_slug: slug, product_name: name, option_id: optionId, option_name: option, size_id: `${size}-sachet`, size_label: `${size} Sachet`,
    sku: `99${size}`, sku_linked: true, stock: soldOut ? 0 : 9, is_active: 1, price: price + 20000, site_price: price, sale_price: price, available: !soldOut
  };
}));

describe('in the browser', { skip: chromium ? false : 'Playwright is not installed' }, () => {
  let site;
  let fake;
  let php;
  let browser;

  before(async () => {
    // Names outside this computer do not even resolve.
    const launch = chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
    [site, fake, browser] = await Promise.all([buildSite(), startFakeMarketing(), launch]);
    await writeSetting(site, `<?php return ['MARKETING_URL' => '${fake.url}'];`);
    php = await startPhp(site);
    // An affiliate page, made the way the dashboard makes it.
    const base = await readFile(join(site.web, 'bubur-facebook.html'), 'utf8');
    const line = '<div class="landing-shell" data-landing-page data-source="facebook" data-analytics-endpoint="/analytics.php">';
    await writeFile(join(site.web, 'bubur-facebook-aff-abc123.html'), base.replace(line, `${line.slice(0, -1)} data-traffic-kind="affiliate" data-affiliate-code="ABC123" data-affiliate-name="Siti">`));
  });
  after(async () => {
    await browser?.close();
    await php?.stop();
    await fake?.close();
    await site?.remove();
  });
  beforeEach(() => fake.restore());

  const newVisitor = async ({ blocker = false } = {}) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: PHONE });
    const seen = { orders: [], analytics: [], chats: [], others: [], errors: [] };
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === php.url) {
        if (url.pathname === '/analytics.php') {
          if (blocker) return route.abort('blockedbyclient');
          seen.analytics.push(request.postDataJSON());
        }
        return route.continue();
      }
      if (url.origin === fake.url) return route.continue();
      if (url.hostname === 'admin.jenanggemi.com' && request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (url.pathname === '/api/jenang-gemi-store/') return route.fulfill({ headers: cors, json: { data: catalog } });
      if (url.pathname === '/api/jenang-gemi-website-orders/') {
        seen.orders.push(request.postDataJSON());
        return route.fulfill({ status: 201, headers: cors, json: { ok: true, order: { order_id: 'JGWEB-20261228-000001' } } });
      }
      if (url.hostname === 'api.whatsapp.com') { seen.chats.push(url.searchParams.get('text')); return route.fulfill({ contentType: 'text/html', body: 'WhatsApp' }); }
      if (!['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) seen.others.push(url.href);
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => seen.errors.push(error.message));
    return { context, page, seen, open: (path) => page.goto(php.url + path, { waitUntil: 'load' }) };
  };

  const fillAddress = async (page) => {
    // The form moves the cursor to the name a moment after it opens. Nobody types faster than that, except a test.
    await page.waitForFunction(() => document.activeElement?.id === 'checkout-full-name-input');
    const fields = page.locator('#checkout-address-modal input, #checkout-address-modal textarea');
    await fields.nth(0).fill('Pelanggan Uji');
    await fields.nth(1).fill('Jl. Contoh No. 1, RT 01/RW 02, Mlati, Sleman 55284');
    await page.locator('#checkout-address-modal button[type=submit], #checkout-address-modal .btn-primary').first().click();
  };
  const names = () => fake.events.map((event) => event.event);
  // These arrive a moment after the chat opens, in no fixed order.
  const checkoutClick = (seen) => until(() => seen.analytics.find((event) => event.event_type === 'checkout_click'));
  const checkoutCount = () => until(() => names().includes('checkout'));

  test('from a campaign link to an order on a landing page', async () => {
    const { context, page, seen, open } = await newVisitor();
    await open('/p/sarapan-hangat/?mk=k7m2qd&utm_source=instagram&utm_campaign=lebaran');
    const bubur = page.locator('[data-mk-product="bubur"]');
    const jamu = page.locator('[data-mk-product="jamu"]');
    await page.waitForFunction(() => document.querySelector('[data-mk-product="bubur"] [data-mk-price]').textContent.includes('121.000'));

    await bubur.locator('[data-mk-flavor="Klepon"]').click();
    assert.equal(await bubur.locator('[data-mk-pack="60 Sachet"]').isDisabled(), true, 'sold out');
    await jamu.locator('[data-mk-pack="30 Sachet"]').click();
    assert.match(await jamu.locator('[data-mk-price]').textContent(), /195\.000/);
    await jamu.locator('[data-mk-order]').click();
    await fillAddress(page);
    await until(() => seen.chats.length > 0);

    const [order] = seen.orders;
    assert.deepEqual(order.items, [{ item_key: 'jamu:gula-aren:30-sachet', sku: '9930', quantity: 1 }]);
    assert.equal(order.attribution.link, 'k7m2qd');
    assert.equal(order.attribution.campaign, 'lebaran');
    assert.equal(order.attribution.landing, '/p/sarapan-hangat/');
    assert.equal(order.attribution.first_link, 'k7m2qd');
    assert.match(seen.chats[0], /^Halo Admin Jenang Gemi, saya ingin order Jenang Gemi Jamu\.\n/);
    assert.match(seen.chats[0], /Website order ID: JGWEB-20261228-000001\n/);
    assert.match(seen.chats[0], /Rasa yang dipilih: Gula Aren\nPaket yang dipilih: 30 Sachet\nHarga: Rp ?195\.000\n/);
    const click = await checkoutClick(seen);
    assert.deepEqual([click.source, click.traffic_kind, click.product_code, click.page_path], ['instagram', 'landing', 'JGJ', '/p/sarapan-hangat/']);

    await checkoutCount();
    assert.deepEqual(names(), ['visit', 'product', 'cart', 'checkout']);
    assert.ok(fake.events.every((event) => event.page === 'landing/sarapan-hangat' && event.link === 'k7m2qd'));
    assert.doesNotMatch(JSON.stringify(fake.calls), /Pelanggan|Contoh No|Sleman 55284/, 'Marketing never sees who ordered');
    assert.deepEqual([seen.errors, seen.others.filter((url) => !url.includes('youtube'))], [[], []]);
    await context.close();
  });

  test('the buttons of a page jump to the right product, or are counted when they lead away', async () => {
    const { context, page, seen, open } = await newVisitor();
    await open('/p/sachet-praktis/');
    assert.equal(await page.locator('.mk-products-head').count(), 1, 'our own heading when the page has none');
    await open('/p/sarapan-hangat/');
    assert.equal(await page.locator('.mk-products-head').count(), 0, 'never two headings');
    await page.getByRole('link', { name: 'Coba Jenang Gemi Jamu' }).click();
    await page.waitForFunction(() => {
      const box = document.querySelector('[data-mk-product="jamu"]').getBoundingClientRect();
      return box.top >= 0 && box.top < innerHeight / 2;
    });
    fake.events.length = 0;
    await page.getByRole('link', { name: 'Beli di Tokopedia' }).click();
    await until(() => names().includes('handoff'));
    assert.deepEqual(fake.events.map(({ mark, ...event }) => event), [{ event: 'handoff', link: '', page: 'landing/sarapan-hangat', brand: 'jenang-gemi' }]);
    assert.ok(seen.others.includes('https://www.tokopedia.com/jenanggemi'));
    await context.close();
  });

  test('a buy button leads to its own product, also when that product stands in no place of the page', async () => {
    const html = '<section class="mk-hero"><div><h1>Halo</h1><p><a class="mk-button" data-mk-buy="jamu" href="#produk">Beli Jamu</a></p></div></section><div class="mk-products" data-mk-products="bubur"></div>';
    const { pages } = fake.world;
    pages.push({ ...pages[0], slug: 'tombol-jamu', html }, { ...pages.find((entry) => entry.kind === 'article'), slug: 'tombol-jamu', html });
    for (const path of ['/p/tombol-jamu/', '/artikel/tombol-jamu/']) {
      const { context, page, open } = await newVisitor();
      await open(path);
      await page.getByRole('link', { name: 'Beli Jamu' }).click();
      assert.equal(await page.evaluate(() => document.activeElement.closest('[data-mk-product]')?.dataset.mkProduct), 'jamu', path);
      await page.waitForFunction(() => {
        const box = document.querySelector('[data-mk-product="jamu"]').getBoundingClientRect();
        return box.top >= 0 && box.top < innerHeight / 2;
      });
      await context.close();
    }
  });

  test('an order on a product page still belongs to the landing page before it', async () => {
    const { context, page, seen, open } = await newVisitor();
    await open('/p/sarapan-hangat/');
    await open('/bubur.html');
    await page.waitForLoadState('networkidle');
    await page.locator('.p-add-v9').first().click();
    await page.locator('.checkout-v9').first().click();
    await fillAddress(page);
    await until(() => seen.chats.length > 0);
    await checkoutCount();
    assert.deepEqual([...new Set(names())].sort(), ['cart', 'checkout', 'product', 'visit']);
    assert.deepEqual([...new Set(fake.events.map((event) => event.page))], ['landing/sarapan-hangat']);
    await context.close();
  });

  test('reloading the tab of an older campaign link is no new click on it', async () => {
    const { context, page, open } = await newVisitor();
    await open('/?mk=k7m2qd');
    const other = await context.newPage();
    await other.goto(`${php.url}/p/sarapan-hangat/?mk=w4wapp`);
    const lastLink = () => page.evaluate(() => JSON.parse(localStorage.getItem('mk_attribution_v1')).last.link);
    await page.reload();
    assert.equal(await lastLink(), 'w4wapp');
    await open('/bubur.html');
    await page.goBack();
    assert.equal(await lastLink(), 'w4wapp');
    await open('/?mk=k7m2qd');
    assert.equal(await lastLink(), 'k7m2qd');
    await context.close();
  });

  test('an ad blocker does not take the campaign away from an advertisement with only utm fields', async () => {
    const { context, page, seen, open } = await newVisitor({ blocker: true });
    await open('/bubur.html?utm_source=facebook&utm_campaign=iklan-lama');
    await page.waitForLoadState('networkidle');
    await page.locator('.p-add-v9').first().click();
    await page.locator('.checkout-v9').first().click();
    await fillAddress(page);
    await until(() => seen.chats.length > 0);
    assert.equal(seen.orders[0].attribution?.campaign, 'iklan-lama');
    await context.close();
  });

  test('the picture at the top of a page never touches the buttons above it', async () => {
    const { context, page, open } = await newVisitor();
    for (const width of [390, 768, 820, 980]) {
      await page.setViewportSize({ width, height: 1180 });
      await open('/p/sarapan-hangat/');
      const space = await page.evaluate(() => document.querySelector('.mk-hero img').getBoundingClientRect().top - document.querySelector('.mk-hero .mk-button:last-child').getBoundingClientRect().bottom);
      assert.ok(space >= 27, `${space} px on a screen of ${width} px`);
    }
    await context.close();
  });

  test('from an article to the cart and the order', async () => {
    const { context, page, seen, open } = await newVisitor();
    await open('/artikel/cara-membuat-bubur-lembut/?mk=w4wapp');
    await page.waitForFunction(() => document.querySelector('[data-mk-price]').textContent.includes('121.000'));
    await page.locator('[data-mk-flavor="Vanilla"]').click();
    await page.locator('[data-mk-order]').click();
    assert.equal(await page.locator('.count-v9').first().textContent(), '1');
    await page.locator('.checkout-v9').first().click();
    await fillAddress(page);
    await until(() => seen.chats.length > 0);
    assert.deepEqual(seen.orders[0].items, [{ item_key: 'bubur:vanilla:15-sachet', sku: '9915', quantity: 1 }]);
    assert.equal(seen.orders[0].attribution.link, 'w4wapp');
    await checkoutCount();
    assert.deepEqual(names(), ['visit', 'product', 'cart', 'checkout']);
    assert.deepEqual(seen.errors, []);
    await context.close();
  });

  test('an affiliate keeps the order that a campaign link also brought', async () => {
    const { context, page, seen, open } = await newVisitor();
    await open('/bubur-facebook-aff-abc123.html');
    await open('/?mk=k7m2qd');
    await open('/bubur-facebook-aff-abc123.html');
    await page.waitForLoadState('networkidle');
    await page.locator('[data-checkout-button]').first().click();
    await fillAddress(page);
    await until(() => seen.chats.length > 0);
    assert.match(seen.chats[0], /Kode affiliate: ABC123 \(Siti\)/);
    assert.equal(seen.orders[0].attribution.link, 'k7m2qd');
    const click = await checkoutClick(seen);
    assert.deepEqual([click.source, click.traffic_kind, click.affiliate_code], ['facebook', 'affiliate', 'ABC123']);
    assert.ok(await checkoutCount());
    await context.close();
  });

  test('a preview counts nothing and orders nothing', async () => {
    const { context, page, seen, open } = await newVisitor();
    await open('/p/preview/?token=pratinjau-token-1234');
    await page.locator('[data-mk-order]').click();
    assert.match(await page.locator('[data-mk-status]').textContent(), /Ini pratinjau/);
    await page.waitForTimeout(300);
    assert.deepEqual([seen.analytics, seen.orders, fake.events], [[], [], []]);
    await context.close();
  });

  test('while Marketing is switched off or down, the shop works as always', async () => {
    const { context, page, seen, open } = await newVisitor();
    await writeSetting(site, "<?php return ['MARKETING_URL' => ''];");
    try {
      await open('/bubur.html');
      await page.waitForLoadState('networkidle');
      await page.locator('.p-add-v9').first().click();
      await page.locator('.checkout-v9').first().click();
      await fillAddress(page);
      await until(() => seen.chats.length > 0);
      assert.equal(seen.orders.length, 1);
      assert.equal('attribution' in seen.orders[0], false);
      await page.waitForTimeout(300);
      assert.deepEqual([fake.calls, seen.others, seen.errors], [[], [], []]);
    } finally {
      await writeSetting(site, `<?php return ['MARKETING_URL' => '${fake.url}'];`);
    }
    fake.mode = 'error';
    await open('/bubur.html');
    await page.waitForLoadState('networkidle');
    await page.locator('.p-add-v9').first().click();
    await page.locator('.checkout-v9').first().click();
    await fillAddress(page);
    await until(() => seen.chats.length > 1);
    assert.equal(seen.orders.length, 2);
    assert.deepEqual(seen.errors, []);
    await context.close();
  });
});
