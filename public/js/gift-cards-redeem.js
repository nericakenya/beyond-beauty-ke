/**
 * Redeem page (/gift-cards/redeem). The code is typed or pasted here and sent in a POST body, never in the address.
 * A valid code is saved on this device so checkout adds it automatically.
 */
(function () {
  const $ = (id) => document.getElementById(id);
  const G = window.BBGiftCard;
  const GENERIC = "This code isn't valid. Check it and try again.";
  const tidy = (v) => { const c = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^BB[A-HJKMN-Z2-9]{8}$/.test(c) ? `BB-${c.slice(2, 6)}-${c.slice(6)}` : null; };
  const device = () => { try { let d = localStorage.getItem('bb_device'); if (!d) { d = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(); localStorage.setItem('bb_device', d); } return d; } catch (e) { return ''; } };
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  // Nairobi dates (UTC+3, no daylight saving), the same as the card image
  const date = (iso) => { const d = new Date(new Date(iso).getTime() + 3 * 3600 * 1000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  let designs = null, busy = false;

  function setError(msg) {
    $('e-code').textContent = msg || '';
    $('f-code').classList.toggle('bb-field--error', !!msg);
    if (msg) $('code').setAttribute('aria-invalid', 'true'); else $('code').removeAttribute('aria-invalid');
  }

  async function gifts() {
    try {
      const list = await (await fetch('/api/products?cards=1')).json();
      const cheap = (Array.isArray(list) ? list : []).filter((p) => p.price && p.price < 5000 && p.in_stock !== false && !p.sold_out).slice(0, 8);
      if (!cheap.length || !window.BBCard) return;
      $('giftRow').innerHTML = cheap.map((p) => `<div class="bb-gc__gift">${BBCard.html(p)}</div>`).join('');
      $('gifts').hidden = false;
    } catch (e) {}
  }

  async function check(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    const code = tidy($('code').value);
    if (!$('code').value.trim()) return setError('Enter your gift card code.');
    if (!code) return setError(GENERIC);
    busy = true; $('check').disabled = true;
    try {
      const r = await fetch('/api/gift-cards/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-BB-Device': device() }, body: JSON.stringify({ code }) });
      const out = await r.json().catch(() => ({ ok: false, error: GENERIC }));
      if (!out.ok) { $('result').hidden = true; return setError(out.error || GENERIC); }
      const c = out.card;
      try { localStorage.setItem('bb_gc_code', c.code); } catch (x) {}
      G.draw($('resultCard'), { design: c.design, amount: c.balance, to: c.to, code: c.code, validText: 'Valid until ' + date(c.expiresAt) }, designs);
      $('hello').textContent = `${c.to}, you have ${G.ksh(c.balance)} to spend`;
      $('shownCode').textContent = c.code;
      $('validUntil').textContent = `Valid until ${date(c.expiresAt)}.`;
      $('result').hidden = false;
      $('hello').focus();
      gifts();
    } catch (x) { setError('We couldn’t check that code. Try again.'); }
    finally { busy = false; $('check').disabled = false; }
  }

  async function init() {
    try { const cfg = await (await fetch('/api/gift-cards/config')).json(); designs = cfg.designs; } catch (e) {}
    $('redeemForm').addEventListener('submit', check);
    $('copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('shownCode').textContent); $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy'; }, 2000); } catch (e) {}
    });
  }
  init();
})();
