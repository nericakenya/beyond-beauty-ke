/**
 * Gift card builder and request-sent page (page: /gift-cards).
 * The card is built here, the server creates the request and returns the WhatsApp message and link.
 * Nothing is paid on the site. Names and messages are kept only in this browser tab (sessionStorage).
 */
(function () {
  const $ = (id) => document.getElementById(id);
  const G = window.BBGiftCard;
  let cfg = null;
  const state = { design: 'signature', amount: null, to: '', from: '', message: '', phone: '' };
  let started = false, sending = false;

  const track = (name, data) => { if (window.bbTrack) window.bbTrack(name, data); };
  const band = (n) => (n < 3000 ? 'under_3000' : n < 10000 ? '3000_9999' : n < 25000 ? '10000_24999' : '25000_plus');

  function validAmount(v) {
    const n = Number(String(v).replace(/[,\s]/g, ''));
    return Number.isInteger(n) && n >= cfg.minAmount && n <= cfg.maxAmount && n % cfg.step === 0 ? n : null;
  }
  function validPhone(v) {
    let d = String(v || '').replace(/[\s\-().]/g, '').replace(/^\+/, '');
    if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d;
    return /^254[17]\d{8}$/.test(d);
  }

  function setError(field, msg) {
    const wrap = $('f-' + field), err = $('e-' + field), input = wrap.querySelector('input,textarea');
    wrap.classList.toggle('bb-field--error', !!msg);
    err.textContent = msg || '';
    if (input) { if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
    return !msg;
  }
  const rules = {
    amount: () => setError('amount', validAmount($('amount').value) ? '' : 'Enter KSh 1,000 to 50,000, in steps of 100.'),
    to: () => setError('to', !state.to.trim() ? 'Enter who the card is for.' : state.to.trim().length > cfg.nameMax ? `Up to ${cfg.nameMax} characters.` : ''),
    from: () => setError('from', !state.from.trim() ? 'Enter who the card is from.' : state.from.trim().length > cfg.nameMax ? `Up to ${cfg.nameMax} characters.` : ''),
    message: () => setError('message', state.message.length > cfg.messageMax ? `Keep your message to ${cfg.messageMax} characters.` : ''),
    phone: () => setError('phone', validPhone(state.phone) ? '' : 'Enter a Kenyan mobile number, like 0712 345 678.'),
  };

  function preview() {
    G.draw($('card'), state, cfg.designs);
    $('designName').textContent = cfg.designs[state.design].name;
    $('amountLabel').textContent = state.amount ? G.ksh(state.amount) : 'KSh —';
    $('total').textContent = state.amount ? G.ksh(state.amount) : 'KSh —';
    $('count').textContent = `${state.message.length}/${cfg.messageMax}`;
  }
  function touched() { if (!started) { started = true; track('gift_card_builder_start', { design: state.design }); } }

  function buildDesigns() {
    $('designs').innerHTML = Object.entries(cfg.designs).map(([k, d]) =>
      `<button type="button" class="bb-gc__design" role="radio" aria-checked="${k === state.design}" data-design="${k}" style="--gc-bg:url('${d.image}')"><span class="bb-gc__thumb"></span><span>${G.esc(d.name)}</span><small>${G.esc(d.blurb)}</small></button>`).join('');
    $('designs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-design]'); if (!b) return;
      touched(); state.design = b.dataset.design;
      $('designs').querySelectorAll('[data-design]').forEach((x) => x.setAttribute('aria-checked', x === b));
      preview();
    });
  }
  function buildChips() {
    $('chips').innerHTML = cfg.quickPicks.map((n) => `<button type="button" class="bb-gc__chip" role="radio" aria-checked="false" data-amt="${n}">${n.toLocaleString('en-KE')}</button>`).join('');
    $('chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-amt]'); if (!b) return;
      touched(); $('amount').value = b.dataset.amt; onAmount(true);
    });
  }
  function onAmount(fromChip) {
    const n = validAmount($('amount').value);
    state.amount = n;
    $('chips').querySelectorAll('[data-amt]').forEach((x) => x.setAttribute('aria-checked', n === Number(x.dataset.amt)));
    if (fromChip || $('f-amount').classList.contains('bb-field--error')) rules.amount();
    preview();
  }

  function wire() {
    $('amount').addEventListener('input', () => { touched(); onAmount(false); });
    $('amount').addEventListener('blur', () => { if ($('amount').value) rules.amount(); });
    for (const f of ['to', 'from', 'message', 'phone']) {
      const el = $(f);
      el.addEventListener('input', () => { touched(); state[f] = el.value; if ($('f-' + f).classList.contains('bb-field--error')) rules[f](); preview(); });
      el.addEventListener('blur', () => { if (el.value || f === 'to' || f === 'from') { if (el.value || started) rules[f](); } });
    }
    $('form').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  }

  async function send() {
    if (sending) return;
    $('formError').textContent = '';
    const order = ['amount', 'to', 'from', 'message', 'phone'];
    const bad = order.filter((f) => !rules[f]());
    if (bad.length) { $(bad[0]).focus(); return; }
    sending = true; $('send').disabled = true; $('send').setAttribute('aria-busy', 'true');
    const payload = { design: state.design, amount: state.amount, to: state.to, from: state.from, message: state.message, phone: state.phone };
    try {
      const res = await fetch('/api/gift-cards/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) {
        track('gift_card_request_sent', { design: state.design, amount_band: band(state.amount) });
        const sent = { ref: out.ref, url: out.whatsappUrl, card: { design: state.design, amount: state.amount, to: state.to.trim(), from: state.from.trim(), message: state.message.trim() } };
        try { sessionStorage.setItem('bb_gc_sent', JSON.stringify(sent)); } catch (e) {}
        showSent(sent, true);
        window.open(sent.url, '_blank', 'noopener');
        return;
      }
      if (out.errors) { Object.keys(out.errors).forEach((f) => $('f-' + f) && setError(f, out.errors[f])); const f = order.find((x) => out.errors[x]); if (f) $(f).focus(); }
      else $('formError').textContent = out.error || 'Something went wrong. Please try again.';
    } catch (e) {
      $('formError').textContent = 'We couldn’t reach the server. Check your connection and try again.';
    } finally { sending = false; $('send').disabled = false; $('send').removeAttribute('aria-busy'); }
  }

  function showSent(s, fresh) {
    G.draw($('sentCard'), s.card, cfg.designs);
    $('sentRef').textContent = s.ref;
    $('again').href = s.url;
    $('builder').hidden = true; $('sent').hidden = false;
    if (fresh) history.replaceState(null, '', '#sent');
    window.scrollTo(0, 0);
    $('sentTitle').focus();
  }

  async function init() {
    try { cfg = await (await fetch('/api/gift-cards/config')).json(); } catch (e) { cfg = null; }
    if (!cfg || !cfg.designs) { $('builder').hidden = true; $('unavailable').hidden = false; return; }
    $('amount').setAttribute('placeholder', '5,000');
    buildDesigns(); buildChips(); wire(); preview();
    $('hint-amount').textContent = `From KSh ${cfg.minAmount.toLocaleString('en-KE')} to KSh ${cfg.maxAmount.toLocaleString('en-KE')}, in steps of ${cfg.step}.`;
    if (location.hash === '#sent') { try { const s = JSON.parse(sessionStorage.getItem('bb_gc_sent')); if (s && s.ref) showSent(s, false); } catch (e) {} }
  }
  init();
})();
