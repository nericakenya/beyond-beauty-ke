/**
 * Gift card code at checkout. The page owns its totals; this module owns the code field and the card's share of the order.
 *
 *   BBGiftCheckout.init({ getGrand, onChange })   getGrand() = order total (subtotal + delivery); onChange() = page should re-render
 *   BBGiftCheckout.applied()                      { code, masked, used, left, toPay } or null
 *   BBGiftCheckout.rows(fmt)                      summary rows to show above the total
 *   BBGiftCheckout.hold(orderRef, grand)          promise: reserves the money when the order is sent
 *
 * The code stays on this device (localStorage) so it is added at checkout automatically after redeeming.
 * It is only ever sent in a POST body: never in a URL, a query string or an analytics event.
 * The box does not appear at all unless the server says gift cards are on.
 */
(function (root) {
  const KEY = 'bb_gc_code';
  const GENERIC = "This code isn't valid. Check it and try again.";
  // Typed in any case, with spaces or no hyphens → BB-XXXX-XXXX (same alphabet as the server: no 0, O, 1, I, L)
  const tidy = (v) => { const c = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^BB[A-HJKMN-Z2-9]{8}$/.test(c) ? `BB-${c.slice(2, 6)}-${c.slice(6)}` : null; };
  let cfg = null, st = { code: null, quote: null }, busy = false, lastTotal = null;
  const $ = (id) => document.getElementById(id);
  const track = (n) => { if (root.bbTrack) root.bbTrack(n, {}); };
  const store = { get: () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } }, set: (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} } };
  const device = () => { try { let d = localStorage.getItem('bb_device'); if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); localStorage.setItem('bb_device', d); } return d; } catch (e) { return ''; } };

  async function post(path, body) {
    const r = await fetch('/api/gift-cards/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-BB-Device': device() }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => ({ ok: false, error: GENERIC }));
    return out;
  }

  const applied = () => (st.quote && st.quote.ok ? { code: st.code, masked: st.quote.maskedCode, used: st.quote.used, left: st.quote.left, toPay: st.quote.toPay } : null);

  function paint(msg) {
    const box = $('giftCardBox'); if (!box) return;
    const a = applied();
    const fmt = root.fmt || ((n) => 'KSh ' + Number(n).toLocaleString('en-KE'));
    box.querySelector('[data-gc-form]').hidden = !!a;
    const ok = box.querySelector('[data-gc-ok]');
    ok.hidden = !a;
    if (a) ok.querySelector('[data-gc-text]').textContent = `Gift card ${a.masked} applied. ${fmt(a.used)} used, ${fmt(a.left)} left on the card.`;
    const err = box.querySelector('[data-gc-err]');
    err.textContent = msg || '';
    box.querySelector('input').toggleAttribute('aria-invalid', !!msg);
    box.querySelector('[data-gc-field]').classList.toggle('bb-field--error', !!msg);
  }

  async function requote(total) {
    if (!st.code || !total) return;
    const out = await post('quote', { code: st.code, total });
    const before = applied();
    if (out.ok) st.quote = out; else { st.quote = null; store.set(null); st.code = null; }
    paint(out.ok ? '' : out.error);
    const after = applied();
    if (!before !== !after || (before && after && before.used !== after.used)) cfg.onChange();
  }

  async function apply(raw, auto) {
    if (busy) return;
    const code = tidy(raw);
    if (!String(raw || '').trim()) { paint('Enter your gift card code.'); return; }
    if (!code) { if (!auto) { track('gift_card_code_failed'); paint(GENERIC); } return; }
    busy = true; $('gcApply').disabled = true;
    try {
      const total = cfg.getGrand();
      const out = await post('quote', { code, total: total > 0 ? total : 1 });
      if (out.ok) { st = { code, quote: out }; lastTotal = total; store.set(code); track('gift_card_code_applied'); paint(''); cfg.onChange(); }
      else { if (!auto) track('gift_card_code_failed'); st = { code: null, quote: null }; if (auto) store.set(null); paint(auto ? '' : (out.error || GENERIC)); }
    } catch (e) { paint('We couldn’t check that code. Try again.'); }
    finally { busy = false; $('gcApply').disabled = false; }
  }

  function remove() { st = { code: null, quote: null }; store.set(null); $('gcInput').value = ''; paint(''); cfg.onChange(); $('gcInput').focus(); }

  function mount(host) {
    host.innerHTML = `<div class="bb-field" data-gc-field>
        <div data-gc-form>
          <label class="bb-field__label" for="gcInput">Gift card code</label>
          <div class="bb-notify__row" style="margin-top:6px">
            <input class="bb-input" id="gcInput" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="BB-XXXX-XXXX" aria-describedby="gcErr">
            <button class="bb-button bb-button--outline" id="gcApply" type="button">Apply</button>
          </div>
        </div>
        <div data-gc-ok hidden style="display:flex;justify-content:space-between;gap:12px;align-items:baseline"><span data-gc-text></span><button type="button" class="bb-button bb-button--text" id="gcRemove">Remove</button></div>
        <div class="bb-field__hint" data-gc-err id="gcErr" role="alert"></div>
        <p class="bb-field__hint">Your gift card balance is held for this order and used when our sales team confirms it.</p>
      </div>`;
    $('gcApply').addEventListener('click', () => apply($('gcInput').value));
    $('gcInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply($('gcInput').value); } });
    $('gcRemove').addEventListener('click', remove);
  }

  async function init(c) {
    cfg = c;
    try { const r = await fetch('/api/gift-cards/config'); if (!r.ok) return; await r.json(); } catch (e) { return; }
    const host = $('giftCardBox'); if (!host) return;
    host.hidden = false; mount(host);
    const saved = store.get();
    if (saved && tidy(saved)) { $('gcInput').value = tidy(saved); apply(saved, true); } else if (saved) store.set(null);
  }

  // Called by the page each time it re-renders, with the current order total.
  function refresh(total) { if (cfg && st.code && total !== lastTotal && !busy) { lastTotal = total; requote(total); } else if (cfg) lastTotal = total; }

  function rows(fmt) {
    const a = applied(); if (!a) return { lines: '', toPay: null };
    const grand = cfg.getGrand();
    const used = Math.min(a.used, grand);
    return { used, toPay: grand - used, lines: `<div><span>Gift card ${a.masked}</span><span>−${fmt(used)}</span></div>` };
  }

  // Order sent: reserve the money. If the balance changed since "Apply", say so instead of sending a wrong total.
  async function hold(orderRef, total) {
    const a = applied(); if (!a) return { ok: true, held: 0 };
    const out = await post('hold', { code: st.code, orderRef, total });
    if (!out.ok) { st = { code: null, quote: null }; store.set(null); paint(out.error || GENERIC); cfg.onChange(); return { ok: false }; }
    if (out.held !== a.used) { st.quote = { ...st.quote, used: out.held, toPay: total - out.held }; paint('Your gift card balance changed. Check the total, then send your order.'); cfg.onChange(); return { ok: false }; }
    return { ok: true, held: out.held, code: st.code };
  }

  root.BBGiftCheckout = { init, applied, rows, refresh, hold };
})(window);
