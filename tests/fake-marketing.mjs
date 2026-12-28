// A small Marketing server for tests. It answers like docs/MARKETING-INTEGRATION.md says and can also misbehave.
// To look at the pages by hand, run tests/look.mjs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const MEDIA = {
  'bowls.png': 'Our vision image.png',
  'bowl.png': 'Step 3 Jenang Gemi Bubur.png',
  'box.png': 'No removed background.png',
  'home.png': 'Jenang Gemi bubur Lifestyle.png',
  'pour.png': 'How to make Jenang Gemi Jamu.png',
  'mug.png': 'Jamu step 2- Enjoy.png',
  'both.png': 'Jenang Gemi Website (30).png',
  'original.jpg': 'Varian original.jpg',
  'aren.jpg': 'Varian Aren.jpg',
  'vanilla.jpg': 'Varian Vanilla.jpg',
  'klepon.jpg': 'Varian Klepon.jpg'
};

const PUBLISHED = Date.UTC(2026, 11, 20, 3, 0);
const UPDATED = Date.UTC(2026, 11, 27, 17, 30); // 28 December in Jakarta

// The HTML of these three pages was made by Marketing's own renderer (shared/pages.ts there), so the tests see the real structure.

/** A landing page with every block type. */
const landingHtml = (img) => `
<section class="mk-hero"><div><small>Resep dapur Jawa</small><h1>Sarapan hangat dalam 2 menit</h1><p>Bubur pati garut Jenang Gemi: satu sachet, sedikit air, dan pagi Anda bisa dimulai dengan tenang.</p><p><a class="mk-button" data-mk-buy="bubur" href="#produk">Pilih paket Anda</a> <a class="mk-button" href="/go/k7m2qd" data-mk-handoff="shopee">Beli di Shopee</a></p></div><figure><img src="${img('bowls.png')}" alt="Empat mangkuk bubur Jenang Gemi" width="1200" height="1200" decoding="async"></figure></section>
<section class="mk-text"><h2>Resep lama, untuk pagi yang padat</h2><p>Pati umbi garut sudah lama dipakai di dapur Jawa. Kami mengemasnya per sachet, jadi Anda tidak perlu menakar dan tidak perlu <strong>memasak lama</strong>.</p><p>Ada empat rasa. Original tanpa gula, sedangkan Gula Aren, Vanilla, dan Klepon terasa lebih manis. Anda bisa membaca <a href="/faq.html">pertanyaan umum</a> untuk detailnya.</p></section>
<section class="mk-points"><h2>Kenapa banyak orang memilihnya</h2><ul>
    <li><h3>Cepat disiapkan</h3><p>Sekitar 2 menit di api kecil.</p></li>
    <li><h3>Takaran pas</h3><p>Satu sachet untuk satu mangkuk.</p></li>
    <li><h3>Empat rasa</h3><p>Original, Gula Aren, Vanilla, dan Klepon.</p></li>
    <li><h3>Mudah dibawa</h3><p>Sachet kecil, muat di tas kerja.</p></li></ul></section>
<section class="mk-split"><figure><img src="${img('home.png')}" alt="Kotak Jenang Gemi Bubur di atas meja" width="1200" height="1200" loading="lazy" decoding="async"></figure><div><h2>Dibuat untuk dapur di rumah</h2><p>Teksturnya lembut dan warnanya bening. Enak dengan:</p><ul><li>potongan pisang atau pepaya</li><li>santan encer</li><li>sedikit kayu manis</li></ul><p><a class="mk-button" data-mk-buy="bubur" href="#produk">Lihat paket Bubur</a></p></div></section>
<section class="mk-steps"><h2>Tiga langkah sederhana</h2><ol>
    <li><h3>Tuang</h3><p>Masukkan satu sachet ke panci, lalu tambahkan sekitar 100 ml air.</p></li>
    <li><h3>Aduk</h3><p>Masak di api kecil sambil diaduk sampai mengental.</p></li>
    <li><h3>Nikmati</h3><p>Tuang ke mangkuk dan santap selagi hangat.</p></li></ol></section>
<figure class="mk-image"><img src="${img('both.png')}" alt="Dua kotak Jenang Gemi di latar hijau" width="1200" height="1200" loading="lazy" decoding="async"><figcaption>Bubur untuk di rumah, Jamu untuk di jalan.</figcaption></figure>
<figure class="mk-quote"><blockquote><p>Saya simpan satu kotak di kantor. Kalau pagi terburu-buru, tinggal minta air panas.</p></blockquote><figcaption><strong>Contoh Pelanggan</strong>, Sleman (<a href="https://www.instagram.com/jenanggemi.official/" rel="noopener nofollow">sumber</a>)</figcaption></figure>
<section class="mk-compare"><h2>Bubur atau Jamu?</h2><table><thead>
    <tr><th></th><th scope="col">Bubur</th><th scope="col">Jamu</th></tr></thead><tbody>
    <tr><th scope="row">Penyajian</th><td>Dimasak 2 menit</td><td>Diseduh, lalu diaduk</td></tr>
    <tr><th scope="row">Rasa</th><td>Empat pilihan</td><td>Gula Aren</td></tr>
    <tr><th scope="row">Cocok untuk</th><td>Pagi di rumah</td><td>Hari yang padat</td></tr></tbody></table></section>
<section class="mk-text"><h2>Pilih paket Anda</h2><p>Harga dan stok selalu yang terbaru dari toko kami.</p></section>
<div class="mk-products" data-mk-products="bubur,jamu"></div>
<section class="mk-gallery"><h2>Empat rasa, satu resep</h2><figure><img src="${img('original.jpg')}" alt="Rasa Original" width="1200" height="1200" loading="lazy" decoding="async"></figure><figure><img src="${img('aren.jpg')}" alt="Rasa Gula Aren" width="1200" height="1200" loading="lazy" decoding="async"></figure><figure><img src="${img('vanilla.jpg')}" alt="Rasa Vanilla" width="1200" height="1200" loading="lazy" decoding="async"></figure><figure><img src="${img('klepon.jpg')}" alt="Rasa Klepon" width="1200" height="1200" loading="lazy" decoding="async"></figure></section>
<figure class="mk-video"><iframe src="https://www.youtube-nocookie.com/embed/jenanggemi1" title="Cara membuat bubur Jenang Gemi" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe><figcaption>Cara membuat bubur Jenang Gemi</figcaption></figure>
<aside class="mk-note"><p><strong>Promo Lebaran.</strong> Pesanan sebelum pukul 14.00 kami kirim di hari yang sama.</p></aside>
<section class="mk-faq"><h2>Yang sering ditanyakan</h2>
    <details><summary>Apakah ada gula di rasa Original?</summary><p>Tidak. Rasa Original hanya berisi pati umbi garut.</p></details>
    <details><summary>Bagaimana cara memesan?</summary><p>Cukup tiga langkah:</p><ol><li>Pilih rasa dan paket.</li><li>Isi nama dan alamat.</li><li>Lanjutkan ke WhatsApp admin.</li></ol></details>
    <details><summary>Berapa lama pengirimannya?</summary><p>Admin memberi tahu ongkir dan perkiraan tiba saat Anda memesan.</p></details></section>
<p><a class="mk-button" data-mk-buy="jamu" href="#produk">Coba Jenang Gemi Jamu</a> <a class="mk-button" href="https://www.tokopedia.com/jenanggemi" data-mk-handoff="tokopedia" rel="noopener nofollow">Beli di Tokopedia</a></p>`;

