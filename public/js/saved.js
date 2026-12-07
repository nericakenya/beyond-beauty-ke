/**
 * Beyond Beauty — Saved items (hearts) and the optional alerts that go with them.
 * Needs /js/dialog.js. Loaded on every page with the shared header (partials/header.html).
 *
 *   BBSaved.toggle(card, opener)   save / unsave a product card; the FIRST save opens the "Saved" sheet
 *                                  (optional alerts), later saves show a toast with Undo
 *   BBSaved.has(key) / all() / remove(key) / count()
 *   BBSaved.alerts()               { on, name, email, phone, token } or null
 *   BBSaved.subscribe(details)     turns alerts on (email and/or phone) for everything saved from now on
 *   BBSaved.unsubscribe()
 *   document event 'bbsaved:change' fires whenever the list or the alerts change
 *
 * Saved items live on this device (localStorage). Alerts are sent from the server side
 * (routes/alerts.js): the browser only keeps its list in step with it.
 */
(function (root) {
  const KEY = 'bb_saved', ALERTS = 'bb_alerts', SEEN = 'bb_save_sheet_seen';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };

  let items = read(KEY, []);
  let alerts = read(ALERTS, null);

  const icon = (d, extra) => `<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24"${extra || ''}>${d}</svg>`;
  const ICON = {
    heart: icon('<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>'),
    bell: icon('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
    tag: icon('<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.2"/>'),
    low: icon('<path d="M12 3v10"/><circle cx="12" cy="18" r="1.2"/><path d="M5 20h14"/>'),
    info: icon('<circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><circle cx="12" cy="8" r="0.8"/>'),
    close: icon('<line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/>'),
    check: icon('<polyline points="4 12 10 18 20 6"/>'),
  };

  function emit() { document.dispatchEvent(new CustomEvent('bbsaved:change')); }

  // ── The list ──────────────────────────────────────────────────────────
  function toItem(card) {
    const img = (card.images && card.images[0] && (card.images[0].thumb || card.images[0].full)) || card.image_url || '';
    return {
      key: card.card_key || card.key || String(card.id),
      id: card.id, sku: card.sku || null,
      name: card.name, colour: card.colour || null,
      price: card.price || null, original_price: card.original_price || null,
      image: img, url: card.url || (root.BBCard ? BBCard.url(card) : `/product?id=${card.id}`),
      savedAt: new Date().toISOString(),
    };
  }
  const has = (key) => items.some((i) => i.key === key);
  const all = () => items.slice();
  const count = () => items.length;

  function persist() { write(KEY, items); emit(); scheduleSync(); }
  function remove(key) { const n = items.length; items = items.filter((i) => i.key !== key); if (items.length !== n) persist(); }
  function add(item) { if (!has(item.key)) { items.unshift(item); persist(); } }

  function toggle(card, opener) {
    const item = toItem(card);
    if (has(item.key)) { remove(item.key); return false; }
    add(item);
    if (root.bbTrack) root.bbTrack('add_to_wishlist', { card: item.key, value: item.price || 0 });
    if (!read(SEEN, false)) { write(SEEN, true); openSheet(item, opener); } else { toast(item); }
    return true;
  }

  // ── Alerts (server side) ───────────────────────────────────────────────
  const miniItems = () => items.map((i) => ({ key: i.key, id: i.id, sku: i.sku, name: i.name, price: i.price, image: i.image, url: i.url }));
  let syncTimer = null;
  function scheduleSync() {
    if (!(alerts && alerts.on && alerts.token)) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      fetch('/api/alerts/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: alerts.token, items: miniItems() }) }).catch(() => {});
    }, 800);
  }
  async function subscribe(d) {
    const res = await fetch('/api/alerts/subscribe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: d.name || '', email: d.email || '', phone: d.phone || '', token: alerts && alerts.token, items: miniItems() }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'Could not turn on alerts');
    alerts = { on: true, name: d.name || '', email: j.email || d.email || '', phone: j.phone || d.phone || '', token: j.token };
    write(ALERTS, alerts); emit();
    if (root.bbTrack) root.bbTrack('alerts_on', { email: !!alerts.email, phone: !!alerts.phone });
    return alerts;
  }
  async function unsubscribe() {
    const t = alerts && alerts.token;
    alerts = null; write(ALERTS, null); emit();
    if (t) await fetch('/api/alerts/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t }) }).catch(() => {});
  }
  const getAlerts = () => (alerts && alerts.on ? alerts : null);

  // ── Toast: slides up for about four seconds ────────────────────────────
  let toastEl = null, toastTimer = null;
  function toast(item) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'bb bb-savetoast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
      toastEl.addEventListener('mouseenter', () => clearTimeout(toastTimer));
      toastEl.addEventListener('mouseleave', hideSoon);
      toastEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-undo]')) { remove(toastEl._key); hideToast(); }
        if (e.target.closest('[data-view]')) hideToast();
      });
    }
    const on = !!getAlerts();
    toastEl._key = item.key;
    toastEl.innerHTML = `${item.image ? `<img src="${esc(item.image)}" alt="" width="30" height="40">` : ''}
      <div class="bb-savetoast__text"><span>${on ? 'Saved · alerts on' : 'Saved'}</span><span class="bb-savetoast__sub">${on ? 'We’ll tell you if it runs low or goes on sale' : esc(item.name)}</span></div>
      <button class="bb-button bb-button--text" type="button" data-undo>Undo</button>
      <a class="bb-button bb-button--text" href="/saved" data-view>View</a>`;
    toastEl.classList.add('is-open');
    hideSoon();
  }
  function hideSoon() { clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 4200); }
  function hideToast() { if (toastEl) toastEl.classList.remove('is-open'); }

  // ── The "Saved" sheet: opens on the very first heart tap ───────────────
  let layer = null, handle = null;
  function openSheet(item, opener) {
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'bb bb-layer';
      layer.hidden = true;
      document.body.appendChild(layer);
    }
    const form = `
    <div class="bb-sheet__body">
      ${item ? `<div class="bb-savesheet__item">
        ${item.image ? `<img src="${esc(item.image)}" alt="" width="48" height="64">` : ''}
        <div><span>${esc(item.name)}</span><span class="meta">Added to your saved items</span></div>
        <a class="bb-button bb-button--text" href="/saved">View</a>
      </div>` : ''}
      <div class="bb-savesheet__pitch">
        <div><span class="bb-eyebrow">Don’t miss out</span><span class="bb-savesheet__headline">${item ? `Get a heads-up on this ${/bag|clutch|backpack/i.test(item.name) ? 'bag' : 'piece'}` : 'Get a heads-up on what you save'}</span></div>
        <div class="bb-savesheet__perk"><span>${ICON.low}</span><div><strong>Before it sells out</strong><span class="meta">We tell you when only a few are left.</span></div></div>
        <div class="bb-savesheet__perk"><span>${ICON.tag}</span><div><strong>When the price drops</strong><span class="meta">Be first to know when it goes on sale.</span></div></div>
      </div>
      <form class="bb-savesheet__form" id="bbAlertForm" novalidate>
        <div class="bb-field"><label class="bb-field__label" for="s-name">Name <span class="bb-co__opt">(optional)</span></label><input class="bb-input" id="s-name" type="text" autocomplete="given-name" placeholder="So we know what to call you"></div>
        <div class="bb-field"><label class="bb-field__label" for="s-email">Email</label><input class="bb-input" id="s-email" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com"></div>
        <div class="bb-field"><label class="bb-field__label" for="s-phone">WhatsApp number</label><input class="bb-input" id="s-phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="07XX XXX XXX"></div>
        <div class="meta bb-savesheet__fine">${ICON.info}<span>Add an email or a WhatsApp number to get alerts. We only message you about items you save, and you can stop anytime.</span></div>
        <p class="bb-pdp__err" id="bbAlertErr" role="alert"></p>
      </form>
    </div>
    <div class="bb-sheet__foot">
      <button class="bb-button bb-button--primary" type="button" id="bbAlertOn">Turn on alerts</button>
      <button class="bb-button bb-button--text" type="button" data-dialog-close>Not now, just save it</button>
    </div>`;
    layer.innerHTML = `<div class="bb-scrim" data-dialog-close></div>
      <div class="bb-sheet" role="dialog" aria-modal="true" aria-labelledby="bbSaveTitle" style="max-height:94%">
        <div class="bb-sheet__handle" aria-hidden="true"></div>
        <div class="bb-sheet__head"><h2 class="bb-sheet__title bb-sheet__title--serif" id="bbSaveTitle"><span class="bb-savesheet__heart">${ICON.heart}</span>${item ? 'Saved' : 'Alerts'}</h2><button class="bb-icon-btn" type="button" data-dialog-close aria-label="Close">${ICON.close}</button></div>
        <div id="bbSaveBody">${form}</div>
      </div>`;
    const sheet = layer.querySelector('.bb-sheet');
    handle = BBDialog.open(layer, { dialog: sheet, opener, onClose() { handle = null; } });

    const err = layer.querySelector('#bbAlertErr');
    const turnOn = async () => {
      const d = { name: layer.querySelector('#s-name').value.trim(), email: layer.querySelector('#s-email').value.trim(), phone: layer.querySelector('#s-phone').value.trim() };
      err.textContent = '';
      if (!d.email && !d.phone) { err.textContent = 'Add an email or a WhatsApp number to turn on alerts.'; return; }
      if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) { err.textContent = 'That email address does not look right.'; return; }
      if (d.phone && !/^(\+?254|0)[17]\d{8}$/.test(d.phone.replace(/[\s-]/g, ''))) { err.textContent = 'Use a Kenyan number like 0712 345 678.'; return; }
      const btn = layer.querySelector('#bbAlertOn'); btn.disabled = true;
      try {
        await subscribe(d);
        layer.querySelector('#bbSaveBody').innerHTML = `
          <div class="bb-sheet__body bb-savesheet__done">
            <span class="bb-savesheet__badge">${ICON.bell}</span>
            <span class="bb-savesheet__headline">You’re on the list</span>
            <p>We’ll message you if ${item ? `the ${esc(item.name)}` : 'something you saved'} runs low or goes on sale. Alerts are on for everything you save from now on.</p>
          </div>
          <div class="bb-sheet__foot"><a class="bb-button bb-button--primary bb-button--block" href="/saved">View saved items</a><button class="bb-button bb-button--text" type="button" data-dialog-close>Keep shopping</button></div>`;
      } catch (e) { err.textContent = e.message || 'Could not turn on alerts. Please try again.'; btn.disabled = false; }
    };
    layer.querySelector('#bbAlertOn').addEventListener('click', turnOn);
    layer.querySelector('#bbAlertForm').addEventListener('submit', (e) => { e.preventDefault(); turnOn(); });
  }
  const closeSheet = () => { if (handle) handle.close(); };

  // Change the details alerts go to, or turn them off (from the Saved items page)
  function openEdit(opener) {
    const a = getAlerts();
    if (!a) { openSheet(null, opener); return; }
    if (!layer) { layer = document.createElement('div'); layer.className = 'bb bb-layer'; layer.hidden = true; document.body.appendChild(layer); }
    layer.innerHTML = `<div class="bb-scrim" data-dialog-close></div>
      <div class="bb-sheet" role="dialog" aria-modal="true" aria-labelledby="bbSaveTitle">
        <div class="bb-sheet__handle" aria-hidden="true"></div>
        <div class="bb-sheet__head"><h2 class="bb-sheet__title bb-sheet__title--serif" id="bbSaveTitle">Alert details</h2><button class="bb-icon-btn" type="button" data-dialog-close aria-label="Close">${ICON.close}</button></div>
        <div class="bb-sheet__body">
          <form class="bb-savesheet__form" id="bbAlertForm" novalidate>
            <div class="bb-field"><label class="bb-field__label" for="s-name">Name <span class="bb-co__opt">(optional)</span></label><input class="bb-input" id="s-name" type="text" value="${esc(a.name)}" autocomplete="given-name"></div>
            <div class="bb-field"><label class="bb-field__label" for="s-email">Email</label><input class="bb-input" id="s-email" type="email" value="${esc(a.email)}" autocomplete="email" inputmode="email"></div>
            <div class="bb-field"><label class="bb-field__label" for="s-phone">WhatsApp number</label><input class="bb-input" id="s-phone" type="tel" value="${esc(a.phone)}" autocomplete="tel" inputmode="tel"></div>
            <p class="bb-pdp__err" id="bbAlertErr" role="alert"></p>
          </form>
        </div>
        <div class="bb-sheet__foot"><button class="bb-button bb-button--primary" type="button" id="bbAlertOn">Save changes</button><button class="bb-button bb-button--text" type="button" id="bbAlertOff">Turn off alerts</button></div>
      </div>`;
    handle = BBDialog.open(layer, { dialog: layer.querySelector('.bb-sheet'), opener, onClose() { handle = null; } });
    const err = layer.querySelector('#bbAlertErr');
    layer.querySelector('#bbAlertOn').addEventListener('click', async () => {
      const d = { name: layer.querySelector('#s-name').value.trim(), email: layer.querySelector('#s-email').value.trim(), phone: layer.querySelector('#s-phone').value.trim() };
      if (!d.email && !d.phone) { err.textContent = 'Keep at least an email or a WhatsApp number, or turn alerts off.'; return; }
      try { await subscribe(d); closeSheet(); } catch (e) { err.textContent = e.message; }
    });
    layer.querySelector('#bbAlertOff').addEventListener('click', async () => { await unsubscribe(); closeSheet(); });
  }

  // ── Hearts and counts stay in step with the list ───────────────────────
  function syncUi() {
    document.querySelectorAll('[data-bb-wish]').forEach((b) => {
      const card = b.closest('[data-card-key]');
      if (card) b.setAttribute('aria-pressed', String(has(decodeURIComponent(card.dataset.cardKey))));
    });
    document.querySelectorAll('[data-bb-saved-count]').forEach((el) => { el.textContent = items.length ? `(${items.length})` : ''; });
  }
  document.addEventListener('bbsaved:change', syncUi);
  document.addEventListener('DOMContentLoaded', syncUi);
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { items = read(KEY, []); emit(); }
    if (e.key === ALERTS) { alerts = read(ALERTS, null); emit(); }
  });

  root.BBSaved = { toggle, has, all, remove, count, alerts: getAlerts, subscribe, unsubscribe, openSheet, openAlerts: (o) => openSheet(null, o), openEdit, closeSheet, ICON, toItem };
})(window);
