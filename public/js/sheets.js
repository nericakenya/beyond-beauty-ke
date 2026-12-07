/**
 * Beyond Beauty — browse sheets: Filter & sort, Quick add, and the Added-to-bag view.
 * Bottom sheets on phones, centred sheets on tablets, pop-ups on web (components.css does the sizing).
 * Needs /js/dialog.js, /js/card.js and the .bb styles. The page keeps its own bag; it passes callbacks.
 *
 *   BBSheets.openFilter({ state, categories, styles, count(state), apply(state), opener, focusSort })
 *   BBSheets.openQuickAdd({ product, list, add(lineProduct), subtotal(), viewBag(), addons(product) })
 */
(function (root) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => 'KSh ' + Number(n).toLocaleString('en-KE');
  const close = '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>';
  const tick = '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"><polyline points="4 12 10 18 20 6"/></svg>';

  let layer = null, handle = null;

  function ensureLayer() {
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'bb bb-layer';
      layer.hidden = true;
      document.body.appendChild(layer);
    }
    return layer;
  }
  function show(sheetHtml, opts) {
    opts = opts || {};
    const l = ensureLayer();
    l.innerHTML = '<div class="bb-scrim" data-dialog-close></div>' + sheetHtml;
    if (handle) handle.close({ restoreFocus: false });
    handle = BBDialog.open(l, { dialog: l.querySelector('.bb-sheet'), opener: opts.opener, onClose() { handle = null; if (opts.onClose) opts.onClose(); } });
    return l.querySelector('.bb-sheet');
  }
  const closeSheet = () => { if (handle) handle.close(); };

  // ══ Filter & sort ═════════════════════════════════════════════════════
  const SORTS = [['featured', 'Featured'], ['newest', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']];
  const PRICES = [['lt2000', 'Under KSh 2,000'], ['2to5', 'KSh 2,000 – 5,000'], ['gt5', 'Over KSh 5,000']];

  const clone = (s) => ({ sort: s.sort, cats: [...s.cats], price: [...s.price], inStock: !!s.inStock, onSale: !!s.onSale, styles: [...s.styles] });
  const isClear = (s) => !s.cats.length && !s.price.length && !s.inStock && !s.onSale && !s.styles.length && s.sort === 'featured';

  function openFilter(cfg) {
    const st = clone(cfg.state);
    const pill = (group, value, label) => `<button class="bb-pill" type="button" data-group="${group}" data-value="${esc(value)}" aria-pressed="${st[group].includes(value)}" style="padding:0 16px">${esc(label)}</button>`;
    const html = `
<div class="bb-sheet" role="dialog" aria-modal="true" aria-labelledby="bbFilterTitle" style="height:auto">
  <div class="bb-sheet__handle" aria-hidden="true"></div>
  <div class="bb-sheet__head"><h2 class="bb-sheet__title bb-sheet__title--serif" id="bbFilterTitle">Filter &amp; Sort</h2><button class="bb-icon-btn" type="button" data-dialog-close aria-label="Close">${close}</button></div>
  <div class="bb-sheet__body">
    <div class="bb-filter__group" role="radiogroup" aria-label="Sort by"><div class="bb-filter__label" id="bbSortLabel">Sort by</div>
      ${SORTS.map(([v, l]) => `<label class="bb-filter__radio"><input type="radio" name="bbSort" value="${v}"${st.sort === v ? ' checked' : ''}>${l}${v === 'featured' ? ' <span class="meta" style="color:var(--ink-muted)">(default)</span>' : ''}</label>`).join('')}
    </div>
    ${cfg.categories && cfg.categories.length > 1 ? `<div class="bb-filter__group"><div class="bb-filter__label">Category</div><div class="bb-filter__pills">${cfg.categories.map((c) => pill('cats', c.slug, c.name)).join('')}</div></div>` : ''}
    ${cfg.styles && cfg.styles.length ? `<div class="bb-filter__group"><div class="bb-filter__label">Style</div><div class="bb-filter__pills">${cfg.styles.map((s) => pill('styles', s.slug, s.name)).join('')}</div></div>` : ''}
    <div class="bb-filter__group"><div class="bb-filter__label">Price</div><div class="bb-filter__pills">${PRICES.map(([v, l]) => pill('price', v, l)).join('')}</div></div>
    <div class="bb-filter__switches">
      <label class="bb-filter__switch">In stock only<input class="bb-look__check" type="checkbox" data-flag="inStock"${st.inStock ? ' checked' : ''}></label>
      <label class="bb-filter__switch">On sale<input class="bb-look__check" type="checkbox" data-flag="onSale"${st.onSale ? ' checked' : ''}></label>
    </div>
  </div>
  <div class="bb-sheet__foot bb-sheet__foot--row">
    <button class="bb-button bb-button--outline" type="button" data-clear>Clear all</button>
    <button class="bb-button bb-button--primary bb-button--block" type="button" data-apply></button>
  </div>
</div>`;
    const sheet = show(html, { opener: cfg.opener });
    const apply = sheet.querySelector('[data-apply]'), clear = sheet.querySelector('[data-clear]');

    function refresh() {
      const n = cfg.count(st);
      apply.textContent = n === 0 ? 'No results' : `Show ${n} result${n === 1 ? '' : 's'}`;
      apply.disabled = n === 0;
      apply.setAttribute('aria-disabled', String(n === 0));
      clear.disabled = isClear(st);
    }
    sheet.addEventListener('change', (e) => {
      const t = e.target;
      if (t.name === 'bbSort') st.sort = t.value;
      else if (t.dataset.flag) st[t.dataset.flag] = t.checked;
      refresh();
    });
    sheet.addEventListener('click', (e) => {
      const b = e.target.closest('[data-group]');
      if (!b) return;
      const arr = st[b.dataset.group], v = b.dataset.value, i = arr.indexOf(v);
      if (i >= 0) arr.splice(i, 1); else arr.push(v);
      b.setAttribute('aria-pressed', String(i < 0));
      refresh();
    });
    clear.addEventListener('click', () => {
      Object.assign(st, { sort: 'featured', cats: [], price: [], inStock: false, onSale: false, styles: [] });
      sheet.querySelectorAll('[data-group]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      sheet.querySelectorAll('[data-flag]').forEach((c) => { c.checked = false; });
      const r = sheet.querySelector('input[name="bbSort"][value="featured"]'); if (r) r.checked = true;
      refresh();
    });
    apply.addEventListener('click', () => { closeSheet(); cfg.apply(clone(st)); });
    refresh();
    if (cfg.focusSort) { const r = sheet.querySelector('input[name="bbSort"]:checked'); if (r) r.focus(); }
  }

  // ══ Quick add ═════════════════════════════════════════════════════════
  const sizeLabel = (v) => (v.length != null && v.size == null ? `${v.length}"` : v.size != null ? (/^size/i.test(String(v.size)) ? v.size : 'Size ' + v.size) : '');

  function openQuickAdd(cfg) {
    let card = cfg.product;
    let variants = null;      // loaded lazily for the selected colour
    let size = null;          // chosen variant
    let busy = false;
    const siblings = (cfg.list || []).filter((c) => card.style_key && c.style_key === card.style_key);
    const hasColours = siblings.length > 1;

    const sheet = show('<div class="bb-sheet" role="dialog" aria-modal="true" aria-labelledby="bbQuickTitle"></div>', { opener: cfg.opener });
    const body = () => sheet;

    async function loadVariants() {
      variants = null; size = null;
      render();
      if (!(card.has_variants || (card.colour && card.card_key !== card.id && !card.sku))) { variants = []; render(); return; }
      try {
        const r = await fetch(`/api/products/${card.id}/variants`);
        const all = r.ok ? await r.json() : [];
        const mine = all.filter((v) => v.active !== false && (!card.colour || !v.colour || String(v.colour).toLowerCase() === String(card.colour).toLowerCase()));
        const sized = mine.filter((v) => v.size != null || v.length != null);
        variants = sized.length > 1 || (sized.length === 1 && card.has_variants && mine.length > 1) ? sized : [];
      } catch (e) { variants = []; }
      render();
    }

    function currentPrice() { return size ? (size.price_override != null ? size.price_override : card.price) : card.price; }
    function currentWas() { return size ? (size.original_price != null ? size.original_price : card.original_price) : card.original_price; }

    function render(state) {
      const needSize = variants && variants.length > 0;
      const price = currentPrice(), was = currentWas();
      const sale = was && was > price;
      const img = (card.images && card.images[0] && (card.images[0].thumb || card.images[0].full)) || card.image_url || '';
      const soldOut = BBBadges.productState(card).unavailable;
      let main = `
  <div class="bb-sheet__handle" aria-hidden="true"></div>
  <div class="bb-sheet__head"><h2 class="bb-sheet__title bb-sheet__title--serif" id="bbQuickTitle">Quick Add</h2><button class="bb-icon-btn" type="button" data-dialog-close aria-label="Close">${close}</button></div>
  <div class="bb-sheet__body">
    <div class="bb-quick__product">
      <img class="bb-quick__img" src="${esc(img)}" alt="${esc(card.name)}" width="96" height="128">
      <div class="bb-quick__info">
        <div class="bb-quick__name">${esc(card.style_name || card.name)}</div>
        <div class="bb-quick__price${sale ? ' bb-quick__price--sale' : ''}">${fmt(price)}${sale ? ` <span class="bb-card-price__was">${fmt(was)}</span>` : ''}</div>
        <a class="bb-button bb-button--text" href="${esc(BBCard.url(card))}">View full details</a>
      </div>
    </div>`;
      if (hasColours) {
        main += `<div class="bb-quick__group"><div class="bb-filter__label">Colour: <span style="font-weight:400;color:var(--ink-muted)">${esc(card.colour || '')}</span></div><div class="bb-quick__pills">${siblings.map((c) => {
          const out = BBBadges.productState(c).unavailable;
          return `<button class="bb-pill${out ? ' bb-pill--sold-out' : ''}" type="button" data-colour="${esc(c.card_key || c.id)}" aria-pressed="${(c.card_key || c.id) === (card.card_key || card.id)}">${esc(c.colour || c.name)}</button>`;
        }).join('')}</div></div>`;
      }
      if (variants === null && (card.has_variants || (card.colour && card.card_key !== card.id && !card.sku))) {
        main += '<div class="bb-quick__group"><div class="bb-filter__label">Loading sizes…</div></div>';
      } else if (needSize) {
        const isLen = variants.every((v) => v.length != null && v.size == null);
        main += `<div class="bb-quick__group"><div class="bb-filter__label">${isLen ? 'Length' : 'Size'}: <span style="font-weight:400;color:var(--ink-muted)">${size ? esc(sizeLabel(size)) : 'choose one'}</span></div><div class="bb-quick__pills">${variants.map((v) => {
          const out = (v.stock_quantity || 0) <= 0;
          return `<button class="bb-pill${out ? ' bb-pill--sold-out' : ''}" type="button" data-sku="${esc(v.sku)}" aria-pressed="${!!size && size.sku === v.sku}"${out ? ' disabled' : ''}>${esc(sizeLabel(v))}</button>`;
        }).join('')}</div>${state === 'need-size' ? `<p class="bb-quick__err" role="alert">Choose ${isLen ? 'a length' : 'a size'} to add this to your bag</p>` : ''}</div>`;
      }
      main += '</div>';
      main += `<div class="bb-sheet__foot">${soldOut
        ? `<a class="bb-button bb-button--primary" href="${esc(BBCard.url(card))}">Out of stock · view details</a>`
        : `<button class="bb-button bb-button--primary" type="button" data-add${busy ? ' disabled' : ''}>Add to bag · ${fmt(price)}</button>`}</div>`;
      body().innerHTML = main;
    }

    function addedView(line) {
      const sub = cfg.subtotal();
      const pr = root.BBDelivery ? BBDelivery.progress(sub) : null;
      const zone = root.BBDelivery && BBDelivery.DEFAULT_ZONE === 'nairobi' ? ' Nairobi' : '';
      const prog = pr && pr.threshold != null
        ? `<div class="bb-quick__progress"><span>${pr.qualifies ? `You have free${zone} delivery` : `Spend ${fmt(pr.remaining)} more for free${zone} delivery`}</span><div class="bb-more__bar" aria-hidden="true"><span class="bb-delivery__fill" style="width:${pr.percent}%"></span></div></div>` : '';
      const addons = (cfg.addons ? cfg.addons(card) : []).slice(0, 2);
      const addonHtml = addons.length ? `<div class="bb-quick__group"><div class="bb-filter__label">Goes well with</div><div class="bb-quick__addons">${addons.map((a, i) => `<div class="bb-quick__addon"><img src="${esc((a.images && a.images[0] && a.images[0].thumb) || a.image_url)}" alt="" width="48" height="64"><div><div class="bb-quick__addon-name">${esc(a.name)}</div><div class="bb-quick__addon-price">${fmt(a.price)}</div></div><button class="bb-button bb-button--outline" type="button" data-addon="${i}">Add</button></div>`).join('')}</div></div>` : '';
      body().innerHTML = `
  <div class="bb-sheet__handle" aria-hidden="true"></div>
  <div class="bb-sheet__head"><h2 class="bb-sheet__title bb-sheet__title--serif" id="bbQuickTitle">Added to Your Bag</h2><button class="bb-icon-btn" type="button" data-dialog-close aria-label="Close">${close}</button></div>
  <div class="bb-sheet__body">
    <div class="bb-quick__product">
      <img class="bb-quick__img" src="${esc((card.images && card.images[0] && card.images[0].thumb) || card.image_url)}" alt="" width="96" height="128">
      <div class="bb-quick__info"><div class="bb-quick__name">${esc(card.style_name || card.name)}</div><div class="bb-quick__price">${esc([card.colour, size ? sizeLabel(size) : ''].filter(Boolean).join(' · '))}</div><div class="bb-quick__price">${fmt(line.price)}</div></div>
    </div>
    ${prog}${addonHtml}
  </div>
  <div class="bb-sheet__foot">
    <a class="bb-button bb-button--primary" href="/checkout">Checkout · ${fmt(sub)}</a>
    <div class="bb-quick__row"><button class="bb-button bb-button--outline" type="button" data-viewbag>View bag (${cfg.count ? cfg.count() : ''})</button><button class="bb-button bb-button--outline" type="button" data-dialog-close>Continue shopping</button></div>
  </div>`;
      body().querySelectorAll('[data-addon]').forEach((b) => b.addEventListener('click', () => {
        const a = addons[Number(b.dataset.addon)];
        cfg.add(a); b.disabled = true; b.innerHTML = tick;
        body().querySelector('[data-viewbag]').textContent = `View bag (${cfg.count ? cfg.count() : ''})`;
        const co = body().querySelector('a[href="/checkout"]'); if (co) co.textContent = `Checkout · ${fmt(cfg.subtotal())}`;
      }));
      const vb = body().querySelector('[data-viewbag]');
      vb.addEventListener('click', () => { closeSheet(); if (cfg.viewBag) cfg.viewBag(); });
      vb.focus();
    }

    sheet.addEventListener('click', (e) => {
      const col = e.target.closest('[data-colour]');
      if (col) {
        const next = siblings.find((c) => (c.card_key || c.id) === col.dataset.colour);
        if (next && next !== card) { card = next; loadVariants(); }
        return;
      }
      const sku = e.target.closest('[data-sku]');
      if (sku) { size = variants.find((v) => v.sku === sku.dataset.sku) || null; render(); return; }
      if (e.target.closest('[data-add]')) {
        if (variants && variants.length && !size) { render('need-size'); return; }
        if (variants === null || busy) return;
        const line = Object.assign({}, card);
        if (size) {
          line.sku = size.sku;
          line.price = currentPrice();
          line.original_price = currentWas();
          line.line_name = `${card.style_name || card.name}${card.colour ? ' · ' + card.colour : ''} · ${sizeLabel(size)}`;
        }
        cfg.add(line);
        addedView(line);
      }
    });
    loadVariants();
  }

  root.BBSheets = { openFilter, openQuickAdd, close: closeSheet };
})(window);
