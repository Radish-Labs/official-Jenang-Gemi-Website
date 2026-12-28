// The pages, articles and short links that PHP makes from Marketing. Runs the real PHP files against a fake Marketing.
import assert from 'node:assert/strict';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { startFakeMarketing } from './fake-marketing.mjs';
import { PHONE, buildSite, letTimePass, readCopies, startPhp, until, writeSetting } from './site.mjs';

const NEW_ADDRESSES = ['/p/sarapan-hangat/', '/p/preview/?token=pratinjau-token-1234', '/artikel', '/artikel/', '/artikel/cara-membuat-bubur-lembut/', '/go/k7m2qd', '/sitemap-pages.xml'];

let site;
let fake;

before(async () => { [site, fake] = await Promise.all([buildSite(), startFakeMarketing()]); });
after(async () => { await fake.close(); await site.remove(); });

const reset = async () => {
  await rm(site.cache, { recursive: true, force: true });
  await fake.restore();
};
const ask = (php, path, method = 'POST') => php.get(path, { method, headers: { 'Content-Type': 'application/json' }, body: '{"event_type":"page_view"}' });

describe('switched off', () => {
  const cases = {
    'no setting': [null, {}],
    'an empty value in the file switches off, whatever the environment says': ["<?php return ['MARKETING_URL' => ''];", () => ({ MARKETING_URL: fake.url })],
    'an address without https is refused': ["<?php return ['MARKETING_URL' => 'http://marketing.example.id'];", {}],
    'a file with a mistake': ['<?php return [', {}]
  };
  for (const [name, [content, env]] of Object.entries(cases)) {
    test(name, async () => {
      await reset();
      await writeSetting(site, content);
      const php = await startPhp(site, typeof env === 'function' ? env() : env);
      try {
        for (const path of NEW_ADDRESSES) assert.equal((await php.get(path)).status, 404, path);
        const answer = await ask(php, '/analytics.php');
        assert.equal(answer.headers.get('x-marketing-collect'), null);
        const collector = await php.get('/mk/site.json');
        assert.deepEqual([collector.status, collector.body], [200, '{"ok":false}'], 'no error in the console of a visitor');
        assert.equal(fake.calls.length, 0, 'Marketing is never asked');
        assert.deepEqual(await readdir(site.cache).catch(() => 'no folder'), 'no folder');
      } finally { await php.stop(); }
    });
  }

  test('the setting may also come from the environment', async () => {
    await reset();
    await writeSetting(site, null);
    const php = await startPhp(site, { MARKETING_URL: `${fake.url}/` });
    try { assert.equal((await php.get('/p/sarapan-hangat/')).status, 200); } finally { await php.stop(); }
  });
});

