/**
 * Gift card promotion placements: Home tile, shop banner / strip / product item, product page strip, footer link.
 * Words and artwork come from the server's gift card config (lib/gift-cards/config.js), never from layout code.
 * Everything stays out of the page unless the server says gift cards are on (GIFT_CARDS_ENABLED).
 *
 *   BBGiftPromo.config()                  → Promise<config | null>      (null = gift cards off)
 *   BBGiftPromo.plan(total, cols)         → [{ after, type }]            where slots go in a grid of `total` products
 *   BBGiftPromo.html(type, cfg)           → markup for one placement
 *   BBGiftPromo.track(root)               → view (50% visible, once) and click events for placements inside root
 * Works in the browser and in Node (require) for the spacing tests.
 */
(function (root) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // ── Where slots go in the shop grid (SPEC section 6) ─────────────────────────────
  //   • Fewer than 12 results: none. 12 to 34: one.
  //   • First slot after product 6 on a phone (2 columns); rounded up to the end of a row on tablet and desktop.
  //   • Next slot after max(28, ceil(0.33 × total)) more products.
  //   • A banner or strip starts a new row and spans every column; an item takes one cell.
  //   • None within the last 6 products.
  //   • Types in order: banner, item, strip, item, then again.
  // Positions come from the result index only (never from what has loaded), so "Load more" doesn't move them.
  const MIN_RESULTS = 12, ONE_SLOT_BELOW = 35, FIRST_AFTER = 6, GAP = 34, KEEP_CLEAR = 6;
  const ORDER = ['banner', 'item', 'strip', 'item'];

  function place(total, cols, noItemFrom) {
    cols = Math.max(1, cols | 0 || 2);
    if (!(total >= MIN_RESULTS)) return [];
    const gap = GAP;                   // about every second press of Load more (16 products each)
    const last = total - KEEP_CLEAR;
    const slots = [];
    let items = 0;                       // grid cells taken by item slots so far (they shift the rows)
    let after = Math.ceil(FIRST_AFTER / cols) * cols;
    for (let k = 0; ; k++) {
      let type = ORDER[k % ORDER.length];
      if (type === 'item' && k >= noItemFrom) type = 'strip';
      if (type !== 'item') while ((after + items) % cols !== 0) after++; // full-width slots start a new row
      if (after > last) break;
      slots.push({ after, type });
      if (type === 'item') items++;
      if (total < ONE_SLOT_BELOW) break;
      after += gap;
    }
    return slots;
  }

  // A gift card tile takes one grid cell. If the products fill the last row exactly, the tiles must not
  // leave a hole there, so the last tiles become full-width strips until the end is square again.
  function plan(total, cols) {
    cols = Math.max(1, cols | 0 || 2);
    let slots = place(total, cols, Infinity);
    for (let k = slots.length - 1; k >= 0 && total % cols === 0 && slots.filter((s) => s.type === 'item').length % cols; k--) {
      if (slots[k].type === 'item') slots = place(total, cols, k);
    }
    return slots;
  }

  // How many products to show so the last row is full: cards plus gift card tiles must divide by the columns
  function fillRows(count, total, cols, slots) {
    let n = Math.min(count, total);
    const tiles = () => slots.filter((s) => s.type === 'item' && s.after <= n).length;
    while (n < total && (n + tiles()) % cols) n++;
    return n;
  }

  // ── Markup ───────────────────────────────────────────────────────────────────────
  const ARROW = '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><polyline points="9 6 15 12 9 18"/></svg>';
  function html(type, cfg) {
    const link = cfg.promos.link, p = cfg.promos;
    if (type === 'banner') { const b = p.shop_banner;
      return `<a class="bb-gcp bb-gcp--banner" href="${esc(link)}" data-gc-promo="shop_banner" aria-label="${esc(b.name)}"><span class="bb-gcp__art"><img src="${esc(b.image)}" alt="" width="358" height="190" loading="lazy"></span><span class="bb-gcp__copy"><span class="bb-eyebrow">${esc(b.eyebrow)}</span><span class="bb-gcp__title">${esc(b.title)}</span><span class="bb-gcp__text">${esc(b.text)}</span><span class="bb-gcp__cta">${esc(b.cta)} ${ARROW}</span></span></a>`; }
    if (type === 'strip') { const s = p.shop_strip;
      return `<a class="bb-gcp bb-gcp--strip" href="${esc(link)}" data-gc-promo="shop_strip" aria-label="${esc(s.name)}"><img class="bb-gcp__thumb" src="${esc(s.image)}" alt="" width="64" height="64" loading="lazy"><span class="bb-gcp__copy"><span class="bb-gcp__title">${esc(s.title)}</span><span class="bb-gcp__text">${esc(s.text)}</span></span>${ARROW}</a>`; }
    if (type === 'item') { const i = p.shop_item;
      return `<a class="bb-product-card bb-gcp-item" href="${esc(link)}" data-gc-promo="shop_item" aria-label="${esc(i.label)}"><span class="bb-product-card__media"><img src="${esc(i.image)}" alt="" width="300" height="400" loading="lazy"></span><span class="bb-product-card__name">${esc(i.name)}</span><span class="bb-card-price">${esc(i.price)}</span></a>`; }
    if (type === 'product') { const s = p.product_strip;
      return `<a class="bb-gcp bb-gcp--strip bb-gcp--product" href="${esc(link)}" data-gc-promo="product_strip" aria-label="${esc(s.name)}"><img class="bb-gcp__thumb" src="${esc(s.image)}" alt="" width="64" height="64" loading="lazy"><span class="bb-gcp__copy"><span class="bb-gcp__title">${esc(s.title)}</span><span class="bb-gcp__text">${esc(s.text)}</span></span>${ARROW}</a>`; }
    if (type === 'home') { const h = p.home_tile;
      return `<a class="bb-cat bb-cat--gift" href="${esc(link)}" data-gc-promo="home_tile" aria-label="${esc(h.name)}"><span class="bb-cat__photo"><img src="${esc(h.image)}" alt="" width="800" height="300" loading="lazy"></span><span class="bb-cat__label">${esc(h.label)}<span aria-hidden="true">→</span></span></a>`; }
    return '';
  }

  // ── Browser only ─────────────────────────────────────────────────────────────────
  if (typeof document === 'undefined') { root.BBGiftPromoPlan = { plan, fillRows }; return; }
  if (root.BBGiftPromo) return;          // loaded twice (page and footer): keep one set of listeners

  const KEY = 'bb_gc_cfg';
  let cfgPromise = null;
  function config() {
    if (cfgPromise) return cfgPromise;
    // One lookup per tab per 10 minutes, remembered either way, so a page with gift cards off asks once, not every page
    try { const c = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (c && Date.now() - c.at < 600000) return (cfgPromise = Promise.resolve(c.cfg)); } catch (e) {}
    cfgPromise = fetch('/api/gift-cards/config').then((r) => (r.ok ? r.json() : null)).then((c) => (c && c.promos ? c : null)).catch(() => null)
      .then((c) => { try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), cfg: c })); } catch (e) {} return c; });
    return cfgPromise;
  }

  const seen = new Set();
  let io = null;
  function track(scope) {
    if (!root.bbTrack) return;
    const pageType = (() => { const p = location.pathname; return p === '/' ? 'home' : p.startsWith('/product') ? 'product' : 'shop'; })();
    const els = (scope || document).querySelectorAll('[data-gc-promo]');
    if (!('IntersectionObserver' in root)) return;
    io = io || new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target, placement = el.dataset.gcPromo;
      if (el.dataset.gcSeen) return;
      el.dataset.gcSeen = '1'; io.unobserve(el);
      root.bbTrack('gift_card_promo_view', { placement, page_type: pageType });
    }), { threshold: 0.5 });
    els.forEach((el) => { if (!el.dataset.gcSeen && !seen.has(el)) { seen.add(el); io.observe(el); } });
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('[data-gc-promo]');
    if (a && root.bbTrack) root.bbTrack('gift_card_promo_click', { placement: a.dataset.gcPromo, page_type: location.pathname === '/' ? 'home' : location.pathname.startsWith('/product') ? 'product' : 'shop' });
  });

  // Footer link, on every page that has the footer: "Gift cards" in the Shop column
  config().then((cfg) => {
    if (!cfg) return;
    const ul = document.querySelector('#bbFooter .bb-footer__links');
    if (ul && !ul.querySelector('[href="/gift-cards"]')) ul.insertAdjacentHTML('beforeend', '<li><a href="/gift-cards">Gift cards</a></li>');
  });

  root.BBGiftPromo = { config, plan, fillRows, html, track };
})(typeof window !== 'undefined' ? window : module.exports);
if (typeof module !== 'undefined' && module.exports && typeof window === 'undefined') module.exports = module.exports.BBGiftPromoPlan;
