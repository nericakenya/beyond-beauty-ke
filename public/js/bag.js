/**
 * Beyond Beauty — the bag panel (design system: bb-panel). One implementation for every page.
 * Markup: partials/bag.html. Styles: css/bag.css. Needs js/dialog.js, js/badges.js, js/delivery.js.
 *
 *   BBBag.init({ get, set, save })   the page keeps its own `cart` array and its own saveCart():
 *                                    get() returns it, set(newArray) replaces it, save() writes bb_cart
 *                                    and refreshes the header count (and should call BBBag.render()).
 *   BBBag.open(note)                 note = { lookAdded, failed } right after Buy the Look adds items
 *   BBBag.close() / BBBag.render()
 */
(function (root) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = (p) => 'KSh ' + Number(p).toLocaleString('en-KE');
  const key = (i) => i.sku || String(i.id);
  const WA_NUMBER = '254114481515';
  const WA_ICON = '<svg class="bb-icon bb-icon--solid" aria-hidden="true" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';
  const TRUCK = '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="1" y="6" width="14" height="11"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="6" cy="18.5" r="1.8"/><circle cx="18" cy="18.5" r="1.8"/></svg>';

  let cfg = null, dialog = null, note = null;
  const cart = () => (cfg ? cfg.get() : []);

  function lineHtml(i) {
    const k = key(i);
    const stock = i.live ? i.live.total_stock_quantity : null;
    const out = BBBadges.lineSoldOut(i);
    const href = i.url || (i.id ? `/product?id=${encodeURIComponent(i.id)}` : '');
    const img = `<img class="bb-bagline__img" src="${esc(i.image_url || '')}" alt="" onerror="this.style.visibility='hidden'">`;
    return `<div class="bb-bagline${out ? ' bb-bagline--out' : ''}">
      ${href ? `<a href="${esc(href)}" class="bb-bagline__link" tabindex="-1" aria-hidden="true">${img}</a>` : img}
      <div class="bb-bagline__info">
        <div class="bb-bagline__top"><span>${esc(i.name)}</span><span>${BBBadges.bagPriceHtml(i, fmt)}</span></div>
        ${BBBadges.bagLineHtml(i)}
        <div class="bb-bagline__controls">
          <div class="bb-stepper">
            <button type="button" aria-label="Decrease quantity" data-key="${esc(k)}" data-act="dec"${i.qty <= 1 ? ' disabled' : ''}>−</button>
            <span>${i.qty}</span>
            <button type="button" aria-label="Increase quantity" data-key="${esc(k)}" data-act="inc"${stock != null && i.qty >= stock ? ' disabled' : ''}>+</button>
          </div>
          <button type="button" class="bb-bagline__remove" data-key="${esc(k)}" data-act="rm">Remove</button>
        </div>
      </div>
    </div>`;
  }

  // The "order this bag on WhatsApp" message (no checkout form): every line with its quantity and price
  function whatsappMessage() {
    const lines = BBBadges.payableLines(cart());
    const total = lines.reduce((s, i) => s + i.price * i.qty, 0);
    return `Hi Beyond Beauty KE! 👋\n\nI'd like to order:\n${lines.map(i => `• ${i.name} × ${i.qty} — ${fmt(i.price * i.qty)}`).join('\n')}\n\nSubtotal: ${fmt(total)}\n\nIs everything available?`;
  }

  function render() {
    const linesEl = document.getElementById('bagLines');
    if (!linesEl || !cfg) return;
    const stripEl = document.getElementById('bagStrip');
    const footEl = document.getElementById('bagFoot');
    const items = cart();
    const count = items.reduce((n, i) => n + i.qty, 0);
    document.getElementById('bagTitle').textContent = `Your bag (${count})`;
    if (!items.length) {
      stripEl.innerHTML = '';
      footEl.hidden = true;
      linesEl.innerHTML = '<div class="bb-bag__empty"><p>Your bag is empty</p><a class="bb-button bb-button--outline" href="/shop">Shop all</a></div>';
      return;
    }
    footEl.hidden = false;
    // Sold-out lines are left out of the totals and block checkout until removed
    const subtotal = BBBadges.payableLines(items).reduce((s, i) => s + i.price * i.qty, 0);
    const prog = BBDelivery.progress(subtotal);
    let strip = '';
    if (note && note.lookAdded > 0) {
      strip += `<div class="bb-bag-strip__done"><svg class="bb-icon" width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" style="stroke-width:1.5"><polyline points="4 12 10 18 20 6"/></svg><span>${note.lookAdded} item${note.lookAdded === 1 ? '' : 's'} added to your bag</span></div>`;
    }
    ((note && note.failed) || []).forEach((t) => { strip += `<div class="bb-bag-strip__note" role="alert">Couldn’t add ${esc(t)}.</div>`; });
    if (prog.threshold != null) {
      strip += `<div class="bb-delivery"><div class="bb-delivery__text">${TRUCK}${prog.qualifies ? 'You have free Nairobi delivery' : `Spend ${fmt(prog.remaining)} more for free Nairobi delivery`}</div>
        <div class="bb-delivery__track" aria-hidden="true"><span class="bb-delivery__fill" style="width:${prog.percent}%"></span></div></div>`;
    }
    stripEl.innerHTML = strip ? `<div class="bb-bag-strip">${strip}</div>` : '';
    linesEl.innerHTML = items.map(lineHtml).join('');
    footEl.innerHTML = `<div class="bb-totals">
        <div class="bb-totals__row"><span>Subtotal</span><span>${fmt(subtotal)}</span></div>
        <div class="bb-totals__row"><span>Delivery</span><span>Worked out at checkout</span></div></div>
      <a class="bb-button bb-button--primary bb-button--block" id="bagCheckout" href="/checkout">Checkout · ${fmt(subtotal)}</a>
      <a class="bb-button bb-button--outline bb-button--block" id="bagWhatsapp" href="https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(whatsappMessage())}" target="_blank" rel="noopener noreferrer">${WA_ICON} Order on WhatsApp</a>`;
    BBBadges.setCheckoutBlocked(document.getElementById('bagCheckout'), BBBadges.bagBlocked(items));
  }

  // Photos (Airtable image links expire) and each line's live stock, price and quality
  async function refresh() {
    const items = cart();
    if (!items.length) return;
    if (await BBBadges.refreshBag(items)) { cfg.save(); render(); }
  }

  function open(n) {
    if (dialog) { note = n && typeof n.lookAdded === 'number' ? n : note; render(); return; }
    note = (n && typeof n.lookAdded === 'number') ? n : null;
    render();
    dialog = BBDialog.open(document.getElementById('bagLayer'), {
      dialog: document.getElementById('bagPanel'),
      opener: note ? (document.getElementById('buy-the-look') || document.getElementById('bagBtn')) : null,
      onClose: () => { dialog = null; note = null; },
    });
    refresh();
  }
  function close() { if (dialog) dialog.close(); }

  function onClick(e) {
    const b = e.target.closest('#bagLines [data-act]');
    if (b) {
      const k = b.dataset.key, act = b.dataset.act;
      let items = cart();
      if (act === 'rm') items = items.filter((i) => key(i) !== k);
      else {
        const it = items.find((i) => key(i) === k);
        if (it) {
          const stock = it.live ? it.live.total_stock_quantity : null;
          if (!(act === 'inc' && stock != null && it.qty >= stock)) it.qty = Math.max(1, it.qty + (act === 'inc' ? 1 : -1));
        }
      }
      cfg.set(items); cfg.save(); render();
      const again = Array.from(document.querySelectorAll('#bagLines [data-act]')).find((x) => x.dataset.key === k && x.dataset.act === act && !x.disabled);
      const next = again || document.querySelector('#bagLines [data-act]') || document.querySelector('#bagPanel [data-dialog-close]');
      if (next) next.focus();
      return;
    }
    if (e.target.closest('#bagWhatsapp') && root.bbTrack) root.bbTrack('whatsapp_lead', { source: 'bag' });
  }

  function init(c) { cfg = c; document.addEventListener('click', onClick); render(); }

  root.BBBag = { init, open, close, render, whatsappMessage };
})(window);
