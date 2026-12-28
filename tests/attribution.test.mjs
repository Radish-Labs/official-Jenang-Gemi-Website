// The rules for campaign links, the order body and the anonymous counts. Runs the real files with a small stand-in for the browser.
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ROOT } from './site.mjs';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 1, 5, 0);
const COLLECT = 'https://marketing.example.id/api/site/jenang-gemi/collect';
const ITEM = { item_key: 'bubur:original:15-sachet', sku: '990000000000', sku_linked: true, stock: 5, is_active: 1, product_slug: 'bubur', product_name: 'Jenang Gemi Bubur', option_id: 'original', option_name: 'Original', size_id: '15-sachet', size_label: '15 Sachet', price: 120000, site_price: 120000, sale_price: 120000, available: true };

let folder;
let pages = 0;
let now = START;
const realNow = Date.now;

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'jenang-gemi-attribution-'));
  await writeFile(join(folder, 'package.json'), '{"type":"module"}');
  Date.now = () => now;
});
after(async () => {
  Date.now = realNow;
  await rm(folder, { recursive: true, force: true });
});

const makeStore = (broken = false) => {
  const data = new Map();
  const refuse = () => { throw new Error('SecurityError'); };
  return { data, getItem: broken ? refuse : (key) => data.get(key) ?? null, setItem: broken ? refuse : (key, value) => { data.set(key, String(value)); } };
};

const newVisitor = ({ broken = false } = {}) => ({ local: makeStore(broken), session: makeStore(broken), orders: [], beacons: [], asked: 0 });

/** Opens one page like a browser does: a fresh copy of the scripts, but the same storage. */
const openPage = async (visitor, address, { referrer = '', collect = '', page = '', preview = '', newTab = false, orderFails = false, how = 'navigate', siteAnswer = null } = {}) => {
  if (newTab) visitor.session = makeStore();
  const url = new URL(address, 'https://jenanggemi.com');
  const performance = { getEntriesByType: (type) => (type === 'navigation' ? [{ type: how }] : []) };
  globalThis.window = { location: url, localStorage: visitor.local, sessionStorage: visitor.session, crypto: globalThis.crypto, performance };
  globalThis.document = { referrer, body: { dataset: { marketingCollect: collect, marketingPage: page, marketingPreview: preview } } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { sendBeacon: (to, body) => visitor.beacons.push({ to, ...JSON.parse(body) }) > 0 } });
  globalThis.fetch = async (to, options) => {
    if (to === '/mk/site.json') {
      visitor.asked += 1;
      if (!siteAnswer) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(siteAnswer));
    }
    visitor.orders.push({ to, headers: options.headers, body: JSON.parse(options.body) });
    return new Response(JSON.stringify(orderFails ? { error: 'closed' } : { ok: true, order: { order_id: 'JGWEB-20261201-000001' } }), { status: orderFails ? 503 : 201 });
  };
  pages += 1;
  const place = join(folder, String(pages));
  await mkdir(place);
  for (const file of ['marketing-attribution.js', 'website-commerce.js']) await copyFile(join(ROOT, file), join(place, file));
  const attribution = await import(pathToFileURL(join(place, 'marketing-attribution.js')).href);
  const commerce = await import(pathToFileURL(join(place, 'website-commerce.js')).href);
  attribution.captureAttribution();
  attribution.startMarketingVisit();
  return {
    ...attribution,
    order: () => commerce.createJenangGemiWebsiteOrder({
      catalog: [ITEM],
      items: [{ name: 'Jenang Gemi Bubur', flavor: 'Original', qtyLabel: '15 Sachet', quantity: 2 }],
      customer: { fullName: 'Pelanggan Uji', address: 'Jl. Contoh No. 1, Sleman' },
      idempotencyKey: 'jg-test'
    }).then(() => visitor.orders.at(-1).body)
  };
};

const eventsOf = (visitor) => visitor.beacons.flatMap((beacon) => beacon.events);

