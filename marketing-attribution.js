// Which campaign link brought this visitor, and a few anonymous counts for Marketing.
//
// The rule: the last campaign link that somebody clicked in the 30 days before the order gets the credit.
// Coming back directly, through a search or through a link without campaign fields changes nothing.
// Nothing personal is stored or sent. See docs/MARKETING-INTEGRATION.md.
//
// Import this file without a ?v= everywhere. Two addresses would load it twice, and the second copy
// would not know what the first one was told.

const TOUCH_KEY = 'mk_attribution_v1';
const VISIT_KEY = 'mk_visit_v1';
const CREDIT_MS = 30 * 24 * 60 * 60 * 1000;
const CLOCK_SLACK_MS = 24 * 60 * 60 * 1000;
const BRAND = 'jenang-gemi';
const LINK_CODE = /^[a-hjkmnp-z2-9]{6}$/;
const ONCE_PER_VISIT = ['visit', 'product', 'cart'];

// Some mail tools put an address or a phone number in a utm field. Those are dropped as a whole.
const LOOKS_PERSONAL = /@|%40|^(?:\+?62|0)8\d{7,11}$/i;

const cleanText = (value) => {
  // Cut between characters: half an emoji at the end would make the whole order unreadable for the server.
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f<>"'`\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[\ud800-\udbff]$/, '');
  return LOOKS_PERSONAL.test(text) ? '' : text;
};

const cleanCode = (value) => {
  const code = String(value ?? '').trim().toLowerCase();
  return LINK_CODE.test(code) ? code : '';
};

const cleanTouch = (value) => {
  if (!value || typeof value !== 'object') return null;
  const at = Number(value.at);
  if (!Number.isFinite(at) || at <= 0 || at > Date.now() + CLOCK_SLACK_MS) return null;
  const touch = {
    link: cleanCode(value.link),
    campaign: cleanText(value.campaign),
    source: cleanText(value.source),
    medium: cleanText(value.medium),
    content: cleanText(value.content),
    term: cleanText(value.term),
    landing: cleanText(value.landing),
    referrer: cleanText(value.referrer),
    at: Math.round(at)
  };
  return touch.link || touch.campaign ? touch : null;
};

// For browsers that refuse storage: the page itself still remembers, so an order on this page keeps its link.
let remembered = null;

const readStore = (store, key) => {
  try {
    return JSON.parse(window[store].getItem(key) || 'null');
  } catch (_) {
    return null;
  }
};

const writeStore = (store, key, value) => {
  try {
    window[store].setItem(key, JSON.stringify(value));
    return true;
  } catch (_) {
    return false;
  }
};

const readAttribution = () => {
  const stored = readStore('localStorage', TOUCH_KEY) || remembered;
  const last = cleanTouch(stored?.last);
  if (!last || Date.now() - last.at > CREDIT_MS) return null;
  return { last, first: cleanTouch(stored.first) || last };
};

const referrerHost = () => {
  try {
    const host = new URL(document.referrer).hostname.toLowerCase();
    return host === window.location.hostname.toLowerCase() ? '' : host;
  } catch (_) {
    return '';
  }
};

const randomId = () => (window.crypto?.randomUUID
  ? window.crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);

const linkId = (touch) => `${touch.link}|${touch.campaign}`;

let openVisit = null;

// One visit is one browser tab. It remembers its campaign links, and the landing page or article that was opened last.
const currentVisit = () => {
  const stored = readStore('sessionStorage', VISIT_KEY) || openVisit;
  openVisit = typeof stored?.mark === 'string' && Array.isArray(stored.sent) && Array.isArray(stored.links)
    ? stored
    : { mark: randomId(), page: '', sent: [], links: [] };
  return openVisit;
};

// Reloading a page, or going back to it, is not another click on its campaign link.
const isReplay = (touch, visit) => {
  const type = window.performance?.getEntriesByType?.('navigation')[0]?.type;
  return (type === 'reload' || type === 'back_forward') && visit.links.includes(linkId(touch));
};

/** Call this when a page opens, before analytics starts. */
export const captureAttribution = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    const touch = cleanTouch({
      link: params.get('mk'),
      campaign: params.get('utm_campaign'),
      source: params.get('utm_source'),
      medium: params.get('utm_medium'),
      content: params.get('utm_content'),
      term: params.get('utm_term'),
      landing: window.location.pathname,
      referrer: referrerHost(),
      at: Date.now()
    });
    if (!touch) return;
    const visit = currentVisit();
    if (isReplay(touch, visit)) return;
    remembered = { last: touch, first: readAttribution()?.first || touch };
    writeStore('localStorage', TOUCH_KEY, remembered);
    // Another campaign link in the same tab starts a new visit.
    if (visit.links[visit.links.length - 1] !== linkId(touch)) {
      openVisit = { mark: randomId(), page: '', sent: [], links: [...visit.links, linkId(touch)].slice(-20) };
      writeStore('sessionStorage', VISIT_KEY, openVisit);
    }
  } catch (_) {
    // A visitor must never notice a problem here.
  }
};