/** A short page without a picture at the top and without its own words above the products. */
const jamuHtml = (img) => `
<section class="mk-hero"><div><h1>Sachet hangat untuk hari yang padat</h1><p>Seduh, aduk, minum. Pati garut, kunyit, dan psyllium husk dalam satu sachet.</p><p><a class="mk-button" data-mk-buy="jamu" href="#produk">Pesan sekarang</a></p></div></section>
<section class="mk-split"><div><h2>Tinggal tambah air</h2><p>Tuang satu sachet ke 150 ml air, lalu aduk sampai rata.</p></div><figure><img src="${img('pour.png')}" alt="Menuang sachet ke gelas" width="1200" height="1200" loading="lazy" decoding="async"></figure></section>
<div class="mk-products" data-mk-products="jamu"></div>`;

const articleHtml = (img) => `
<section class="mk-text"><p>Bubur pati garut mudah dibuat, tetapi hasilnya bisa bergerindil jika airnya terlalu panas di awal. Dengan urutan yang benar, teksturnya selalu lembut.</p><h2>Mulai dengan air dingin</h2><p>Larutkan satu sachet dalam sekitar 100 ml air dingin. Aduk sampai tidak ada gumpalan, baru nyalakan api kecil.</p><ul><li>Pakai panci kecil supaya panasnya rata.</li><li>Aduk perlahan dari dasar panci.</li><li>Matikan api begitu warnanya bening.</li></ul></section>
<figure class="mk-image"><img src="${img('bowl.png')}" alt="Semangkuk bubur di atas kain" width="1200" height="1200" loading="lazy" decoding="async"><figcaption>Warna bening menandakan bubur sudah matang.</figcaption></figure>
<section class="mk-steps"><h2>Urutannya</h2><ol>
    <li><h3>Larutkan</h3><p>Satu sachet, 100 ml air dingin.</p></li>
    <li><h3>Panaskan</h3><p>Api kecil, sekitar 2 menit.</p></li>
    <li><h3>Sajikan</h3><p>Santap selagi hangat.</p></li></ol></section>
<aside class="mk-note"><p>Ingin lebih encer? Tambahkan air sedikit demi sedikit sambil terus diaduk.</p></aside>
<div class="mk-products" data-mk-products="bubur"></div>
<section class="mk-faq"><h2>Pertanyaan</h2>
    <details><summary>Bolehkah memakai susu?</summary><p>Boleh. Pakai susu dingin di awal, lalu panaskan perlahan.</p></details>
    <details><summary>Bisakah disimpan?</summary><p>Bubur paling enak saat baru dibuat.</p></details></section>`;

