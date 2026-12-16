/**
 * Gift card face. One renderer for the builder, the request-sent page and the redeem page.
 * The text layout is code; the artwork is an image from the design config (swap it without touching layout).
 *   BBGiftCard.draw(el, { design, amount, to, from, message, code, validText }, designs)
 */
(function (root) {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ksh = (n) => 'KSh ' + Number(n).toLocaleString('en-KE');

  function draw(el, d, designs) {
    const dz = (designs && designs[d.design]) || { image: '', accent: '#b5853a', text: '#0e0e0e' };
    el.className = 'bb-gcard';
    el.style.setProperty('--gc-bg', dz.image ? `url("${dz.image}")` : 'none');
    el.style.setProperty('--gc-accent', dz.accent);
    el.style.setProperty('--gc-amount', dz.amount || dz.accent);
    el.style.setProperty('--gc-text', dz.text);
    const msg = (d.message || '').trim();
    el.innerHTML = `<div class="bb-gcard__in">
        <div class="bb-gcard__tag">Gift card</div>
        <div class="bb-gcard__amount">${d.amount ? esc(ksh(d.amount)) : 'KSh —'}</div>
        <div class="bb-gcard__for">${d.to ? 'For ' + esc(d.to) : 'For someone special'}</div>
        ${msg ? `<div class="bb-gcard__msg">“${esc(msg)}”</div>` : ''}
        ${d.from ? `<div class="bb-gcard__from">With love, ${esc(d.from)}</div>` : ''}
        <div class="bb-gcard__foot">
          <div><small>Gift code</small><span class="bb-gcard__code">${esc(d.code || 'BB-••••-••••')}</span></div>
          <div class="bb-gcard__valid">${esc(d.validText || 'Valid 12 months from issue')}<br>beyondbeauty.co.ke</div>
        </div></div>`;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `Gift card${d.amount ? ' of ' + ksh(d.amount) : ''}${d.to ? ' for ' + d.to : ''}`);
  }
  root.BBGiftCard = { draw, esc, ksh };
})(window);