const ORDER_AS_BEFORE = {
  platform: 'jenang_gemi_website',
  idempotency_key: 'jg-test',
  customer: { name: 'Pelanggan Uji', address: 'Jl. Contoh No. 1, Sleman' },
  items: [{ item_key: ITEM.item_key, sku: ITEM.sku, quantity: 2 }]
};

test('without a campaign link the order is the same as before', async () => {
  now = START;
  const visitor = newVisitor();
  const page = await openPage(visitor, '/bubur.html?utm_source=facebook', { referrer: 'https://www.google.com/' });
  assert.equal(visitor.local.data.size, 0, 'nothing is stored');
  assert.deepEqual(await page.order(), ORDER_AS_BEFORE);
  assert.deepEqual(Object.keys(visitor.orders[0].headers).sort(), ['Accept', 'Content-Type', 'X-Idempotency-Key'].sort(), 'no new header');
});

test('a campaign link is kept and goes along with the order', async () => {
  now = START;
  const visitor = newVisitor();
  const page = await openPage(visitor, '/p/sarapan-hangat/?mk=K7M2QD&utm_source=instagram&utm_medium=social&utm_campaign=lebaran-2027&utm_content=reel-3&utm_term=bubur&fbclid=abc', { referrer: 'https://l.instagram.com/?u=x' });
  const touch = {
    link: 'k7m2qd', campaign: 'lebaran-2027', source: 'instagram', medium: 'social', content: 'reel-3', term: 'bubur',
    landing: '/p/sarapan-hangat/', referrer: 'l.instagram.com', at: START
  };
  assert.deepEqual(JSON.parse(visitor.local.data.get('mk_attribution_v1')), { last: touch, first: touch });
  assert.deepEqual((await page.order()).attribution, { ...touch, first_link: 'k7m2qd', first_at: START });
});

test('an advertisement with only utm fields changes no order before Marketing is switched on', async () => {
  now = START;
  const visitor = newVisitor();
  const page = await openPage(visitor, '/bubur.html?utm_source=facebook&utm_medium=paid&utm_campaign=iklan-lama');
  assert.deepEqual(await page.order(), ORDER_AS_BEFORE);
  page.readMarketingCollector(new Response('{}'));
  assert.deepEqual(await page.order(), ORDER_AS_BEFORE, 'analytics.php answers without the address while it is off');
  page.readMarketingCollector(new Response('{}', { headers: { 'X-Marketing-Collect': COLLECT } }));
  const { attribution, ...rest } = await page.order();
  assert.deepEqual(rest, ORDER_AS_BEFORE);
  assert.equal(attribution.campaign, 'iklan-lama');
  assert.equal(attribution.link, '');
});

test('an advertisement with only utm fields keeps its order when analytics.php is blocked', async () => {
  now = START;
  const answerOf = async (address, options) => {
    const visitor = newVisitor();
    const page = await openPage(visitor, address, options);
    // The answer comes long before anybody has filled in a name and an address.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const { attribution } = await page.order();
    return { asked: visitor.asked, campaign: attribution?.campaign, events: eventsOf(visitor).map((event) => event.event) };
  };
  const advertisement = '/bubur.html?utm_source=facebook&utm_campaign=iklan-lama';
  assert.deepEqual(await answerOf(advertisement, { siteAnswer: { ok: true, collect: COLLECT } }), { asked: 1, campaign: 'iklan-lama', events: ['visit', 'checkout'] });
  assert.deepEqual(await answerOf(advertisement, { siteAnswer: { ok: false } }), { asked: 1, campaign: undefined, events: [] }, 'Marketing is off');
  assert.deepEqual(await answerOf(advertisement), { asked: 1, campaign: undefined, events: [] }, 'no answer');
  // Nobody else needs this request.
  for (const address of ['/bubur.html', '/bubur.html?utm_source=facebook', '/bubur.html?mk=k7m2qd&utm_campaign=iklan']) assert.equal((await answerOf(address)).asked, 0, address);
  assert.equal((await answerOf(advertisement, { collect: COLLECT })).asked, 0, 'the page has the address itself');
});

