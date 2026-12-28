// Helpers for the tests: builds the website into a temporary folder and starts PHP there.
// Nothing is written into the repository, and no private setting is copied.
import { spawn } from 'node:child_process';
import { copyFile, cp, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const PHONE = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

/** The same layout as the real server: public_html, and next to it the setting and the copies. */
export const buildSite = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'jenang-gemi-test-'));
  const web = join(folder, 'public_html');
  // publicDir is off, because public/ also holds settings of the live website. Only the files under test are copied.
  await build({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), publicDir: false, logLevel: 'error', build: { outDir: web, emptyOutDir: true } });
  await cp(join(ROOT, 'public/marketing'), join(web, 'marketing'), { recursive: true });
  for (const file of ['marketing.php', 'analytics.php', 'analytics-bootstrap.php']) await copyFile(join(ROOT, 'public', file), join(web, file));
  return { folder, web, cache: join(folder, '.marketing-cache'), remove: () => rm(folder, { recursive: true, force: true }) };
};

/** Writes marketing-config.php next to the web root. null removes it. */
export const writeSetting = async (site, content) => {
  const file = join(site.folder, 'marketing-config.php');
  if (content === null) await rm(file, { force: true });
  else await writeFile(file, content);
};

export const startPhp = async (site, env = {}) => {
  const port = await freePort();
  // A clean environment, so that no setting of this computer changes the result. A web host does not give PHP more memory than this.
  const php = spawn('php', ['-d', 'memory_limit=128M', '-d', 'display_errors=0', '-d', `error_log=${join(site.folder, 'php-error.log')}`, '-S', `127.0.0.1:${port}`, '-t', site.web, join(ROOT, 'tests/router.php')], {
    env: { PATH: process.env.PATH, ...env },
    stdio: 'ignore'
  });
  const url = `http://127.0.0.1:${port}`;
  for (let tries = 0; tries < 100; tries += 1) {
    try { await fetch(`${url}/robots-not-there.txt`); break; } catch (_) { await wait(50); }
  }
  return {
    url,
    get: async (path, options = {}) => {
      const started = Date.now();
      const response = await fetch(url + path, { redirect: 'manual', ...options, headers: { 'User-Agent': PHONE, ...options.headers } });
      return { status: response.status, headers: response.headers, location: response.headers.get('location'), body: await response.text(), ms: Date.now() - started };
    },
    stop: () => new Promise((resolve) => { php.once('exit', resolve); php.kill(); })
  };
};

/** Makes the copies older instead of waiting. */
export const letTimePass = async (site, seconds) => {
  for (const name of await readdir(site.cache).catch(() => [])) {
    const file = join(site.cache, name);
    if (name.endsWith('.json')) {
      const copy = JSON.parse(await readFile(file, 'utf8'));
      await writeFile(file, JSON.stringify({ ...copy, at: copy.at - seconds, check: copy.check - seconds }));
    } else {
      const time = (await stat(file)).mtimeMs / 1000 - seconds;
      await utimes(file, time, time);
    }
  }
};

export const readCopies = async (site) => {
  const names = await readdir(site.cache).catch(() => []);
  return (await Promise.all(names.map((name) => readFile(join(site.cache, name), 'utf8')))).join('\n');
};

/** Waits for something that arrives a moment after the answer, like a count. */
export const until = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = check();
    if (value) return value;
    await wait(25);
  }
  return check();
};
