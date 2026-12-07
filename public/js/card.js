/**
 * Beyond Beauty — the one product card (design system: bb-product-card).
 * Used by the shop and category grid, the home rails, collection pages and Similar styles.
 *
 *   BBCard.html(product, { eager })          -> markup string (needs /js/badges.js, and a .bb ancestor)
 *   BBCard.bind(container, { getList, onAdd }) -> one set of listeners for every card inside container
 *
 * The card shows up to three photos you swipe sideways (dots underneath), the V1 badges, a heart,
 * and a "+" quick add that hands the product to onAdd (the page opens the Quick add sheet).
 * Hearts are kept for this visit only until Saved items ships (Phase 5).
 */
(function (root) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => 'KSh ' + Number(n).toLocaleString('en-KE');
  const PLACEHOLDER = 'https://placehold.co/400x533/e8e4df/6b6560?text=Photo+Coming';
  const saved = new Set();

  const heart = '<svg class="bb-icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>';
  const plus = '<svg class="bb-icon" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';

  function url(p) {
    if (p.url) return p.url;
    const slug = String(p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `/product?id=${p.id}&name=${slug}`;
  }

  // Up to three photos: the card's own list, else the main photo plus the hover photo.
  function photos(p) {
    let list = Array.isArray(p.images) ? p.images.map((i) => i && (i.thumb || i.full)).filter(Boolean) : [];
    if (!list.length) list = [p.image_url, p.hover_image_url].filter(Boolean);
    if (!list.length) list = [PLACEHOLDER];
    return list.slice(0, 3);
  }

  function priceHtml(p) {
    if (!p.price) return '<div class="bb-card-price bb-card-price--ask">Enquire for price</div>';
    const sale = p.original_price && p.original_price > p.price;
    return `<div class="bb-card-price${sale ? ' bb-card-price--sale' : ''}">${fmt(p.price)}${sale ? ` <span class="bb-card-price__was">${fmt(p.original_price)}</span>` : ''}</div>`;
  }

  function html(p, opts) {
    opts = opts || {};
    const st = BBBadges.productState(p);
    const imgs = photos(p);
    const name = esc(p.name);
    const key = encodeURIComponent(p.card_key || p.id);
    const canAdd = !st.unavailable && !!p.price;
    const label = imgs.length > 1 ? `${name}, ${imgs.length} photos` : name;
    const img = (src, i) => `<img src="${esc(src)}" alt="${i === 0 ? name : ''}" width="300" height="400" ${opts.eager && i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} onerror="this.onerror=null;this.src='${PLACEHOLDER}'">`;
    return `<article class="bb-product-card${st.soldOut ? ' bb-product-card--sold-out' : ''}" data-card-key="${key}">
  <div class="bb-product-card__frame">
    <a class="bb-product-card__media bb-product-card__media--swipe" href="${esc(url(p)).replace(/'/g, '%27')}" aria-label="${label}">${imgs.map(img).join('')}</a>
    ${BBBadges.availabilityHtml(p, 'card')}${BBBadges.photoBadgeHtml(p, 'card')}
    <button class="bb-product-card__wish" type="button" data-bb-wish aria-pressed="${saved.has(decodeURIComponent(key))}" aria-label="Save ${name}">${heart}</button>
    ${canAdd ? `<button class="bb-product-card__add" type="button" data-bb-add aria-label="Quick add ${name}"><span>${plus}</span></button>` : ''}
  </div>
  ${imgs.length > 1 ? `<div class="bb-progress" aria-hidden="true">${imgs.map((_, i) => `<span${i === 0 ? ' class="is-active"' : ''}></span>`).join('')}</div>` : '<div class="bb-progress bb-progress--none" aria-hidden="true"></div>'}
  <a class="bb-product-card__name" href="${esc(url(p)).replace(/'/g, '%27')}">${name}</a>
  ${priceHtml(p)}
</article>`;
  }

  function bind(container, opts) {
    opts = opts || {};
    container.addEventListener('click', (e) => {
      const wish = e.target.closest('[data-bb-wish]');
      if (wish) {
        const card = wish.closest('[data-card-key]');
        const key = decodeURIComponent(card.dataset.cardKey);
        const on = !saved.has(key);
        if (on) saved.add(key); else saved.delete(key);
        wish.setAttribute('aria-pressed', String(on));
        if (root.bbTrack) root.bbTrack(on ? 'add_to_wishlist' : 'remove_from_wishlist', { card: key });
        return;
      }
      const add = e.target.closest('[data-bb-add]');
      if (add && typeof opts.onAdd === 'function') {
        const card = add.closest('[data-card-key]');
        const key = decodeURIComponent(card.dataset.cardKey);
        const list = typeof opts.getList === 'function' ? opts.getList() : [];
        const p = list.find((x) => (x.card_key || x.id) === key);
        if (p) opts.onAdd(p, add);
      }
    });
    // Scroll events do not bubble, so listen in the capture phase to move the dots.
    container.addEventListener('scroll', (e) => {
      const t = e.target;
      if (!t.classList || !t.classList.contains('bb-product-card__media--swipe')) return;
      const i = Math.round(t.scrollLeft / Math.max(1, t.clientWidth));
      const dots = t.closest('.bb-product-card').querySelectorAll('.bb-progress span');
      dots.forEach((d, n) => d.classList.toggle('is-active', n === i));
    }, true);
  }

  // Adds a card to a bag array (the line shape every page writes to bb_cart). Returns the array.
  function addToBag(cart, p) {
    const existing = p.sku ? cart.find((i) => i.sku === p.sku) : cart.find((i) => i.id === p.id && !i.sku);
    if (existing) { existing.qty++; return cart; }
    const line = { id: p.id, name: p.name, price: p.price, image_url: p.image_url, qty: 1 };
    if (p.original_price > p.price) line.original_price = p.original_price;
    if (!p.sku && p.style_code) line.code = p.style_code; // shown in the WhatsApp order message
    if (p.sku) { line.sku = p.sku; line.name = p.line_name || ((p.style_name || p.name) + (p.colour ? ` · ${p.colour}` : '')); }
    cart.push(line);
    return cart;
  }

  root.BBCard = { html, bind, url, fmt, esc, saved, addToBag };
})(window);