/** Nothing in here may reach a visitor, except the plain text. */
const hostileHtml = `
<section class="mk-text" onclick="steal()" style="position:fixed">
  <h1>Aman</h1><script>steal()</script><p onmouseover="steal()">Teks <a href="javascript:steal()">satu</a> <a href="//evil.example">dua</a> <a href="https://shopee.co.id/x" target="_blank">tiga</a></p>
  <form action="https://evil.example"><input name="kartu"></form>
  <iframe src="https://evil.example/embed/abcdef"></iframe><img src="x" onerror="steal()"><svg onload="steal()"></svg>
</section>
<div class="mk-products" data-mk-products="syrup"></div>`;

const makePage = (over) => ({
  kind: 'landing', slug: '', brand: 'jenang-gemi', lang: 'id', title: '', summary: '',
  seo: { title: '', description: '', image: '', index: false },
  html: '', products: [], topic: '', author: '', minutes: 0, revision: 1, published_at: PUBLISHED, updated_at: UPDATED,
  ...over
});

export const makeWorld = (base) => {
  const img = (name) => `${base}/api/site/jenang-gemi/media/${name}`;
  const article = (slug, title, summary, image, daysAgo, over = {}) => makePage({
    kind: 'article', slug, title, summary, topic: 'Cara penyajian', author: 'Dapur Jenang Gemi', minutes: 3,
    seo: { title: '', description: '', image: img(image), index: true }, html: articleHtml(img), products: ['bubur'],
    published_at: PUBLISHED - daysAgo * 86400000, ...over
  });
  return {
    pages: [
      makePage({
        slug: 'sarapan-hangat', title: 'Sarapan hangat dalam 2 menit', summary: 'Bubur pati garut per sachet untuk pagi yang padat.',
        seo: { title: 'Sarapan hangat dalam 2 menit | Jenang Gemi', description: 'Bubur pati garut per sachet, siap dalam 2 menit.', image: img('bowls.png'), index: true },
        html: landingHtml(img), products: ['bubur', 'jamu']
      }),
      makePage({ slug: 'sachet-praktis', title: 'Sachet hangat untuk hari yang padat', summary: 'Seduh, aduk, minum.', html: jamuHtml(img), products: ['jamu'] }),
      makePage({ slug: 'tidak-aman', title: 'Aman', html: hostileHtml }),
      makePage({ slug: 'tanpa-hero', title: 'Promo {{title}} Rp$1 "hemat"', summary: 'Halaman tanpa hero.', html: '<section class="mk-text"><p>Hanya teks {{main}}.</p></section>', products: [] }),
      article('cara-membuat-bubur-lembut', 'Cara membuat bubur pati garut yang lembut', 'Tiga hal kecil yang membuat bubur Anda tidak bergerindil.', 'bowl.png', 0),
      article('empat-rasa-jenang-gemi', 'Mengenal empat rasa Jenang Gemi', 'Original, Gula Aren, Vanilla, atau Klepon: mana yang cocok untuk pagi Anda?', 'bowls.png', 4, { topic: 'Produk', minutes: 4 }),
      article('jamu-di-kantor', 'Menyeduh jamu di kantor tanpa ribet', 'Yang Anda butuhkan hanya gelas, sendok, dan air.', 'pour.png', 9, { topic: 'Rutinitas' }),
      article('apa-itu-umbi-garut', 'Apa itu umbi garut?', 'Umbi lama dari kebun Jawa yang kembali ke dapur.', 'box.png', 16, { topic: 'Bahan', author: '' })
    ],
    gone: new Set(['article/artikel-lama']),
    previews: { 'pratinjau-token-1234': makePage({ slug: 'belum-terbit', title: 'Belum terbit', html: jamuHtml(img), products: ['jamu'], revision: 7, published_at: null }) },
    links: {
      k7m2qd: { ok: true, code: 'k7m2qd', brand: 'jenang-gemi', kind: 'marketplace', url: 'https://shopee.co.id/jenanggemi?ref=ig' },
      w4wapp: { ok: true, code: 'w4wapp', brand: 'jenang-gemi', kind: 'whatsapp', url: 'https://wa.me/6285842833973?text=Halo' },
      hangat: { ok: true, code: 'hangat', brand: 'jenang-gemi', kind: 'page', url: 'https://jenanggemi.com/p/sarapan-hangat/?utm_source=instagram#produk' },
      haaman: { ok: true, code: 'haaman', brand: 'jenang-gemi', kind: 'page', url: 'https://www.jenanggemi.com/p/sarapan-hangat/?mk=qqqqqq' },
      zerrap: { ok: true, code: 'zerrap', brand: 'jenang-gemi', kind: 'page', url: 'https://zerofoods.id/p/kopi' },
      badurx: { ok: true, code: 'badurx', brand: 'jenang-gemi', kind: 'url', url: 'http://example.com/tanpa-kunci' },
      badscr: { ok: true, code: 'badscr', brand: 'jenang-gemi', kind: 'url', url: 'javascript:alert(1)' },
      badusr: { ok: true, code: 'badusr', brand: 'jenang-gemi', kind: 'url', url: 'https://jenanggemi.com@evil.example/' }
    }
  };
};