describe('switched on', () => {
  let php;
  before(async () => {
    await writeSetting(site, `<?php return ['MARKETING_URL' => '${fake.url}'];`);
    php = await startPhp(site);
  });
  after(() => php.stop());
  beforeEach(reset);

  test('a landing page', async () => {
    const page = await php.get('/p/sarapan-hangat/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html; charset=utf-8/i);
    assert.equal(page.headers.get('x-robots-tag'), 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1');
    assert.match(page.body, /<title>Sarapan hangat dalam 2 menit \| Jenang Gemi<\/title>/);
    assert.match(page.body, /<link rel="canonical" href="https:\/\/jenanggemi\.com\/p\/sarapan-hangat\/">/);
    assert.match(page.body, /<body data-marketing-page="landing\/sarapan-hangat" data-marketing-collect="[^"]+\/api\/site\/jenang-gemi\/collect" data-marketing-preview="">/);
    assert.match(page.body, /data-landing-page data-product="bubur"/, 'the order flow knows the product');
    for (const block of ['hero', 'text', 'image', 'split', 'points', 'steps', 'quote', 'faq', 'products', 'button', 'note', 'video', 'gallery', 'compare']) {
      assert.match(page.body, new RegExp(`class="mk-${block}"`), block);
    }
    assert.match(page.body, /<div class="mk-products" id="produk" data-mk-products="bubur,jamu"><a href="\/bubur\.html">/);
    assert.match(page.body, /<a class="mk-button" href="https:\/\/www\.tokopedia\.com\/jenanggemi" data-mk-handoff="tokopedia" rel="noopener nofollow">/);
    assert.match(page.body, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/jenanggemi1" title="Cara membuat bubur Jenang Gemi"/);
    assert.match(page.body, /Jenang Gemi bukan obat dan kami tidak mengklaim/);
    assert.equal(page.body.match(/<h1/g).length, 1);
    assert.doesNotMatch(page.body, /\{\{|"\.\.\//, 'every place is filled and every address works from here');
    const asset = page.body.match(/<script type="module" crossorigin src="([^"]+)"/)[1];
    assert.equal((await php.get(asset)).status, 200);
  });

  test('a button for a product that stands in no place gets that product, too', async () => {
    const button = (key) => `<a class="mk-button" data-mk-buy="${key}" href="#produk">Beli</a>`;
    const places = async (html) => {
      Object.assign(fake.world.pages[0], { html: `<section class="mk-hero"><h1>Halo</h1><p>${html}</p></section>` });
      Object.assign(fake.world.pages.find((page) => page.kind === 'article'), { html: `<section class="mk-text"><p>${html}</p></section>` });
      const [landing, article] = [await php.get('/p/sarapan-hangat/'), await php.get('/artikel/cara-membuat-bubur-lembut/')].map((page) => [...page.body.matchAll(/<div class="mk-products"([^>]*)>/g)].map((match) => match[1]));
      assert.deepEqual(article, landing);
      await letTimePass(site, 61);
      return landing;
    };
    Object.assign(fake.world.pages[0], { products: [] });
    assert.deepEqual(await places(`${button('jamu')}</p><div class="mk-products" data-mk-products="bubur"></div><p>`), [' id="produk" data-mk-products="bubur"', ' data-mk-products="jamu"']);
    assert.deepEqual(await places(`${button('jamu')}</p><div class="mk-products" data-mk-products="bubur, jamu"></div><p>`), [' id="produk" data-mk-products="bubur,jamu"']);
    assert.deepEqual(await places(`${button('jamu')} ${button('bubur')} ${button('syrup')}`), [' id="produk" data-mk-products="jamu,bubur"']);
  });

  test('an English page says so', async () => {
    const languages = async (path) => {
      const { body } = await php.get(path);
      return [body.match(/<html lang="([^"]*)"/)[1], body.match(/<meta property="og:locale" content="([^"]*)"/)[1], body.match(/"inLanguage":"([^"]*)"/)?.[1]];
    };
    assert.deepEqual(await languages('/p/sarapan-hangat/'), ['id', 'id_ID', undefined]);
    assert.deepEqual(await languages('/artikel/cara-membuat-bubur-lembut/'), ['id', 'id_ID', 'id-ID']);
    assert.deepEqual(await languages('/artikel/'), ['id', 'id_ID', undefined]);
    fake.world.pages.forEach((page) => { page.lang = 'en'; });
    await letTimePass(site, 61);
    assert.deepEqual(await languages('/p/sarapan-hangat/'), ['en', 'en_ID', undefined]);
    assert.deepEqual(await languages('/artikel/cara-membuat-bubur-lembut/'), ['en', 'en_ID', 'en']);
  });

  test('a page without its own title, products or search setting', async () => {
    const page = await php.get('/p/tanpa-hero/');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex,nofollow');
    assert.match(page.body, /<h1>Promo \{\{title\}\} Rp\$1 &quot;hemat&quot;<\/h1>/, 'text that looks like code stays text');
    assert.match(page.body, /Hanya teks \{\{main\}\}\./);
    assert.match(page.body, /href="\/#produk">Lihat Produk/);
  });

  test('scripts, forms and foreign addresses never get through', async () => {
    const { body } = await php.get('/p/tidak-aman/');
    assert.match(body, /<h1>Aman<\/h1><p>Teks <a>satu<\/a> <a>dua<\/a> <a href="https:\/\/shopee\.co\.id\/x" target="_blank" rel="noopener">tiga<\/a><\/p>/);
    assert.doesNotMatch(body, /steal|evil\.example|javascript:|<form|name="kartu"/);
    assert.doesNotMatch(body, /data-mk-products/, 'products of the other website are left out');
  });

  test('an article and the list', async () => {
    const article = await php.get('/artikel/cara-membuat-bubur-lembut/');
    assert.equal(article.status, 200);
    assert.equal(article.body.match(/<h1/g).length, 1);
    assert.match(article.body, /20 Desember 2026/);
    assert.match(article.body, /3 menit baca/);
    assert.match(article.body, /<p class="mk-disclaimer">Jenang Gemi bukan obat/);
    const data = JSON.parse(article.body.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
    assert.equal(data['@graph'][1].headline, 'Cara membuat bubur pati garut yang lembut');
    assert.equal(data['@graph'][1].mainEntityOfPage, 'https://jenanggemi.com/artikel/cara-membuat-bubur-lembut/');
    assert.equal(article.body.match(/class="mk-card"/g).length, 3, 'three other articles');

    const list = await php.get('/artikel/');
    assert.equal(list.status, 200);
    assert.deepEqual([...list.body.matchAll(/class="mk-card" href="([^"]+)"/g)].map((match) => match[1]), [
      '/artikel/cara-membuat-bubur-lembut/', '/artikel/empat-rasa-jenang-gemi/', '/artikel/jamu-di-kantor/', '/artikel/apa-itu-umbi-garut/'
    ]);
  });

  test('addresses without the last slash keep their campaign', async () => {
    const page = await php.get('/p/sarapan-hangat?mk=k7m2qd&utm_campaign=lebaran');
    assert.equal(page.status, 301);
    assert.equal(page.location, '/p/sarapan-hangat/?mk=k7m2qd&utm_campaign=lebaran');
    assert.equal((await php.get('/artikel?mk=k7m2qd')).location, '/artikel/?mk=k7m2qd');
  });

  test('unknown addresses answer 404 and strange ones never reach Marketing', async () => {
    assert.equal((await php.get('/p/tidak-ada/')).status, 404);
    assert.equal((await php.get('/artikel/sarapan-hangat/')).status, 404, 'a landing page is not an article');
    fake.calls.length = 0;
    for (const path of ['/p/', '/p/A/', '/p/a--b/', '/p/..%2f..%2fetc/', '/p/a/b/', `/p/${'a'.repeat(101)}/`, '/artikel/%00/', '/p/a%3Fkind=article/', '//evil.example/p/x', '/marketing.php']) {
      assert.equal((await php.get(path)).status, 404, path);
    }
    assert.equal(fake.calls.length, 0);
    assert.equal((await php.get('/p/sarapan-hangat/', { method: 'POST' })).status, 405);
    assert.equal((await php.get('/marketing/landing.html')).status, 403);
  });

  test('invented addresses leave nothing on the disk', async () => {
    for (const path of ['/p/tidak-ada/', '/artikel/tidak-ada/', '/go/zzzzzz']) await php.get(path);
    assert.equal(fake.calls.length, 3);
    assert.deepEqual(await readdir(site.cache).catch(() => []), []);
  });

  test('a page is asked for once a minute', async () => {
    await php.get('/p/sarapan-hangat/');
    await php.get('/p/sarapan-hangat/');
    assert.equal(fake.calls.length, 1);
    await letTimePass(site, 61);
    fake.world.pages[0].title = 'Judul baru';
    fake.world.pages[0].seo.title = '';
    assert.match((await php.get('/p/sarapan-hangat/')).body, /<title>Judul baru \| Jenang Gemi<\/title>/);
    assert.equal(fake.calls.length, 2);
  });

  test('a page that was taken offline is gone at once and stays gone', async () => {
    assert.equal((await php.get('/artikel/artikel-lama/')).status, 410);
    await php.get('/p/sarapan-hangat/');
    fake.world.gone.add('landing/sarapan-hangat');
    await letTimePass(site, 61);
    assert.equal((await php.get('/p/sarapan-hangat/')).status, 410);
    assert.doesNotMatch(await readCopies(site), /Sarapan hangat/, 'the copy is deleted');
    fake.mode = 'error';
    await letTimePass(site, 3600);
    assert.equal((await php.get('/p/sarapan-hangat/')).status, 410);
  });

  for (const mode of ['error', 'html404', 'broken', 'wrong', 'huge', 'slow']) {
    test(`Marketing answers wrong (${mode}): the last good copy stays for 7 days`, async () => {
      await php.get('/p/sarapan-hangat/');
      await letTimePass(site, 6 * 86400);
      fake.mode = mode;
      const old = await php.get('/p/sarapan-hangat/');
      assert.equal(old.status, 200);
      assert.equal(old.headers.get('x-marketing-feed'), 'old');
      assert.match(old.body, /Tiga langkah sederhana/);
      assert.ok(old.ms < 4500, `nobody waits longer than the limit: ${old.ms} ms`);
      const next = await php.get('/p/sarapan-hangat/');
      assert.ok(next.status === 200 && next.ms < 500, `the next visitor does not wait: ${next.ms} ms`);
      await letTimePass(site, 2 * 86400);
      const late = await php.get('/p/sarapan-hangat/');
      assert.equal(late.status, 503);
      assert.equal(late.headers.get('retry-after'), '60');
      assert.match(late.body, /Halaman sedang tidak tersedia/);
    });
  }

  test('Marketing cannot be reached: the other pages do not wait either', async () => {
    await php.get('/p/sarapan-hangat/');
    await php.get('/artikel/');
    await letTimePass(site, 120);
    fake.mode = 'slow';
    await php.get('/p/sarapan-hangat/');
    const list = await php.get('/artikel/');
    assert.ok(list.status === 200 && list.ms < 500, `${list.ms} ms`);
    fake.mode = 'ok';
    await letTimePass(site, 61);
    assert.equal((await php.get('/p/sarapan-hangat/')).headers.get('x-marketing-feed'), 'fresh', 'it finds its way back alone');
  });

  test('while Marketing hangs, somebody who can see a copy waits for a second at most', async () => {
    const visit = async () => {
      await letTimePass(site, 61);
      const page = await php.get('/p/sarapan-hangat/');
      assert.equal(page.status, 200);
      return Math.floor(page.ms / 1000);
    };
    await php.get('/p/sarapan-hangat/');
    fake.mode = 'slow';
    assert.deepEqual([await visit(), await visit(), await visit()], [3, 1, 1]);
    // It could just be slow, so after five minutes somebody gives it the full time again.
    await letTimePass(site, 200);
    assert.deepEqual([await visit(), await visit()], [3, 1]);
    fake.mode = 'ok';
    fake.delay = 2100;
    assert.equal(await visit(), 1);
    fake.delay = 0;
    assert.equal(await visit(), 0);
    fake.delay = 2100;
    assert.equal(await visit(), 2, 'the first quick answer ends the hurry');
  });

  test('an article that already took its time does not wait for the list of other articles', async () => {
    fake.delay = 1200;
    const slow = await php.get('/artikel/cara-membuat-bubur-lembut/');
    assert.ok(slow.status === 200 && slow.ms < 2000, `${slow.ms} ms`);
    assert.doesNotMatch(slow.body, /Artikel lainnya/);
    fake.delay = 0;
    assert.match((await php.get('/artikel/cara-membuat-bubur-lembut/')).body, /Artikel lainnya/, 'the next visitor sees them');
  });

  test('pages also work when no copy can be kept', async () => {
    await writeFile(site.cache, 'a file where the folder should be');
    assert.equal((await php.get('/p/sarapan-hangat/')).status, 200);
    assert.equal((await php.get('/go/k7m2qd')).location, 'https://shopee.co.id/jenanggemi?ref=ig');
  });

  test('a preview is marked, not for search engines and never kept', async () => {
    const page = await php.get('/p/preview/?token=pratinjau-token-1234');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('cache-control'), /no-store/);
    assert.equal(page.headers.get('x-robots-tag'), 'noindex,nofollow');
    assert.equal(page.headers.get('referrer-policy'), 'origin', 'the token does not travel to other websites');
    assert.match(page.body, /<meta name="robots" content="noindex,nofollow">/);
    assert.match(page.body, /<strong>Pratinjau<\/strong>/);
    assert.match(page.body, /data-marketing-collect="" data-marketing-preview="1"/);
    assert.doesNotMatch(page.body, /pratinjau-token-1234/);
    assert.equal(await readCopies(site), '');
    for (const path of ['/p/preview/', '/p/preview/?token=', '/p/preview/?token=tidak-ada-1234', '/p/preview/?token=a/../../page', '/p/preview/?token[]=x']) {
      assert.equal((await php.get(path)).status, 404, path);
    }
    // Where PHP shows its warnings, this one would name our folders to everybody.
    assert.doesNotMatch(await readFile(join(site.folder, 'php-error.log'), 'utf8').catch(() => ''), /Array to string conversion/);
    fake.mode = 'error';
    assert.equal((await php.get('/p/preview/?token=pratinjau-token-1234')).status, 503);
  });

  test('the sitemap lists what search engines may show', async () => {
    const sitemap = await php.get('/sitemap-pages.xml');
    assert.match(sitemap.headers.get('content-type'), /application\/xml/);
    assert.deepEqual([...sitemap.body.matchAll(/<loc>https:\/\/jenanggemi\.com([^<]+)<\/loc><lastmod>2026-12-27/g)].map((match) => match[1]), [
      '/p/sarapan-hangat/', '/artikel/', '/artikel/cara-membuat-bubur-lembut/', '/artikel/empat-rasa-jenang-gemi/', '/artikel/jamu-di-kantor/', '/artikel/apa-itu-umbi-garut/'
    ]);
    await reset();
    fake.mode = 'error';
    assert.equal((await php.get('/sitemap-pages.xml')).status, 503, 'an empty list would remove all pages from the search');
  });

  test('short links go where Marketing says, and only to https', async () => {
    const targets = {
      '/go/k7m2qd': 'https://shopee.co.id/jenanggemi?ref=ig',
      '/go/K7M2QD/': 'https://shopee.co.id/jenanggemi?ref=ig',
      '/go/w4wapp': 'https://wa.me/6285842833973?text=Halo',
      '/go/hangat': 'https://jenanggemi.com/p/sarapan-hangat/?utm_source=instagram&mk=hangat#produk',
      '/go/haaman': 'https://www.jenanggemi.com/p/sarapan-hangat/?mk=qqqqqq',
      '/go/zerrap': 'https://zerofoods.id/p/kopi?mk=zerrap',
      '/go/zzzzzz': '/',
      '/go/badscr': '/?mk=badscr',
      '/go/badusr': '/?mk=badusr',
      '/go/badurx': '/?mk=badurx',
      '/go/': '/',
      '/go/abc': '/',
      '/go/k7m2q1': '/',
      '/go/https://evil.example': '/',
      '/go/%2f%2fevil.example': '/',
      '/go/k7m2qd?url=https://evil.example': 'https://shopee.co.id/jenanggemi?ref=ig'
    };
    for (const [path, target] of Object.entries(targets)) {
      const answer = await php.get(path);
      assert.equal(answer.status, 302, path);
      assert.equal(answer.location, target, path);
      assert.match(answer.headers.get('cache-control'), /no-store/);
    }
  });

  test('short links work for 30 days without Marketing', async () => {
    await php.get('/go/k7m2qd');
    fake.mode = 'error';
    await letTimePass(site, 29 * 86400);
    assert.equal((await php.get('/go/k7m2qd')).location, 'https://shopee.co.id/jenanggemi?ref=ig');
    assert.equal((await php.get('/go/w4wapp')).location, '/?mk=w4wapp', 'without a copy the code still travels along');
    fake.mode = 'ok';
    delete fake.world.links.k7m2qd;
    await letTimePass(site, 600);
    assert.equal((await php.get('/go/k7m2qd')).location, '/', 'a deleted link stops');
  });

  test('going on to a marketplace or WhatsApp is counted', async () => {
    const go = (path, headers = {}, method = 'GET') => php.get(path, { method, headers });
    await go('/go/k7m2qd', { Referer: `${php.url}/p/sarapan-hangat/?mk=w4wapp` });
    await go('/go/w4wapp');
    const events = await until(() => fake.events.length === 2 && fake.events);
    assert.ok(events, 'two counts arrive');
    assert.deepEqual(events.map(({ mark, ...event }) => event), [
      { event: 'handoff', link: 'k7m2qd', page: 'landing/sarapan-hangat', brand: 'jenang-gemi' },
      { event: 'handoff', link: 'w4wapp', page: '', brand: 'jenang-gemi' }
    ]);
    assert.ok(events[0].mark.length >= 16 && events[0].mark !== events[1].mark);
    const call = fake.calls.find((entry) => entry.path.endsWith('/collect'));
    assert.match(call.type, /^text\/plain/);
    assert.equal(call.origin, 'https://jenanggemi.com');

    fake.events.length = 0;
    await go('/go/hangat');
    await go('/go/k7m2qd', {}, 'HEAD');
    await go('/go/k7m2qd', { 'User-Agent': 'WhatsApp/2.23.20.0' });
    await go('/go/k7m2qd', { 'User-Agent': 'facebookexternalhit/1.1' });
    await go('/go/k7m2qd', { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' });
    await go('/go/k7m2qd', { 'Sec-Purpose': 'prefetch' });
    await go('/go/k7m2qd', { 'User-Agent': `${PHONE} Instagram 340.0`, Referer: 'https://evil.example/p/sarapan-hangat/' });
    await until(() => fake.events.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(fake.events.map((event) => event.page), [''], 'only the person in the Instagram app counts');
  });

  test('a slow Marketing never holds up a short link', async () => {
    await php.get('/go/k7m2qd');
    // The test server has one PHP process. Let the first count arrive before Marketing gets slow.
    await until(() => fake.events.length === 1);
    fake.mode = 'slow';
    const answer = await php.get('/go/k7m2qd');
    assert.equal(answer.location, 'https://shopee.co.id/jenanggemi?ref=ig');
    assert.ok(answer.ms < 500, `${answer.ms} ms`);
  });

  test('the pages that PHP does not make learn the address from analytics.php, or from a small file', async () => {
    const answer = await ask(php, '/analytics.php');
    assert.equal(answer.headers.get('x-marketing-collect'), `${fake.url}/api/site/jenang-gemi/collect`);
    assert.equal((await php.get('/analytics.php')).headers.get('x-marketing-collect'), null);
    const file = await php.get('/mk/site.json');
    assert.deepEqual([file.status, JSON.parse(file.body)], [200, { ok: true, collect: `${fake.url}/api/site/jenang-gemi/collect` }]);
    assert.match(file.headers.get('cache-control'), /no-store/, 'switching off counts at once');
  });
});