test('coming back directly or through a search changes nothing', async () => {
  now = START;
  const visitor = newVisitor();
  await openPage(visitor, '/?mk=k7m2qd');
  const stored = visitor.local.data.get('mk_attribution_v1');
  now = START + 10 * DAY;
  await openPage(visitor, '/bubur.html', { newTab: true });
  await openPage(visitor, '/bubur.html?utm_source=newsletter', { referrer: 'https://www.google.com/', newTab: true });
  assert.equal(visitor.local.data.get('mk_attribution_v1'), stored);
  const page = await openPage(visitor, '/jamu.html');
  assert.equal((await page.order()).attribution.link, 'k7m2qd');
});

test('the last campaign link wins and the first one is kept', async () => {
  now = START;
  const visitor = newVisitor();
  await openPage(visitor, '/?mk=k7m2qd');
  now = START + 5 * DAY;
  const page = await openPage(visitor, '/bubur.html?utm_campaign=gajian&utm_source=tiktok');
  const { attribution } = await page.order();
  assert.equal(attribution.link, '');
  assert.equal(attribution.campaign, 'gajian');
  assert.equal(attribution.at, START + 5 * DAY);
  assert.equal(attribution.first_link, 'k7m2qd');
  assert.equal(attribution.first_at, START);
});

test('reloading an old tab or going back to it is not another click', async () => {
  for (const how of ['reload', 'back_forward']) {
    now = START;
    const visitor = newVisitor();
    await openPage(visitor, '/?mk=k7m2qd');
    const firstTab = visitor.session;
    now = START + 25 * DAY;
    const again = await openPage(visitor, '/?mk=k7m2qd', { how });
    assert.equal((await again.order()).attribution.at, START, `${how}: the 30 days do not start again`);
    await openPage(visitor, '/p/sarapan-hangat/?mk=w4wapp', { newTab: true });
    now += DAY;
    visitor.session = firstTab;
    const page = await openPage(visitor, '/?mk=k7m2qd', { how });
    assert.equal((await page.order()).attribution.link, 'w4wapp', `${how}: the last click wins`);
    // The same link in a new tab, or pressed once more, is a click.
    assert.equal((await (await openPage(visitor, '/?mk=k7m2qd')).order()).attribution.link, 'k7m2qd');
    await openPage(visitor, '/?mk=w4wapp', { newTab: true });
    assert.equal((await (await openPage(visitor, '/?mk=k7m2qd', { how, newTab: true })).order()).attribution.link, 'k7m2qd');
  }
});

test('the credit ends after 30 days', async () => {
  now = START;
  const visitor = newVisitor();
  await openPage(visitor, '/?mk=k7m2qd');
  now = START + 30 * DAY;
  assert.equal((await (await openPage(visitor, '/bubur.html')).order()).attribution.link, 'k7m2qd', 'the last moment still counts');
  now = START + 30 * DAY + 1;
  assert.equal('attribution' in await (await openPage(visitor, '/bubur.html')).order(), false);
  const page = await openPage(visitor, '/?mk=w4wapp');
  assert.equal((await page.order()).attribution.first_link, 'w4wapp', 'an old first link does not come back');
});

test('an affiliate page and a campaign link do not disturb each other', async () => {
  now = START;
  const visitor = newVisitor();
  visitor.local.setItem('jenang_gemi_device_id_v1', 'device');
  // First the affiliate page. It has no campaign fields, so there is nothing to keep.
  const affiliate = await openPage(visitor, '/bubur-facebook-aff-abc123.html');
  assert.equal('attribution' in await affiliate.order(), false);
  // Then a campaign link, and then the affiliate page again.
  now = START + DAY;
  await openPage(visitor, '/?mk=k7m2qd');
  const back = await openPage(visitor, '/bubur-facebook-aff-abc123.html');
  assert.equal((await back.order()).attribution.link, 'k7m2qd');
  assert.equal(visitor.local.data.get('jenang_gemi_device_id_v1'), 'device');
});