const listItem = (page) => ({
  kind: page.kind, slug: page.slug, brand: page.brand, title: page.title, summary: page.summary, image: page.seo.image, topic: page.topic,
  index: page.seo.index, published_at: page.published_at, updated_at: page.updated_at
});

/**
 * mode: ok, error (500), html404 (a broken deployment), broken (half a JSON), wrong (other brand), huge (150 MB), slow (no answer in time)
 * delay: a good answer that takes this many milliseconds
 */
export const startFakeMarketing = async (port = 0) => {
  const fake = { mode: 'ok', delay: 0, calls: [], events: [], world: null, url: '' };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://fake');
    const path = url.pathname.replace('/api/site/jenang-gemi', '');
    const json = (status, body) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(body)); };
    if (path.startsWith('/media/')) {
      try {
        const file = MEDIA[path.slice('/media/'.length)];
        const bytes = await readFile(new URL(`../Media/${encodeURIComponent(file)}`, import.meta.url));
        response.writeHead(200, { 'Content-Type': file.endsWith('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'max-age=600' });
        response.end(bytes);
      } catch (_) { json(404, { ok: false }); }
      return;
    }
    let body = '';
    for await (const chunk of request) body += chunk;
    fake.calls.push({ method: request.method, path: request.url, type: request.headers['content-type'] || '', origin: request.headers.origin || '', body });

    if (fake.delay) await new Promise((resolve) => setTimeout(resolve, fake.delay));
    if (fake.mode === 'slow') { setTimeout(() => json(200, { ok: true }), 8000).unref(); return; }
    if (fake.mode === 'error') { json(500, { ok: false }); return; }
    if (fake.mode === 'html404') { response.writeHead(404, { 'Content-Type': 'text/html' }); response.end('<h1>Not Found</h1>'); return; }
    if (fake.mode === 'broken') { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('{"ok":true,"page":{"kind"'); return; }
    if (fake.mode === 'huge') { json(200, { ok: true, page: { kind: 'landing', slug: 'sarapan-hangat', brand: 'jenang-gemi', title: 'x', html: 'x'.repeat(150e6) } }); return; }

    if (path === '/collect' && request.method === 'POST') {
      try { fake.events.push(...JSON.parse(body).events); } catch (_) { fake.events.push({ event: 'UNREADABLE', body }); }
      response.writeHead(204).end();
      return;
    }
    const { pages, gone, previews, links } = fake.world;
    const kind = url.searchParams.get('kind');
    if (path === '/page') {
      const slug = url.searchParams.get('slug');
      if (gone.has(`${kind}/${slug}`)) { json(410, { ok: false, gone: true }); return; }
      const page = pages.find((entry) => entry.kind === kind && entry.slug === slug);
      if (!page) json(404, { ok: false });
      else json(200, { ok: true, page: fake.mode === 'wrong' ? { ...page, brand: 'zero' } : page });
    } else if (path === '/pages') {
      json(200, { ok: true, pages: pages.filter((page) => page.kind === kind).sort((a, b) => b.published_at - a.published_at).map(listItem) });
    } else if (path === '/preview') {
      const page = previews[url.searchParams.get('token')];
      json(page ? 200 : 404, page ? { ok: true, page } : { ok: false });
    } else if (path.startsWith('/link/')) {
      const link = links[path.slice('/link/'.length)];
      json(link ? 200 : 404, link || { ok: false });
    } else json(404, { ok: false });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${server.address().port}`;
  fake.restore = () => { fake.mode = 'ok'; fake.delay = 0; fake.calls.length = 0; fake.events.length = 0; fake.world = makeWorld(fake.url); };
  fake.restore();
  fake.close = () => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); };
  return fake;
};
