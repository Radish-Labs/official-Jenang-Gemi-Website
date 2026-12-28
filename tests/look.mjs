// To look at the Marketing pages on this computer: node tests/look.mjs
// It uses the stand-in for Marketing with invented pages, and a copy of the website without any setting of the live one.
import { startFakeMarketing } from './fake-marketing.mjs';
import { buildSite, startPhp } from './site.mjs';

const site = await buildSite();
const fake = await startFakeMarketing();
const php = await startPhp(site, { MARKETING_URL: fake.url });
const [token] = Object.keys(fake.world.previews);

for (const path of ['/p/sarapan-hangat/', '/p/sachet-praktis/', `/p/preview/?token=${token}`, '/artikel/', '/artikel/cara-membuat-bubur-lembut/', '/sitemap-pages.xml']) console.log(php.url + path);
console.log('\nStop with Ctrl+C.');

process.once('SIGINT', async () => {
  await php.stop();
  await fake.close();
  await site.remove();
  process.exit(0);
});
