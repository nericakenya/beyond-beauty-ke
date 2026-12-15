// Product badges and tags (V1, text only) — the one place the rules and markup live.
// Used by the browser (window.BBBadges) and by the server (require), so cards, gallery,
// Similar styles, collection pages and the bag can't drift apart. Styles: /css/badges.css.
//
// Markup keeps a separate __label element so V2 icons can be added without changing it.
(function (root) {
  // ── RULES ──

  // "Only X Left": exactly 1 left, or 2 or fewer once the product has been on the shop 60+ days.
  const LOW_STOCK_MIN_AGE_DAYS = 60;
  function lowStockAllowed(stock, ageDays) {
    if (stock == null || stock <= 0) return false;
    return stock === 1 || (stock <= 2 && ageDays >= LOW_STOCK_MIN_AGE_DAYS);
  }

  // Today's date in Nairobi (UTC+3) as YYYY-MM-DD.
  function todayNairobi() {
    return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }

  // One-off for the stock added 2026-11-21 to 2026-12-05: where only 1 is left, show
  // "New In" instead of "Only 'X' Left" until 2026-12-19, then "Only 'X' Left".
  const NEW_STOCK = { addedFrom: '2026-11-21', addedTo: '2026-12-05', newInEnds: '2026-12-19' };
  function newStockOneOff(names, stock, listedOn) {
    if (stock !== 1 || !listedOn || listedOn < NEW_STOCK.addedFrom || listedOn > NEW_STOCK.addedTo) return names;
    if (names.includes('Coming Soon') || names.includes('Out of Stock')) return names;
    const name = todayNairobi() < NEW_STOCK.newInEnds ? 'New In' : "Only 'X' Left";
    return [...names.filter(n => n !== 'New In' && n !== "Only 'X' Left"), name];
  }

  // Badges set in Airtable that the site cannot work out itself. Everything else
  // (Sale, Only X Left, Out of Stock) comes from live prices and stock.
  const AIRTABLE_FLAGS = ['Coming Soon', 'New In', 'Selling Fast'];

  // Every badge that applies to a product or colour, before the "max two" display rule.
  // These names are what the /sale and /new filters and the home Low Stock rail read.
  function badgeNames({ flags = [], stock = null, hasPrice = true, onSale = false, ageDays = null, listedOn = null }) {
    if (flags.includes('Coming Soon')) return ['Coming Soon'];
    if (stock != null && stock <= 0 && hasPrice) return ['Out of Stock'];
    const names = [];
    if (onSale) names.push('Sale');
    if (flags.includes('New In')) names.push('New In');
    if (flags.includes('Selling Fast')) names.push('Selling Fast');
    if (lowStockAllowed(stock, ageDays == null ? Infinity : ageDays)) names.push("Only 'X' Left");
    return newStockOneOff(names, stock, listedOn);
  }

  function productState(p) {
    const names = Array.isArray(p.badges) ? p.badges : [];
    const comingSoon = names.includes('Coming Soon') || p.availability_status === 'coming_soon';
    const soldOut = !comingSoon && !!(p.sold_out
      || (p.total_stock_quantity != null && p.total_stock_quantity <= 0 && !!p.price));
    return { names, comingSoon, soldOut, unavailable: soldOut || comingSoon };
  }

  // The badges actually shown: Out of Stock and Coming Soon alone, otherwise at most two.
  // PRIORITY decides which two are picked; DISPLAY is the order they are drawn in (designs).
  const PRIORITY = ['low-stock', 'sale', 'selling-fast', 'new'];
  const DISPLAY  = ['sale', 'low-stock', 'selling-fast', 'new'];

  function availability(p) {
    const s = productState(p);
    if (s.soldOut)    return [{ type: 'out-of-stock', label: 'Out of Stock' }];
    if (s.comingSoon) return [{ type: 'coming-soon', label: 'Coming Soon' }];

    const found = {};
    const qty = p.total_stock_quantity;
    if (s.names.includes("Only 'X' Left") && (qty === 1 || qty === 2)) found['low-stock'] = `Only ${qty} Left`;
    if (p.price && p.original_price > p.price) {
      const pct = Math.round((1 - p.price / p.original_price) * 100);
      if (pct > 0) found.sale = `${pct}% OFF`;
    }
    if (s.names.includes('Selling Fast') && !found['low-stock']) found['selling-fast'] = 'Selling Fast';
    if (s.names.includes('New In')) found.new = 'New In';

    return PRIORITY.filter(t => found[t]).slice(0, 2)
      .sort((a, b) => DISPLAY.indexOf(a) - DISPLAY.indexOf(b))
      .map(type => ({ type, label: found[type] }));
  }

  // ── QUALITY AND CONSTRUCTION ──

  // Order here = order of the tags in Product details.
  const QUALITY = [
    ['Handmade',          'Made by hand by an artisan.'],
    ['100% Leather',      'Outer is genuine leather throughout.'],
    ['100% Suede',        'Outer is genuine suede throughout.'],
    ['Vegan Leather',     'PU leather.'],
    ['Made in Kenya',     'Made locally.'],
    ['Hand-stitched',     'Seams sewn by hand.'],
    ['Water-resistant',   'Wipes clean and survives a drizzle. Not waterproof.'],
    ['Lined interior',    'Fabric lining inside.'],
    ['Adjustable strap',  'Strap length can be changed.'],
    ['18K Gold-plated',   '18-karat gold (75% pure gold) plated over stainless steel.'],
    ['Fits a phone',      'Interior fits a standard phone.'],
    ['Limited edition',   'Small run, will not be restocked.'],
  ];
  const LABELS   = QUALITY.map(q => q[0]);
  const MEANINGS = Object.fromEntries(QUALITY);
  const GOLD = '18K Gold-plated';
  const NOT_BADGES = ['Nickel-free', 'Hypoallergenic']; // product facts for the description, never shown as badges
  const AUTO_FIRST = [GOLD, 'Made in Kenya', 'Handmade', '100% Leather', '100% Suede', 'Vegan Leather'];
  const AUTO_ORDER = [...AUTO_FIRST, ...LABELS.filter(l => !AUTO_FIRST.includes(l))];
  const MATERIALS  = ['100% Leather', '100% Suede', 'Vegan Leather'];

  const rank = (order, label) => { const i = order.indexOf(label); return i === -1 ? order.length : i; };

  function photoChoice(p) {
    const v = (p.photo_badge || '').trim();
    return !v || v === 'Auto' ? null : v;
  }

  // Every fact that applies. A Photo badge picked by hand counts as a fact too.
  // Leather, Suede and Vegan Leather never appear together: if the data says more than
  // one, we can't know which claim is true, so none of the three is shown.
  function qualityTags(p) {
    const set = new Set(Array.isArray(p.quality_tags) ? p.quality_tags : []);
    const picked = photoChoice(p);
    if (picked && picked !== 'None') set.add(picked);
    let tags = [...set].filter(t => t && !NOT_BADGES.includes(t));
    if (tags.filter(t => MATERIALS.includes(t)).length > 1) tags = tags.filter(t => !MATERIALS.includes(t));
    return tags.sort((a, b) => rank(LABELS, a) - rank(LABELS, b));
  }

  // The one fact on the photo (null = none).
  function photoBadge(p) {
    const picked = photoChoice(p);
    if (picked === 'None') return null;
    const tags = qualityTags(p);
    if (tags.includes(GOLD)) return GOLD; // 18K Gold-plated always wins, even over a hand-picked badge
    if (picked && tags.includes(picked)) return picked;
    return tags.slice().sort((a, b) => rank(AUTO_ORDER, a) - rank(AUTO_ORDER, b))[0] || null;
  }

  // Plain sentence-case wording for the bag: "100% leather", "Made in Kenya".
  function qualityLine(p) {
    const label = photoBadge(p);
    if (!label) return '';
    return (label.charAt(0) + label.slice(1).toLowerCase()).replace('kenya', 'Kenya').replace('18k', '18K');
  }

  // ── MARKUP ──

  const esc = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function badgeHtml(b) {
    return `<span class="bb-badge bb-badge--${b.type}" data-badge="${b.type}"><span class="bb-badge__label">${esc(b.label)}</span></span>`;
  }

  // surface: 'card' (stacked) or 'gallery' (side by side)
  function availabilityHtml(p, surface) {
    const list = availability(p);
    if (!list.length) return '';
    const cls = surface === 'gallery' ? 'bb-badges bb-badges--row' : 'bb-badges';
    return `<div class="${cls}">${list.map(badgeHtml).join('')}</div>`;
  }

  function photoBadgeHtml(p, surface) {
    const label = photoBadge(p);
    if (!label) return '';
    const size = surface === 'gallery' ? ' bb-qbadge--lg' : '';
    const title = MEANINGS[label] ? ` title="${esc(MEANINGS[label])}"` : '';
    return `<span class="bb-qbadge bb-qbadge--text${size}"${title}><span class="bb-qbadge__label">${esc(label)}</span></span>`;
  }

  // Buy the Look (V1): full badge on the hero photo, hanger-only chip on the thumbnail. Stone, never white.
  const HANGER = '<svg class="bb-btl__icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 7.5a2 2 0 1 0-2-2"></path><path d="M12 7.5v2.2L3 17.5h18l-9-7.8"></path></svg>';
  // Same file name = same photo (case and spaces ignored). A blank name never matches.
  const photoKey = s => String(s || '').trim().toLowerCase();
  // `lookFilenames` is one file name or a list (a look can have several Look Images)
  function isLookPhoto(img, lookFilenames) {
    const keys = [].concat(lookFilenames || []).map(photoKey).filter(Boolean);
    return !!(img && photoKey(img.filename) && keys.includes(photoKey(img.filename)));
  }
  function lookBadgeHtml() {
    return `<button type="button" class="bb-btl" data-badge="look" aria-label="Buy the Look: see the items in this look">${HANGER}<span class="bb-btl__label">Buy the Look</span></button>`;
  }
  function lookChipHtml() {
    return `<span class="bb-btl-chip" data-badge="look">${HANGER}</span>`;
  }

  // ── CARE GUIDE LINKS (/materials-and-care/) ──
  // A material tag links to that material's section. A product with no material tag is matched from its
  // Materials text (the Shell line when there is one), so jewellery and PU bags still find their section.
  const CARE_PAGE = '/materials-and-care/';
  const CARE_TAG = { '100% Leather': 'leather', '100% Suede': 'suede', 'Vegan Leather': 'pu', [GOLD]: 'jewellery' };

  function careSection(p) {
    const hit = qualityTags(p).find(t => CARE_TAG[t]);
    if (hit) return CARE_TAG[hit];
    const m = String(p.materials || '').toLowerCase();
    if (!m) return null;
    const shell = (m.match(/shell:\s*([^\n]*)/) || [])[1];
    const src = shell !== undefined ? shell : m;
    if (/\b(pu|faux|vegan)\b/.test(src)) return 'pu';
    if (/suede/.test(src)) return 'suede';
    if (/leather/.test(src)) return 'leather';
    if (/stainless steel|316l/.test(m)) return 'jewellery';
    return null;
  }
  const careHref = (section, part) => CARE_PAGE + '#' + section + (part ? '-' + part : '');

  const LINK_ARROW = '<svg class="bb-tag__arrow" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>';

  function tagsHtml(p) {
    const tags = qualityTags(p);
    if (!tags.length) return '';
    return `<ul class="bb-tags">${tags.map(t => {
      const title = MEANINGS[t] ? ` title="${esc(MEANINGS[t])}"` : '';
      const label = `<span class="bb-tag__label">${esc(t)}</span>`;
      return CARE_TAG[t]
        ? `<li class="bb-tag bb-tag--link"><a href="${careHref(CARE_TAG[t])}"${title}>${label}${LINK_ARROW}</a></li>`
        : `<li class="bb-tag"${title}>${label}</li>`;
    }).join('')}</ul>`;
  }

  // ── BAG ──
  // Each bag line carries `live` (stock, price, quality) fetched from the server when the
  // bag or checkout opens. Without it a line shows no badge: nothing is guessed.

  const SOLD_OUT_MESSAGE = 'Sold out since you added it. Remove it to check out.';

  function lineView(item) {
    return item.live ? { ...item.live, price: item.price, original_price: item.original_price } : null;
  }
  function lineSoldOut(item) {
    const v = lineView(item);
    return !!v && productState(v).soldOut;
  }
  function bagBlocked(cart) { return cart.some(lineSoldOut); }
  function payableLines(cart) { return cart.filter(i => !lineSoldOut(i)); }

  function bagPriceHtml(item, fmt) {
    return item.original_price > item.price
      ? `<span class="bb-line-price bb-line-price--sale">${fmt(item.price)}</span> <s class="bb-line-price__was">${fmt(item.original_price)}</s>`
      : fmt(item.price);
  }

  // Under the name and price: Only X Left or Out of Stock only, then one quality text line.
  function bagLineHtml(item) {
    const v = lineView(item);
    if (!v) return '';
    const badge = availability(v).find(b => b.type === 'low-stock' || b.type === 'out-of-stock');
    const quality = qualityLine(v);
    return (badge ? `<div class="bb-line-badge">${badgeHtml(badge)}</div>` : '')
      + (lineSoldOut(item) ? `<p class="bb-line-message">${SOLD_OUT_MESSAGE}</p>` : '')
      + (quality ? `<div class="bb-line-quality">${esc(quality)}</div>` : '');
  }

  // Fetches live data for every bag line and updates it in place. Returns true if anything
  // changed. A line whose request fails keeps what it had.
  async function refreshBag(cart) {
    const items = cart.slice();
    const fresh = await Promise.all(items.map(item =>
      fetch(`/api/products/${encodeURIComponent(item.id)}${item.sku ? `?sku=${encodeURIComponent(item.sku)}` : ''}`)
        .then(r => (r.ok ? r.json() : null)).catch(() => null)
    ));
    let changed = false;
    items.forEach((item, i) => {
      const p = fresh[i];
      if (!p) return;
      const before = JSON.stringify([item.image_url, item.price, item.original_price, item.live]);
      if (p.image_url) item.image_url = p.image_url;
      if (p.line) {
        const { price, original_price, ...live } = p.line;
        if (price) { item.price = price; item.original_price = original_price; }
        item.live = live;
      }
      if (JSON.stringify([item.image_url, item.price, item.original_price, item.live]) !== before) changed = true;
    });
    return changed;
  }

  function setCheckoutBlocked(link, blocked) {
    if (!link) return;
    link.classList.toggle('bb-checkout--blocked', blocked);
    if (blocked) { link.removeAttribute('href'); link.setAttribute('aria-disabled', 'true'); }
    else { link.setAttribute('href', '/checkout'); link.removeAttribute('aria-disabled'); }
  }

  const api = {
    lowStockAllowed, todayNairobi, newStockOneOff, badgeNames, AIRTABLE_FLAGS,
    productState, availability, availabilityHtml,
    QUALITY, qualityTags, photoBadge, qualityLine, photoBadgeHtml, tagsHtml, careSection, careHref,
    isLookPhoto, lookBadgeHtml, lookChipHtml,
    SOLD_OUT_MESSAGE, lineSoldOut, bagBlocked, payableLines, bagPriceHtml, bagLineHtml, refreshBag, setCheckoutBlocked,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BBBadges = api;
})(typeof window !== 'undefined' ? window : this);