/**
 * The `attribution` field of an order, or null when there is nothing to say.
 * An order must look exactly as before while Marketing is switched off. Links with a code exist only since Marketing runs.
 * Older advertisements have only utm fields, so they wait until this page knows that Marketing is on.
 */
export const orderAttribution = () => {
  try {
    const stored = readAttribution();
    if (!stored || !(stored.last.link || stored.first.link || collectorUrl)) return null;
    return { ...stored.last, first_link: stored.first.link, first_at: stored.first.at };
  } catch (_) {
    return null;
  }
};

/** For the analytics of pages without a fixed source: what the link says, else the website that sent the visitor. */
export const visitSource = () => {
  const params = new URLSearchParams(window.location.search);
  const named = cleanText(params.get('utm_source')).toLowerCase();
  if (named) return named;
  if (!document.referrer) return 'direct';
  const host = referrerHost();
  if (!host) return 'internal';
  return ['google', 'instagram', 'facebook', 'tiktok', 'youtube'].find((name) => host.includes(`${name}.`)) || host;
};

// ---- Counts for Marketing ----
// Without an address nothing is ever sent. The address comes from a page that PHP rendered, or with the
// answer of /analytics.php or /mk/site.json. All of them only give it while MARKETING_URL is set on the server.

let collectorUrl = '';
let waiting = [];

const marketingPage = () => document.body?.dataset.marketingPage || '';
const isPreview = () => document.body?.dataset.marketingPreview === '1';

const send = (event) => {
  const visit = currentVisit();
  if (ONCE_PER_VISIT.includes(event)) {
    if (visit.sent.includes(event)) return;
    visit.sent.push(event);
  }
  // Without storage nobody could tell a second page from a second visit, so nothing is counted.
  if (!writeStore('sessionStorage', VISIT_KEY, visit)) return;
  // A visit belongs to the page where it starts, everything after it to the landing page or article that brought the customer.
  const page = event === 'visit' ? marketingPage() : visit.page;
  const body = JSON.stringify({ events: [{ event, link: readAttribution()?.last.link || '', page, brand: BRAND, mark: visit.mark }] });
  if (navigator.sendBeacon?.(collectorUrl, body)) return;
  fetch(collectorUrl, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, body }).catch(() => {});
};

/** Counts visit, product, cart, checkout or handoff. Never throws and never waits. */
export const reportMarketing = (event) => {
  try {
    if (isPreview()) return;
    if (collectorUrl) send(event);
    else waiting.push(event);
  } catch (_) {}
};

export const setMarketingCollector = (address) => {
  try {
    if (!address || collectorUrl) return;
    const url = new URL(address);
    const isLocal = ['127.0.0.1', 'localhost'].includes(url.hostname);
    if (url.protocol !== 'https:' && !isLocal) return;
    collectorUrl = url.href;
    const events = waiting;
    waiting = [];
    events.forEach(reportMarketing);
  } catch (_) {}
};

/** Give this the answer of /analytics.php. */
export const readMarketingCollector = (response) => {
  setMarketingCollector(response?.headers?.get('X-Marketing-Collect'));
};

// An order with only utm fields has to know that Marketing is on (see orderAttribution). Ad blockers stop
// /analytics.php and it can be slow, so for such a visitor this website is asked for the address itself too.
const askForCollector = () => {
  const stored = readAttribution();
  if (collectorUrl || isPreview() || !stored || stored.last.link || stored.first.link) return;
  fetch('/mk/site.json', { headers: { Accept: 'application/json' }, credentials: 'omit', priority: 'low' })
    .then((response) => (response.ok ? response.json() : {}))
    .then((site) => setMarketingCollector(site.collect))
    .catch(() => {});
};

/** Call this right after captureAttribution. */
export const startMarketingVisit = () => {
  try {
    if (marketingPage() && !isPreview()) {
      const visit = currentVisit();
      visit.page = marketingPage();
      writeStore('sessionStorage', VISIT_KEY, visit);
    }
    setMarketingCollector(document.body?.dataset.marketingCollect);
    reportMarketing('visit');
    askForCollector();
  } catch (_) {}
};
