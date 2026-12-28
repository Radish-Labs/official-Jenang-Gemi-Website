// Articles use the menu, the cart and the checkout of the main website. This file only puts the product cards in.
import { mountMarketingProducts } from './marketing-products.js';

document.addEventListener('DOMContentLoaded', () => {
  mountMarketingProducts({
    buttonLabel: 'Tambah ke Keranjang',
    onBuy: (_button, getChoice) => {
      const choice = getChoice();
      window.addQuizRecommendationToCart?.({
        name: choice.label,
        flavor: choice.flavor,
        qtyLabel: `${choice.packageLabel}s`,
        price: Number(choice.packagePrice),
        ...(choice.catalogItem ? { itemKey: choice.catalogItem.item_key, sku: choice.catalogItem.sku } : {})
      });
    }
  });
});
