// The product cards on landing pages and articles that come from Marketing.
// Marketing only says where they go and which product: <div class="mk-products" data-mk-products="bubur,jamu">.
// Names, pictures, prices and stock are this website's own.
import { loadJenangGemiCatalog, matchJenangGemiCatalogItem } from './website-commerce.js?v=3';
import { reportMarketing } from './marketing-attribution.js';

// The same flavours and packs as on bubur.html and jamu.html. The prices are only shown while the live catalog
// has not answered, as on those pages.
const PACKS = [
  { label: '15 Sachet', price: 120000 },
  { label: '30 Sachet', price: 199000 },
  { label: '60 Sachet', price: 398000 }
];

const PRODUCTS = {
  bubur: {
    label: 'Jenang Gemi Bubur',
    eyebrow: 'Format hangat',
    text: 'Bubur pati umbi garut yang lembut. Cukup dimasak sekitar 2 menit dengan air.',
    image: new URL('./Media/Reseller Jenang Gemi Images (3).png', import.meta.url).href,
    flavors: ['Original', 'Gula Aren', 'Vanilla', 'Klepon']
  },
  jamu: {
    label: 'Jenang Gemi Jamu',
    eyebrow: 'Format praktis',
    text: 'Pati umbi garut, kunyit, dan psyllium husk. Cukup diseduh dengan air, lalu diaduk.',
    image: new URL('./Media/Reseller Jenang Gemi Images (4).png', import.meta.url).href,
    flavors: ['Gula Aren']
  }
};

// Marketing can put its own heading above the products. It is a text block of its own, right before them.
const hasOwnHeading = (place) => {
  const before = place.previousElementSibling;
  return Boolean(before?.matches('.mk-text')) && before.children.length <= 2 && before.firstElementChild?.tagName === 'H2';
};

const formatIdr = (value) => `Rp ${Number(value).toLocaleString('id-ID')}`;

const priceMarkup = ({ price, before }) => (
  `${before > price ? `<span class="price-compare">${formatIdr(before)}</span>` : ''}<span class="price-current">${formatIdr(price)}</span>`
);

const cardMarkup = (key, buttonLabel) => {
  const product = PRODUCTS[key];
  return `
    <article class="mk-product" data-mk-product="${key}">
      <div class="mk-product-visual"><img src="${product.image}" alt="Kemasan ${product.label}" width="1080" height="1080" loading="lazy"></div>
      <div class="mk-product-info">
        <span class="mk-product-kicker">${product.eyebrow}</span>
        <h3>${product.label}</h3>
        <p>${product.text}</p>
        <div class="mk-product-choice" role="group" aria-label="Pilih varian rasa ${product.label}">
          <span class="mk-product-label">Pilih varian rasa</span>
          <div class="mk-product-flavors">
            ${product.flavors.map((flavor) => `<button class="opt-chip" type="button" data-mk-flavor="${flavor}">${flavor}</button>`).join('')}
          </div>
        </div>
        <div class="mk-product-choice" role="group" aria-label="Pilih paket ${product.label}">
          <span class="mk-product-label">Pilih paket sachet</span>
          <div class="mk-product-packs">
            ${PACKS.map((pack) => `<button class="pack-row" type="button" data-mk-pack="${pack.label}"><span>${pack.label}</span><span class="pack-val"></span></button>`).join('')}
          </div>
        </div>
        <div class="mk-product-buy">
          <strong class="mk-product-price" data-mk-price aria-live="polite"></strong>
          <button class="btn btn-primary" type="button" data-mk-order data-cta-location="product-card">${buttonLabel}</button>
        </div>
        <p class="mk-product-status" data-mk-status role="status"></p>
      </div>
    </article>
  `;
};

/**
 * Fills every product placeholder on the page.
 * onBuy(button, getChoice) starts this website's own order flow; getChoice() gives the choice at that moment.
 */