test('the line that affiliate pages are made from is still in all platform pages', async () => {
  for (const product of ['bubur', 'jamu']) {
    for (const platform of ['facebook', 'instagram', 'tiktok', 'youtube']) {
      const html = await readFile(join(ROOT, `${product}-${platform}.html`), 'utf8');
      assert.equal(html.split(`<div class="landing-shell" data-landing-page data-source="${platform}" data-analytics-endpoint="/analytics.php">`).length, 2, `${product}-${platform}.html`);
    }
  }
});

test('personal data and unusable values are dropped', async () => {
  now = START;
  const visitor = newVisitor();
  await openPage(visitor, '/?utm_campaign=lebaran&utm_source=siti%40example.com&utm_content=081234567890&utm_term=%3Cscript%3E&utm_medium=' + 'x'.repeat(400));
  const { last } = JSON.parse(visitor.local.data.get('mk_attribution_v1'));
  assert.equal(last.source, '');
  assert.equal(last.content, '');
  assert.equal(last.term, 'script');
  assert.equal(last.medium.length, 120);

  for (const address of ['/?mk=%3Cscript%3E', '/?mk=abc', '/?mk=k7m2q1', '/?utm_campaign=', '/?utm_campaign=siti%40example.com']) {
    const other = newVisitor();
    await openPage(other, address);
    assert.equal(other.local.data.size, 0, address);
  }
});

test('an emoji is never cut in half, because the server could not read the order then', async () => {
  now = START;
  const visitor = newVisitor();
  const long = (n) => encodeURIComponent('a'.repeat(n) + '🍓');
  const page = await openPage(visitor, `/?mk=k7m2qd&utm_content=${long(119)}&utm_term=${long(118)}`);
  const { attribution } = await page.order();
  assert.deepEqual([attribution.content, attribution.term], ['a'.repeat(119), 'a'.repeat(118) + '🍓']);
});

test('blocked or damaged storage never stops an order', async () => {
  now = START;
  const blocked = newVisitor({ broken: true });
  assert.equal((await (await openPage(blocked, '/p/x/?mk=k7m2qd')).order()).attribution.link, 'k7m2qd', 'the open page still knows its link');
  assert.equal('attribution' in await (await openPage(blocked, '/bubur.html')).order(), false);

  for (const value of ['{', '[]', '"x"', '{"last":5}', JSON.stringify({ last: { link: 'k7m2qd', at: START + 5 * DAY } }), JSON.stringify({ last: { link: 'k7m2qd' } })]) {
    const visitor = newVisitor();
    visitor.local.setItem('mk_attribution_v1', value);
    assert.equal('attribution' in await (await openPage(visitor, '/bubur.html')).order(), false, value);
  }
});

test('without an address nothing is ever counted', async () => {
  now = START;
  const visitor = newVisitor();
  const page = await openPage(visitor, '/?mk=k7m2qd');
  page.reportMarketing('cart');
  page.readMarketingCollector(new Response('{}'));
  await page.order();
  assert.equal(visitor.beacons.length, 0);
  page.setMarketingCollector('http://marketing.example.id/collect');
  page.setMarketingCollector('javascript:alert(1)');
  assert.equal(visitor.beacons.length, 0, 'only https is used');
});

test('visit, product and cart count once, a checkout counts when an order number came back', async () => {
  now = START;
  const visitor = newVisitor();
  const page = await openPage(visitor, '/p/sarapan-hangat/?mk=k7m2qd', { collect: COLLECT, page: 'landing/sarapan-hangat' });
  page.reportMarketing('product');
  page.reportMarketing('product');
  page.reportMarketing('cart');
  page.reportMarketing('cart');
  await page.order();
  // The next page of the same tab gets the address with the answer of analytics.php, after its events happened.
  const next = await openPage(visitor, '/bubur.html');
  next.reportMarketing('cart');
  await next.order();
  next.readMarketingCollector(new Response('{}', { headers: { 'X-Marketing-Collect': COLLECT } }));

  assert.deepEqual(eventsOf(visitor).map((event) => event.event), ['visit', 'product', 'cart', 'checkout', 'checkout']);
  assert.ok(visitor.beacons.every((beacon) => beacon.to === COLLECT));
  const { mark } = eventsOf(visitor)[0];
  assert.ok(mark.length >= 16);
  assert.deepEqual(eventsOf(visitor)[0], { event: 'visit', link: 'k7m2qd', page: 'landing/sarapan-hangat', brand: 'jenang-gemi', mark });
  assert.deepEqual(eventsOf(visitor)[4], { event: 'checkout', link: 'k7m2qd', page: 'landing/sarapan-hangat', brand: 'jenang-gemi', mark }, 'the landing page brought this order');
});

