/**
 * Beyond Beauty — Buy the Look (product page).
 *
 * BBLook.init(productId) asks the server for the look this product belongs to and, if there
 * is one, adds the "Buy the Look" button (under Order on WhatsApp) and the link in the sticky
 * buy bar. Both open the look in a sheet: bottom sheet on mobile and tablet, pop-up on web.
 * Every product page also gets the sticky buy bar (price, chosen option, WhatsApp, Add to bag);
 * the "Buy the look" link appears in it only where there is a look.
 *
 * Needs on the page: window.BBPage (bag bridge, defined in product.html), BBDialog
 * (js/dialog.js), BBDelivery (js/delivery.js) and css/look.css.
 * Spec: buy-the-look-claude-code/docs/01-spec-buy-the-look-v2.md
 */
(function (root) {
  'use strict';

  const fmt = n => 'KSh ' + Number(n).toLocaleString('en-KE');
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const page = () => root.BBPage;

  const ICON = {
    hanger: '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 8a2 2 0 1 0-2-2"/><path d="M12 8v2.5L3.5 16a1.2 1.2 0 0 0 .7 2.2h15.6a1.2 1.2 0 0 0 .7-2.2L12 10.5"/></svg>',
    truck: '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="1" y="6" width="14" height="11"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="6" cy="18.5" r="1.8"/><circle cx="18" cy="18.5" r="1.8"/></svg>',
    tick: '<svg class="bb-icon" width="14" height="14" aria-hidden="true" viewBox="0 0 24 24" style="stroke-width:1.5"><polyline points="4 12 10 18 20 6"/></svg>',
    close: '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>',
    wa: '<svg class="bb-icon bb-icon--solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>',
  };

  let look = null;          // the look shown on this page
  let productId = null;
  let entryEl = null, barEl = null;
  let layer = null, sheet = null, dialog = null;
  let state = null;         // { ticked: {key: bool}, size: {key: sku}, flagged: Set, busy: bool }
  let viewTracked = false;

  const keyOf = it => it.productId + '|' + it.variantId;
  const lookRef = () => ({ look: look.slug || look.id, look_id: look.id });
  function track(name, data) {
    if (root.bbTrack) root.bbTrack(name, Object.assign(lookRef(), { product_id: productId }, data || {}));
  }
  const bagCart = () => page().cart;

  // ── Item maths ──────────────────────────────────────────────────────────
  const sizeOf = it => (it.needsSize ? it.sizes.find(s => s.sku === state.size[keyOf(it)]) : null) || null;
  const skuOf = it => (it.needsSize ? (sizeOf(it) || {}).sku || null : it.sku);
  const priceOf = it => (sizeOf(it) ? sizeOf(it).price : it.price);
  const wasOf = it => (sizeOf(it) ? sizeOf(it).originalPrice : it.originalPrice);
  // The bag line for an item: by SKU, or by product for products the page adds without one
  const bagLineOf = it => it.skuless ? bagCart().find(l => !l.sku && l.id === it.productId)
    : (skuOf(it) ? bagCart().find(l => l.sku === skuOf(it)) : undefined);
  const inBag = it => !!bagLineOf(it);
  const ticked = () => look.items.filter(it => !it.soldOut && state.ticked[keyOf(it)]);
  const toAdd = () => ticked().filter(it => !inBag(it));
  const bagSubtotal = () => (root.BBBadges ? root.BBBadges.payableLines(bagCart()) : bagCart()).reduce((s, l) => s + l.price * l.qty, 0);

  function labelFor(it) {
    const size = sizeOf(it);
    const colour = it.multiColour && it.colour ? ` · ${it.colour}` : '';
    if (size) return `${colour} · ${it.sizeLabel === 'Length' ? size.label : 'Size ' + size.label}`;
    return colour;
  }

  function lineFor(it) {
    const size = sizeOf(it);
    const line = {
      id: it.productId, name: it.name + labelFor(it), price: priceOf(it),
      original_price: wasOf(it) ?? null, image_url: it.thumbnail, qty: 1, look_id: look.id,
    };
    if (!it.skuless) line.sku = skuOf(it);
    return line;
  }

  // ── Entry points ────────────────────────────────────────────────────────
  function renderEntry() {
    const host = document.getElementById('look-entry');
    if (!host) return;
    const n = look.items.length;
    host.innerHTML = `<div class="bb bb-look-entry"><button type="button" class="bb-accordion__trigger" id="buy-the-look" aria-haspopup="dialog">
      ${ICON.hanger}<span>BUY THE LOOK <span class="bb-look-entry__count">· ${n} items</span></span></button></div>`;
    entryEl = host.querySelector('#buy-the-look');
    entryEl.addEventListener('click', () => open('button'));
    if ('IntersectionObserver' in root) {
      const io = new IntersectionObserver(es => {
        if (!viewTracked && es.some(e => e.isIntersecting)) { viewTracked = true; io.disconnect(); track('look_view', { item_count: n }); }
      }, { threshold: 0.5 });
      io.observe(entryEl);
    }
  }

  function renderBar() {
    const p = page();
    if (!p.product) return;
    barEl = document.createElement('div');
    barEl.className = 'bb bb-buybar';
    barEl.id = 'bbBuyBar';
    barEl.innerHTML = `<img class="bb-buybar__thumb" src="${esc(p.image || p.product.image_url || '')}" alt="">
      <div class="bb-buybar__info"><span class="bb-buybar__price" id="bbBarPrice"></span>
        <span class="bb-buybar__note" id="bbBarNote" style="text-decoration:none"></span></div>
      <button type="button" class="bb-buybar__wa" aria-label="Order on WhatsApp">${ICON.wa}</button>
      <button type="button" class="bb-button bb-button--primary">Add to bag</button>`;
    barEl.querySelector('.bb-buybar__wa').addEventListener('click', () => p.openWhatsApp('look_bar'));
    barEl.querySelector('.bb-button').addEventListener('click', () => p.addToCart());
    document.body.appendChild(barEl);
    document.body.classList.add('has-buybar');

    // Show the bar while the main Add to Bag block is off screen
    // "Off screen" means not visible to the shopper: scrolled above the sticky header and breadcrumbs
    // (buttons hidden behind them count as gone), or below the fold. Checked on every scroll, so the
    // bar is back the moment the buttons leave.
    const check = () => {
      const target = document.querySelector('.action-stack');
      if (!target) return;
      let top = 0;
      ['.sticky-shell', '#breadcrumb'].forEach(sel => { const e = document.querySelector(sel); if (e) { const r = e.getBoundingClientRect(); if (r.top <= top + 2 && r.bottom > top) top = r.bottom; } });
      const r = target.getBoundingClientRect();
      const off = r.bottom <= top + 4 || r.top >= root.innerHeight;
      if (off !== barOffscreen) { barOffscreen = off; syncBar(); }
    };
    barOffscreen = false;
    let raf = null;
    const queue = () => { if (!raf) raf = requestAnimationFrame(() => { raf = null; check(); }); };
    root.addEventListener('scroll', queue, { passive: true });
    root.addEventListener('resize', queue);
    root.addEventListener('orientationchange', queue);
    check();
    syncBar();
  }
  let barOffscreen = false;

  // Keeps the bar's price and visibility in step with the page (called after every option change)
  function syncBar() {
    if (!barEl) return;
    const p = page();
    const v = p.variant, prod = p.product;
    const price = v ? (v.price_override ?? prod.price) : prod.price;
    const was = v ? v.original_price : prod.original_price;
    const thumb = barEl.querySelector('.bb-buybar__thumb');
    const src = p.image || prod.image_url || '';
    if (thumb && src && thumb.getAttribute('src') !== src) thumb.src = src; // follows the selected colour
    const priceEl = barEl.querySelector('#bbBarPrice');
    priceEl.textContent = price ? fmt(price) : '';
    priceEl.classList.toggle('bb-buybar__price--sale', !!was);
    // Under the price: the "Buy the look" link where there is a look, else the chosen option
    const note = barEl.querySelector('#bbBarNote');
    if (look) {
      if (note.tagName !== 'BUTTON') {
        const b = document.createElement('button');
        b.type = 'button'; b.id = 'bbBarNote'; b.className = 'bb-buybar__note'; b.setAttribute('aria-haspopup', 'dialog');
        b.addEventListener('click', () => open('buybar'));
        note.replaceWith(b);
      }
      barEl.querySelector('#bbBarNote').textContent = `Buy the look · ${look.items.length} items`;
    } else if (p.pending) {
      note.textContent = `${p.pending === 'size' ? 'Size' : 'Length'}: choose one`;
    } else if (v) {
      note.textContent = [v.colour, v.size != null ? `Size ${v.size}` : '', v.length != null ? `${v.length}"` : ''].filter(Boolean).join(' · ');
    }
    const addBtn = document.getElementById('add-to-bag-btn');
    const canBuy = !!addBtn && !addBtn.disabled;           // not sold out, not coming soon
    barEl.classList.toggle('is-visible', canBuy && barOffscreen);
    document.body.classList.toggle('buybar-on', canBuy && barOffscreen);
  }

  // ── The sheet ───────────────────────────────────────────────────────────
  function open(source) {
    if (!look || dialog) return;
    state = { ticked: {}, size: {}, flagged: new Set(), busy: false };
    look.items.forEach(it => { state.ticked[keyOf(it)] = !it.soldOut; });
    // A sized item with one of its sizes already in the bag opens on that size, so it reads IN BAG
    look.items.filter(it => it.needsSize).forEach(it => {
      const have = it.sizes.find(sz => bagCart().some(l => l.sku === sz.sku));
      if (have) state.size[keyOf(it)] = have.sku;
    });
    track('look_open', { source, item_count: look.items.length });
    build();
    dialog = BBDialog.open(layer, { dialog: sheet, onClose: () => { dialog = null; if (layer) { layer.remove(); layer = sheet = null; } } });
    update();
  }

  function build() {
    if (layer) layer.remove();
    layer = document.createElement('div');
    layer.className = 'bb bb-layer';
    layer.hidden = true;
    const photo = look.image
      ? `<div class="bb-look__photo"><img src="${esc(look.image.url)}" alt="The styled look" style="object-position:${esc(look.image.focus)}"></div>` : '';
    layer.innerHTML = `
      <div class="bb-scrim" data-dialog-close></div>
      <div class="bb-sheet bb-sheet--wide" role="dialog" aria-modal="true" aria-labelledby="bbLookTitle">
        <div class="bb-sheet__handle" aria-hidden="true"></div>
        <div class="bb-sheet__head">
          <div class="bb-sheet__headline"><h2 class="bb-sheet__title bb-sheet__title--serif" id="bbLookTitle">Buy the Look</h2><span class="bb-sheet__meta">${look.items.length} items</span></div>
          <button type="button" class="bb-icon-btn" data-dialog-close aria-label="Close">${ICON.close}</button>
        </div>
        <div class="bb-sheet__body">${photo}<div class="bb-look" id="bbLookRows"></div></div>
        <div class="bb-sheet__foot">
          <div class="bb-delivery"><div class="bb-delivery__text">${ICON.truck}<span id="bbLookDelivery"></span></div>
            <div class="bb-delivery__track" aria-hidden="true"><span class="bb-delivery__fill" id="bbLookFill"></span></div></div>
          <div class="bb-look__summary"><span class="bb-look__count" id="bbLookCount"></span><span class="bb-look__total" id="bbLookTotal"></span></div>
          <div class="bb-look__warn" id="bbLookWarn" role="alert" hidden></div>
          <button type="button" class="bb-button bb-button--primary bb-button--block" id="bbLookAdd"></button>
          <button type="button" class="bb-button bb-button--text bb-button--block" id="bbLookWa">Order this look on WhatsApp</button>
        </div>
        <div id="bbLookLive" aria-live="polite" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)"></div>
      </div>`;
    sheet = layer.querySelector('.bb-sheet');
    const rows = layer.querySelector('#bbLookRows');
    look.items.forEach((it, i) => rows.appendChild(buildRow(it, i)));
    document.body.appendChild(layer);

    layer.querySelector('#bbLookAdd').addEventListener('click', onAddAll);
    layer.querySelector('#bbLookWa').addEventListener('click', onWhatsApp);
    wireSwipe();
  }

  function buildRow(it, i) {
    const k = keyOf(it);
    const id = `bbLookItem${i}`;
    const row = document.createElement('div');
    row.className = 'bb-look__row' + (it.soldOut ? ' bb-look__row--sold-out' : '');
    row.dataset.key = k;
    row.innerHTML = `
      ${it.soldOut ? '<span class="bb-look__check-gap" aria-hidden="true"></span>'
        : `<input class="bb-look__check" type="checkbox" id="${id}" aria-label="Include ${esc(it.name)}">`}
      <img class="bb-look__thumb" src="${esc(it.thumbnail)}" alt="">
      <label class="bb-look__info"${it.soldOut ? '' : ` for="${id}"`}>
        ${it.isViewedProduct ? '<span class="bb-look__tag">THIS ITEM</span>' : ''}
        <span class="bb-look__name">${esc(it.name)}</span>
        <span class="bb-look__price"></span>
        <span class="bb-look__note" hidden></span>
      </label>
      <div class="bb-look__action"></div>`;
    const check = row.querySelector('.bb-look__check');
    if (check) {
      check.addEventListener('change', () => {
        state.ticked[k] = check.checked;
        if (!check.checked) state.flagged.delete(k);
        track('look_item_toggle', { sku: skuOf(it) || it.sku || '', state: check.checked ? 'on' : 'off' });
        update();
      });
    }
    return row;
  }

  // Redraws everything that depends on what is ticked, chosen or already in the bag.
  // Rows are kept (not rebuilt) so keyboard focus stays where it is.
  function update() {
    if (!layer) return;
    look.items.forEach(it => updateRow(it));
    updateFooter();
  }

  function updateRow(it) {
    const k = keyOf(it);
    const row = layer.querySelector(`[data-key="${CSS.escape(k)}"]`);
    const check = row.querySelector('.bb-look__check');
    if (check) check.checked = !!state.ticked[k];
    const price = priceOf(it), was = wasOf(it);
    row.querySelector('.bb-look__price').innerHTML = fmt(price) + (was ? ` <s class="bb-look__was">${fmt(was)}</s>` : '');

    const flagged = state.flagged.has(k);
    row.classList.toggle('bb-look__row--needs-size', flagged);
    const note = row.querySelector('.bb-look__note');
    const action = row.querySelector('.bb-look__action');
    const size = sizeOf(it);
    let noteHtml = '';
    if (it.soldOut) noteHtml = 'Out of stock';
    else if (flagged) noteHtml = it.sizeLabel === 'Length' ? 'Choose a length to add this item' : 'Choose a size to add this item';
    else if (size && !inBag(it)) noteHtml = `${it.sizeLabel === 'Length' ? 'Length' : 'Size'} ${esc(size.label)} · <button type="button" class="bb-look__change" style="background:none;border:0;padding:0;font:inherit;text-decoration:underline;color:inherit;cursor:pointer">change</button>`;
    note.hidden = !noteHtml;
    note.innerHTML = noteHtml;
    const change = note.querySelector('.bb-look__change');
    if (change) change.addEventListener('click', () => { delete state.size[k]; update(); const sel = row.querySelector('select'); if (sel) sel.focus(); });

    // The one action on the right
    const want = it.soldOut ? 'notify' : inBag(it) ? 'inbag' : (it.needsSize && !size) ? 'select' : 'add';
    if (action.dataset.kind === want) return;
    const hadFocus = action.contains(document.activeElement);
    action.dataset.kind = want;
    if (want === 'inbag') action.innerHTML = `<span class="bb-look__inbag">${ICON.tick} IN BAG</span>`;
    else if (want === 'add') {
      action.innerHTML = '<button type="button" class="bb-button bb-button--outline bb-button--sm">Add</button>';
      const btn = action.firstChild;
      btn.setAttribute('aria-label', `Add ${it.name} to bag`);
      btn.addEventListener('click', () => onAddOne(it, btn));
    } else if (want === 'select') {
      const noun = it.sizeLabel === 'Length' ? 'Length' : 'Size';
      action.innerHTML = `<select class="bb-select" aria-label="${esc(it.name)} ${noun.toLowerCase()}"><option value="">${noun}</option>${
        it.sizes.map(s => `<option value="${esc(s.sku)}"${s.stock <= 0 ? ' disabled' : ''}>${esc(s.label)}${s.stock <= 0 ? ' (sold out)' : ''}</option>`).join('')}</select>`;
      const sel = action.firstChild;
      sel.addEventListener('change', () => {
        state.size[k] = sel.value || undefined;
        if (sel.value) state.flagged.delete(k);
        update();
        const btn = row.querySelector('.bb-look__action button'); if (btn) btn.focus();
      });
    } else if (want === 'notify') {
      action.innerHTML = '<button type="button" class="bb-button bb-button--outline bb-button--sm">Notify me</button>';
      action.firstChild.addEventListener('click', () => openNotify(it, row));
    }
    if (hadFocus && action.firstChild && action.firstChild.focus) action.firstChild.focus();
  }

  function updateFooter() {
    const sel = ticked();
    const add = toAdd();
    const addTotal = add.reduce((s, it) => s + priceOf(it), 0);
    const alreadyIn = sel.length - add.length;

    // Free delivery: what is in the bag now plus what this button would add
    const prog = BBDelivery.progress(bagSubtotal() + addTotal);
    layer.querySelector('#bbLookDelivery').textContent = prog.threshold == null ? '' : prog.qualifies
      ? 'Your order qualifies for free Nairobi delivery'
      : `Spend ${fmt(prog.remaining)} more for free Nairobi delivery`;
    layer.querySelector('#bbLookFill').style.width = prog.percent + '%';

    layer.querySelector('#bbLookCount').textContent = !add.length ? ''
      : `${add.length} ${alreadyIn ? 'more ' : ''}item${add.length === 1 ? '' : 's'} selected`;
    layer.querySelector('#bbLookTotal').textContent = add.length ? fmt(addTotal) : '';

    const btn = layer.querySelector('#bbLookAdd');
    if (state.busy) { btn.disabled = true; btn.textContent = 'Adding…'; }
    else if (!sel.length) { btn.disabled = true; btn.textContent = 'Select items to add'; }
    else if (!add.length) { btn.disabled = true; btn.textContent = 'All items are in your bag'; }
    else { btn.disabled = false; btn.textContent = `Add ${add.length} to bag · ${fmt(addTotal)}`; }
    layer.querySelector('#bbLookWa').disabled = !sel.length;
    layer.querySelector('#bbLookWa').setAttribute('aria-disabled', String(!sel.length));
  }

  function warn(msg) {
    const el = layer && layer.querySelector('#bbLookWarn');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  // If a ticked item still needs a size: nothing is added, the row is highlighted and its
  // dropdown focused. Returns true when the action must stop.
  function needSizes(items) {
    const missing = items.filter(it => it.needsSize && !sizeOf(it));
    if (!missing.length) return false;
    missing.forEach(it => state.flagged.add(keyOf(it)));
    update();
    const row = layer.querySelector(`[data-key="${CSS.escape(keyOf(missing[0]))}"]`);
    row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const sel = row.querySelector('select');
    if (sel) sel.focus();
    return true;
  }

  // ── Adding ──────────────────────────────────────────────────────────────
  // Checks each item's live stock, then adds what it can. A repeat add raises the quantity
  // of the same SKU, never a second line. Returns { added: [item], failed: [{item, reason}] }.
  async function addLookItems(items) {
    const live = await Promise.all(items.map(liveStock));
    const added = [], failed = [];
    items.forEach((it, i) => {
      const size = sizeOf(it);
      const stock = live[i] != null ? live[i] : (size ? size.stock : it.stock);
      const have = (bagLineOf(it) || {}).qty || 0;
      if (stock <= 0) failed.push({ item: it, reason: 'it has just sold out' });
      else if (have >= stock) failed.push({ item: it, reason: `only ${stock} left and ${have === 1 ? 'it is' : 'they are'} already in your bag` });
      else { page().addLine(lineFor(it)); added.push(it); }
    });
    page().saveCart();
    return { added, failed };
  }

  function liveStock(it) {
    const sku = skuOf(it);
    const ask = fetch(`/api/products/${encodeURIComponent(it.productId)}${it.skuless ? '' : `?sku=${encodeURIComponent(sku)}`}`)
      .then(r => (r.ok ? r.json() : null))
      .then(p => (p && p.line ? (p.line.sold_out ? 0 : p.line.total_stock_quantity) : null))
      .catch(() => null);
    return Promise.race([ask, new Promise(res => setTimeout(() => res(null), 3500))]);
  }

  function trackAdd(it) {
    track('add_to_cart', { source: 'look', product_id: it.productId, sku: skuOf(it), item_name: it.name, value: priceOf(it) });
  }

  const reasonText = f => `${f.item.name}: ${f.reason}`;

  async function onAddOne(it, btn) {
    if (state.busy) return;
    if (needSizes([it])) return;
    state.busy = true; btn.disabled = true; warn('');
    const res = await addLookItems([it]);
    state.busy = false;
    if (res.added.length) {
      trackAdd(it);
      const live = layer && layer.querySelector('#bbLookLive');
      if (live) live.textContent = `${it.name} added to your bag`;
    } else warn(`Couldn't add ${reasonText(res.failed[0])}.`);
    update();
  }

  async function onAddAll() {
    if (state.busy) return;
    const items = toAdd();
    if (!items.length || needSizes(items)) return;
    state.busy = true; warn(''); updateFooter();
    const res = await addLookItems(items);
    state.busy = false;
    if (!res.added.length) { update(); warn(`Couldn't add ${res.failed.map(reasonText).join('; ')}.`); return; }
    const value = res.added.reduce((s, it) => s + priceOf(it), 0);
    track('add_all_to_cart', { count: res.added.length, value, item_count: res.added.length });
    res.added.forEach(trackAdd);   // one standard add-to-cart per item, so catalogue ads count each product
    const failed = res.failed.map(reasonText);
    const n = res.added.length;
    dialog.close({ restoreFocus: false });
    page().openBag({ lookAdded: n, failed });
  }

  function onWhatsApp() {
    const items = ticked();
    if (!items.length || needSizes(items)) return;
    const p = page();
    const lines = items.map(it => ({ name: it.name, suffix: labelFor(it).replace(/^ · /, '').replace(/ · /g, ', '), price: priceOf(it) }));
    const total = lines.reduce((s, l) => s + l.price, 0);
    track('look_whatsapp', { count: items.length, value: total });
    p.openWhatsAppMessage(p.waMessage(lines, { lookName: look.name }));
  }

  // ── Sold-out row: Notify me (the site's existing back-in-stock form) ─────
  function openNotify(it, row) {
    if (row.querySelector('.bb-look__notify')) { row.querySelector('.bb-look__notify input').focus(); return; }
    const form = document.createElement('form');
    form.className = 'bb-look__notify';
    form.innerHTML = `<input class="bb-input" type="tel" inputmode="tel" placeholder="+254 7XX XXX XXX" maxlength="16" aria-label="Phone number for ${esc(it.name)} back in stock" required>
      <button type="submit" class="bb-button bb-button--outline bb-button--sm">Notify me</button>`;
    const msg = document.createElement('div');
    msg.className = 'bb-look__notify-msg'; msg.hidden = true; msg.setAttribute('role', 'status');
    row.appendChild(form); row.appendChild(msg);
    form.querySelector('input').focus();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const phone = form.querySelector('input').value.trim();
      const btn = form.querySelector('button');
      if (!phone) return;
      btn.disabled = true; msg.hidden = true; msg.classList.remove('bb-look__notify-msg--error');
      try {
        const res = await fetch('/api/notifications/register', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ product_id: it.productId, variant_id: it.variantId, phone }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not save, please try again.');
        form.remove();
        msg.textContent = "✓ You're on the list. We'll WhatsApp you when it's back.";
      } catch (err) {
        msg.classList.add('bb-look__notify-msg--error');
        msg.textContent = err.message || 'Network error, please try again.';
        btn.disabled = false;
      }
      msg.hidden = false;
    });
  }

  // ── Swipe down to close (phone only) ────────────────────────────────────
  function wireSwipe() {
    let y0 = null, dy = 0;
    const grab = el => {
      el.addEventListener('touchstart', e => { if (root.innerWidth >= 768) return; y0 = e.touches[0].clientY; dy = 0; sheet.style.animation = 'none'; }, { passive: true });
      el.addEventListener('touchmove', e => {
        if (y0 == null) return;
        dy = Math.max(0, e.touches[0].clientY - y0);
        sheet.style.transform = `translateY(${dy}px)`;
      }, { passive: true });
      el.addEventListener('touchend', () => {
        if (y0 == null) return;
        const far = dy > 90; y0 = null;
        if (far && dialog) dialog.close(); else { sheet.style.transition = 'transform 150ms'; sheet.style.transform = ''; setTimeout(() => { if (sheet) sheet.style.transition = ''; }, 160); }
      });
    };
    grab(sheet.querySelector('.bb-sheet__handle'));
    grab(sheet.querySelector('.bb-sheet__head'));
  }

  // ── Start ───────────────────────────────────────────────────────────────
  async function init(id) {
    productId = id;
    renderBar();   // the sticky buy bar is on every product page; the look link joins it if a look arrives
    try {
      const preview = new URLSearchParams(location.search).get('looks') === 'preview';
      const res = await fetch(`/api/products/${encodeURIComponent(id)}/looks${preview ? '?looks=preview' : ''}`);
      if (!res.ok) return;
      const data = await res.json();
      if (!data.looks || !data.looks.length) return;
      look = data.looks[0];
      if (page() && page().setLookPhoto) page().setLookPhoto(look.photoFilenames && look.photoFilenames.length ? look.photoFilenames : look.photoFilename);   // badge the photo that shows the whole look
      renderEntry();
      syncBar();
    } catch (e) { /* no look: the page stays as it is, with just the buy bar */ }
  }

  root.BBLook = { init, open, syncBar };
})(window);