export const mountMarketingProducts = ({ buttonLabel, heading = '', onBuy, onChange = () => {}, onJump = () => {} }) => {
  const places = [...document.querySelectorAll('[data-mk-products]')]
    .map((place) => ({ place, keys: [...new Set(place.dataset.mkProducts.split(',').map((key) => key.trim()))].filter((key) => PRODUCTS[key]) }));
  const isPreview = document.body.dataset.marketingPreview === '1';
  let catalog = [];

  const mountCard = (card) => {
    const key = card.dataset.mkProduct;
    const product = PRODUCTS[key];
    const flavorButtons = [...card.querySelectorAll('[data-mk-flavor]')];
    const packButtons = [...card.querySelectorAll('[data-mk-pack]')];
    const orderButton = card.querySelector('[data-mk-order]');
    const status = card.querySelector('[data-mk-status]');
    const choice = { flavor: product.flavors[0], pack: PACKS[0].label };

    const findItem = (flavor, pack) => matchJenangGemiCatalogItem(
      catalog,
      { name: product.label, flavor, qtyLabel: pack },
      { requireWebsitePrice: false }
    );
    const canOrder = (flavor, pack) => catalog.length === 0 || Boolean(findItem(flavor, pack));
    const readPrice = (pack) => {
      const item = findItem(choice.flavor, pack);
      const live = Number(item?.sale_price || item?.site_price || 0);
      return live > 0
        ? { price: live, before: Number(item.price || 0) }
        : { price: PACKS.find((entry) => entry.label === pack).price, before: 0 };
    };

    const sync = () => {
      flavorButtons.forEach((button) => {
        const isActive = button.dataset.mkFlavor === choice.flavor;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
        button.disabled = !PACKS.some((pack) => canOrder(button.dataset.mkFlavor, pack.label));
      });
      packButtons.forEach((button) => {
        const isActive = button.dataset.mkPack === choice.pack;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
        button.disabled = !canOrder(choice.flavor, button.dataset.mkPack);
        button.classList.toggle('is-unavailable', button.disabled);
        button.querySelector('.pack-val').innerHTML = priceMarkup(readPrice(button.dataset.mkPack));
      });
      card.querySelector('[data-mk-price]').innerHTML = priceMarkup(readPrice(choice.pack));
      orderButton.disabled = !canOrder(choice.flavor, choice.pack);
      orderButton.textContent = orderButton.disabled ? 'Stok habis' : buttonLabel;
    };

    // The first choice may be sold out. Then start with the first one that is not.
    const startWithStock = () => {
      if (canOrder(choice.flavor, choice.pack)) return;
      const flavor = [choice.flavor, ...product.flavors].find((name) => PACKS.some((pack) => canOrder(name, pack.label)));
      if (!flavor) return;
      choice.flavor = flavor;
      choice.pack = PACKS.find((pack) => canOrder(flavor, pack.label)).label;
    };

    const getChoice = () => ({
      product: key,
      label: product.label,
      flavor: choice.flavor,
      packageLabel: choice.pack,
      packagePrice: String(readPrice(choice.pack).price),
      catalogItem: findItem(choice.flavor, choice.pack)
    });

    flavorButtons.forEach((button) => button.addEventListener('click', () => {
      choice.flavor = button.dataset.mkFlavor;
      if (!canOrder(choice.flavor, choice.pack)) choice.pack = PACKS.find((pack) => canOrder(choice.flavor, pack.label))?.label || choice.pack;
      sync();
      onChange('flavor_select', getChoice());
    }));
    packButtons.forEach((button) => button.addEventListener('click', () => {
      choice.pack = button.dataset.mkPack;
      sync();
      onChange('package_select', getChoice());
    }));
    orderButton.addEventListener('click', () => {
      if (isPreview) {
        status.textContent = 'Ini pratinjau. Tombol ini belum mengirim pesanan.';
        return;
      }
      onBuy(orderButton, getChoice);
    });

    sync();
    return () => { startWithStock(); sync(); };
  };

  const refreshers = [];
  let needsHeading = Boolean(heading);
  places.forEach(({ place, keys }) => {
    place.innerHTML = keys.map((key) => cardMarkup(key, buttonLabel)).join('');
    if (keys.length === 0) return;
    place.classList.add(keys.length === 1 ? 'is-single' : 'is-pair');
    if (needsHeading && !hasOwnHeading(place)) place.insertAdjacentHTML('afterbegin', heading);
    needsHeading = false;
    place.querySelectorAll('[data-mk-product]').forEach((card) => refreshers.push(mountCard(card)));
  });

  document.querySelectorAll('[data-mk-buy]').forEach((link) => {
    link.addEventListener('click', (event) => {
      const card = document.querySelector(`[data-mk-product="${CSS.escape(link.dataset.mkBuy)}"]`) || document.querySelector('[data-mk-product]');
      if (!card) return;
      event.preventDefault();
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      card.querySelector('[data-mk-flavor]')?.focus({ preventScroll: true });
      onJump(link.dataset.mkBuy);
    });
  });

  // Going on through /go/ is counted there. A button that leads straight to a marketplace or to WhatsApp is counted here.
  document.querySelectorAll('[data-mk-handoff]').forEach((link) => {
    link.addEventListener('click', () => {
      if (link.hostname !== window.location.hostname) reportMarketing('handoff');
    });
  });

  if (refreshers.length === 0) return;

  loadJenangGemiCatalog()
    .then((items) => {
      catalog = items;
      refreshers.forEach((refresh) => refresh());
    })
    .catch(() => {
      // As on the product pages: keep the usual prices and let the visitor order through WhatsApp.
    });

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      reportMarketing('product');
    }, { threshold: 0.25 });
    document.querySelectorAll('[data-mk-product]').forEach((card) => observer.observe(card));
  }
};