test('an order belongs to the landing page or article that was opened last in this tab', async () => {
  now = START;
  const visitor = newVisitor();
  const open = (address, page = '') => openPage(visitor, address, { collect: COLLECT, page });
  await open('/');
  await open('/p/sarapan-hangat/', 'landing/sarapan-hangat');
  (await open('/bubur.html')).reportMarketing('cart');
  await open('/artikel/cara-membuat-bubur-lembut/', 'article/cara-membuat-bubur-lembut');
  await (await open('/jamu.html')).order();
  // Another campaign link starts a new visit, which knows nothing about the pages before.
  await (await open('/bubur.html?mk=k7m2qd')).order();
  assert.deepEqual(eventsOf(visitor).map((event) => [event.event, event.page]), [
    ['visit', ''], ['cart', 'landing/sarapan-hangat'], ['checkout', 'article/cara-membuat-bubur-lembut'], ['visit', ''], ['checkout', '']
  ]);
});

test('a failed order is not a checkout', async () => {
  now = START;
  const visitor = newVisitor();
  const page = await openPage(visitor, '/bubur.html', { collect: COLLECT, orderFails: true });
  await assert.rejects(page.order());
  assert.deepEqual(eventsOf(visitor).map((event) => event.event), ['visit']);
});

test('a new tab or another campaign link is a new visit', async () => {
  now = START;
  const visitor = newVisitor();
  const options = { collect: COLLECT };
  await openPage(visitor, '/?mk=k7m2qd', options);
  await openPage(visitor, '/bubur.html', options);
  await openPage(visitor, '/?mk=w4wapp', options);
  await openPage(visitor, '/bubur.html', { ...options, newTab: true });
  const visits = eventsOf(visitor);
  assert.deepEqual(visits.map((event) => [event.event, event.link]), [['visit', 'k7m2qd'], ['visit', 'w4wapp'], ['visit', 'w4wapp']]);
  assert.equal(new Set(visits.map((event) => event.mark)).size, 3, 'the marks cannot be connected');
});

test('an older tab that goes on is no second visit of the newer campaign', async () => {
  now = START;
  const visitor = newVisitor();
  const options = { collect: COLLECT };
  await openPage(visitor, '/?mk=k7m2qd', options);
  const firstTab = visitor.session;
  await openPage(visitor, '/?mk=w4wapp', { ...options, newTab: true });
  visitor.session = firstTab;
  const page = await openPage(visitor, '/bubur.html', options);
  await page.order();
  const events = eventsOf(visitor);
  assert.deepEqual(events.map((event) => [event.event, event.link]), [['visit', 'k7m2qd'], ['visit', 'w4wapp'], ['checkout', 'w4wapp']]);
  assert.equal(events[2].mark, events[0].mark, 'the order belongs to the visit of its tab');
});

test('without storage nothing is counted, because every page would look like a new visit', async () => {
  now = START;
  const visitor = newVisitor({ broken: true });
  const page = await openPage(visitor, '/p/sarapan-hangat/?mk=k7m2qd', { collect: COLLECT, page: 'landing/sarapan-hangat' });
  assert.equal((await page.order()).attribution.link, 'k7m2qd');
  assert.equal(visitor.beacons.length, 0);
});

test('a preview is never counted', async () => {
  now = START;
  const visitor = newVisitor();
  const page = await openPage(visitor, '/p/preview/?token=abcdefgh', { collect: COLLECT, preview: '1' });
  page.reportMarketing('cart');
  assert.equal(visitor.beacons.length, 0);
});
