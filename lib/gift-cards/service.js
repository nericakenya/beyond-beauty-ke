// Gift card operations. All money movement goes through ledger rows, one writer at a time per card.
//
// Why this is safe on Airtable (which has no transactions):
//  1. Every operation on a card runs inside that card's lock, so two requests in this process queue up.
//  2. A hold is written, then the card's ledger is re-read and replayed in time order. If the balance did
//     not cover the hold at its turn (a second process raced us), the hold is released and refused.
//  3. Only this service writes the ledger. The admin page and the WhatsApp agent call the site's API.
const cfg = require('./config');
const rules = require('./rules');
const L = require('./ledger');

const NOT_VALID = { ok: false, error: 'This code isn\'t valid. Check it and try again.' };

function createService(store, opts = {}) {
  const now = opts.now || (() => Date.now());
  const holdMs = () => (opts.holdHours || cfg.holdHours) * 3600 * 1000;

  // One lock per key; a failed task never blocks the next one.
  const tails = new Map();
  function withLock(key, fn) {
    const prev = tails.get(key) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    tails.set(key, tail);
    tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
    return run;
  }

  async function view(card) {
    const rows = await store.rowsFor(card.id);
    const t = now();
    return shape(card, rows);
  }
  function shape(card, rows) {
    const t = now();
    const open = L.openHolds(rows, t, Infinity).map((h) => ({ ...h, expired: t - new Date(h.at).getTime() > holdMs() }));
    return { ...card, status: L.statusOf(card, rows, t), balance: L.balanceOf(rows), held: L.heldOf(rows, t, holdMs()), available: L.availableOf(rows, t, holdMs()), holds: open, ledger: L.order(rows) };
  }

  // Admin list: one read of all cards and one of the whole ledger (not one read per card).
  // filter: { status, q }. q matches ref, names, buyer number, or the last four characters of the code.
  async function list({ status, q } = {}) {
    const [cards, rows] = await Promise.all([store.listCards(), store.allRows()]);
    const byCard = new Map();
    rows.forEach((r) => { if (!byCard.has(r.cardId)) byCard.set(r.cardId, []); byCard.get(r.cardId).push(r); });
    const needle = String(q || '').trim().toLowerCase();
    const digits = needle.replace(/[\s+()-]/g, ''); // "0722 111" and "+254 722 111" both find +254722111222
    return cards.map((c) => shape(c, byCard.get(c.id) || []))
      .filter((v) => !status || v.status === status)
      .filter((v) => !needle || [v.ref, v.to, v.from].some((x) => x && String(x).toLowerCase().includes(needle))
        || (digits.length >= 3 && v.phone && [v.phone.slice(1), '0' + v.phone.slice(4)].some((x) => x.includes(digits.replace(/^\+/, ''))))
        || (v.code && needle.length >= 4 && v.code.toLowerCase().replace(/-/g, '').endsWith(needle.replace(/-/g, ''))))
      .map(({ ledger, ...rest }) => rest);
  }

  // ── Requests ──
  async function createRequest(input) {
    const v = rules.validateRequest(input);
    if (!v.ok) return { ok: false, errors: v.errors };
    const year = new Date(now()).getUTCFullYear();
    return withLock('ref', async () => {
      let seq = (await store.maxSeq(year)) + 1;
      let ref = rules.formatRef(year, seq);
      const card = await store.createCard({ ref, seq, year, design: v.value.design, faceValue: v.value.amount, status: 'Requested', to: v.value.to, from: v.value.from, message: v.value.message, phone: v.value.phone });
      // Another process may have taken the same number a moment ago: the earlier record keeps it.
      if ((await store.countRef(ref)) > 1) {
        seq = (await store.maxSeq(year)) + 1; ref = rules.formatRef(year, seq);
        await store.updateCard(card.id, { ref, seq }); card.ref = ref; card.seq = seq;
      }
      return { ok: true, ref: card.ref, id: card.id, value: v.value };
    });
  }

  const PRE_ISSUE = ['Requested', 'Awaiting payment'];

  function setPreIssueStatus(id, status, who) {
    return withLock(id, async () => {
      const card = await store.getCard(id);
      if (!card) return { ok: false, error: 'Card not found.' };
      const allowed = { 'Awaiting payment': ['Requested'], Cancelled: PRE_ISSUE };
      if (!allowed[status] || !allowed[status].includes(card.status)) return { ok: false, error: `A card that is ${card.status} can't move to ${status}.` };
      await store.updateCard(id, { status });
      return { ok: true };
    });
  }


  // The buyer says they have paid (Joy writes this from the chat). Unverified: it never issues anything,
  // it only gives the sales team the details to check against the till.
  function logPaymentClaim(id, { mpesaCode, amount, payerName, who }) {
    return withLock(id, async () => {
      const card = await store.getCard(id);
      if (!card) return { ok: false, error: 'Card not found.' };
      if (!PRE_ISSUE.includes(card.status)) return { ok: false, error: `This request is already ${card.status}.` };
      const mp = String(mpesaCode || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{8,12}$/.test(mp)) return { ok: false, error: 'That does not look like an M-Pesa code (8 to 12 letters and numbers).' };
      const paid = Number(amount);
      const mismatch = Number.isFinite(paid) && paid !== card.faceValue ? `The message shows ${rules.formatKsh(paid)} but the card is ${rules.formatKsh(card.faceValue)}.` : null;
      const dup = await store.findByMpesa(mp);
      const duplicate = dup && dup.id !== id ? `That M-Pesa code was already used for ${dup.ref}.` : null;
      const line = `${mp} · ${Number.isFinite(paid) ? rules.formatKsh(paid) : 'amount ?'} · ${String(payerName || 'payer ?').slice(0, 60)} · reported ${new Date(now()).toISOString()} by ${who || 'agent'}`;
      await store.updateCard(id, { claim: line });
      return { ok: true, ref: card.ref, mpesaCode: mp, mismatch, duplicate };
    });
  }

  // ── Issue (after the sales team has seen the M-Pesa payment) ──
  function issueCard(id, { mpesaCode, who }) {
    return withLock(id, async () => {
      const card = await store.getCard(id);
      if (!card) return { ok: false, error: 'Card not found.' };
      if (!PRE_ISSUE.includes(card.status)) return { ok: false, error: `This request is already ${card.status}.` };
      const mp = String(mpesaCode || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{8,12}$/.test(mp)) return { ok: false, error: 'Enter the M-Pesa confirmation code, for example SLK4J7XQ2P.' };
      const dup = await store.findByMpesa(mp);
      if (dup && dup.id !== id) return { ok: false, error: `That M-Pesa code was already used for ${dup.ref}.` };
      let code;
      for (let i = 0; i < 20; i++) { const c = rules.generateCode(); if (!(await store.findByCode(c))) { code = c; break; } }
      if (!code) return { ok: false, error: 'Could not make a unique code. Try again.' };
      const issuedAt = new Date(now()).toISOString();
      // Ledger first: if the card update then fails, the issue row is orphaned but harmless (no code on the card).
      await store.addRow({ cardId: id, type: 'issue', amount: card.faceValue, orderRef: null, note: `M-Pesa ${mp}`, who: who || 'admin' });
      const updated = await store.updateCard(id, { code, status: 'Issued', mpesaCode: mp, issuedAt, expiresAt: rules.expiryFrom(issuedAt), issuedBy: who || 'admin' });
      return { ok: true, card: await view(updated) };
    });
  }

  // ── Redeem / checkout ──
  async function lookup(rawCode) {
    const code = rules.normaliseCode(rawCode);
    return code ? store.findByCode(code) : null;
  }

  // Write the expiry once a card is past its date with balance left.
  async function settleExpiry(card) {
    const rows = await store.rowsFor(card.id);
    if (card.status === 'Issued' && card.expiresAt && now() > new Date(card.expiresAt).getTime()) {
      const bal = L.balanceOf(rows);
      if (bal > 0) await store.addRow({ cardId: card.id, type: 'expire', amount: bal, note: 'Past valid-until date', who: 'system' });
      await store.updateCard(card.id, { status: 'Expired' });
      return { ...card, status: 'Expired' };
    }
    return card;
  }

  // Can this code be used? Same answer for unknown, expired, used and void: never say which.
  async function usable(rawCode) {
    const found = await lookup(rawCode);
    if (!found) return null;
    const card = await settleExpiry(found);
    const v = await view(card);
    if (!['Issued', 'Part used'].includes(v.status) || v.available <= 0) return null;
    return v;
  }

  // Redeem page: shows the card and its balance (the person holding the code is entitled to see it).
  async function redeem(rawCode) {
    const v = await usable(rawCode);
    if (!v) return NOT_VALID;
    return { ok: true, card: { design: v.design, to: v.to, code: v.code, maskedCode: rules.maskCode(v.code), balance: v.available, expiresAt: v.expiresAt } };
  }

  // Checkout "Apply": how much of the order this card would cover. Writes nothing.
  async function quote(rawCode, orderTotal) {
    const total = Number(orderTotal);
    if (!Number.isInteger(total) || total <= 0) return NOT_VALID;
    const v = await usable(rawCode);
    if (!v) return NOT_VALID;
    const used = Math.min(v.available, total);
    return { ok: true, maskedCode: rules.maskCode(v.code), used, left: v.available - used, toPay: total - used };
  }

  // Order sent to WhatsApp: reserve the amount. Calling again for the same order replaces the old hold.
  async function hold(rawCode, orderRef, orderTotal) {
    const total = Number(orderTotal);
    if (!/^[A-Za-z0-9-]{4,40}$/.test(String(orderRef || '')) || !Number.isInteger(total) || total <= 0) return NOT_VALID;
    const found = await lookup(rawCode);
    if (!found) return NOT_VALID;
    return withLock(found.id, async () => {
      const card = await settleExpiry(await store.getCard(found.id));
      let rows = await store.rowsFor(card.id);
      const status = L.statusOf(card, rows, now());
      if (!['Issued', 'Part used'].includes(status)) return NOT_VALID;
      if (L.openHolds(rows, now(), holdMs()).some((h) => h.orderRef === orderRef)) {
        await store.addRow({ cardId: card.id, type: 'release', amount: 0, orderRef, note: 'Replaced by a new hold', who: 'system' });
        rows = await store.rowsFor(card.id);
      }
      const amount = Math.min(L.availableOf(rows, now(), holdMs()), total);
      if (amount <= 0) return NOT_VALID;
      const row = await store.addRow({ cardId: card.id, type: 'hold', amount, orderRef, who: 'checkout' });
      const after = await store.rowsFor(card.id);
      if (!L.holdIsCovered(after, row.id, now(), holdMs())) {
        await store.addRow({ cardId: card.id, type: 'release', amount, orderRef, note: 'Refused: balance was taken by another order', who: 'system' });
        return NOT_VALID;
      }
      return { ok: true, held: amount, maskedCode: rules.maskCode(card.code), toPay: total - amount };
    });
  }

  // ── Sales team actions ──
  function confirmSpend(cardId, orderRef, { who, amount } = {}) {
    return withLock(cardId, async () => {
      const card = await store.getCard(cardId);
      if (!card) return { ok: false, error: 'Card not found.' };
      const rows = await store.rowsFor(cardId);
      // A hold that timed out is accepted if the money is still free.
      const pending = L.openHolds(rows, now(), Infinity).find((h) => h.orderRef === orderRef);
      if (!pending) return { ok: false, error: 'There is no open hold for that order.' };
      const spend = amount == null ? pending.amount : Number(amount);
      if (!Number.isInteger(spend) || spend <= 0 || spend > pending.amount) return { ok: false, error: `Spend must be between KSh 1 and KSh ${pending.amount}.` };
      const live = L.openHolds(rows, now(), holdMs()).some((h) => h.orderRef === orderRef);
      if (!live && L.availableOf(rows, now(), holdMs()) < spend) return { ok: false, error: 'The hold ran out and the balance is no longer free. Check the card before confirming.' };
      await store.addRow({ cardId, type: 'spend', amount: spend, orderRef, who: who || 'admin' });
      return { ok: true, card: await view(await store.getCard(cardId)) };
    });
  }

  function release(cardId, orderRef, { who, note } = {}) {
    return withLock(cardId, async () => {
      const rows = await store.rowsFor(cardId);
      const pending = L.openHolds(rows, now(), Infinity).find((h) => h.orderRef === orderRef);
      if (!pending) return { ok: false, error: 'There is no open hold for that order.' };
      await store.addRow({ cardId, type: 'release', amount: pending.amount, orderRef, note: note || 'Order cancelled', who: who || 'admin' });
      return { ok: true, card: await view(await store.getCard(cardId)) };
    });
  }

  function adjust(cardId, amount, note, who) {
    return withLock(cardId, async () => {
      const n = Number(amount);
      if (!Number.isInteger(n) || n === 0) return { ok: false, error: 'Enter a whole amount, positive or negative.' };
      if (!String(note || '').trim()) return { ok: false, error: 'Add a note saying why.' };
      const card = await store.getCard(cardId);
      if (!card) return { ok: false, error: 'Card not found.' };
      const rows = await store.rowsFor(cardId);
      if (!['Issued', 'Part used'].includes(L.statusOf(card, rows, now()))) return { ok: false, error: 'Only a card that can be used can be adjusted.' };
      if (L.balanceOf(rows) + n < 0) return { ok: false, error: 'That would take the balance below zero.' };
      await store.addRow({ cardId, type: 'adjust', amount: n, note: String(note).trim(), who: who || 'admin' });
      return { ok: true, card: await view(await store.getCard(cardId)) };
    });
  }

  function voidCard(cardId, note, who) {
    return withLock(cardId, async () => {
      const card = await store.getCard(cardId);
      if (!card) return { ok: false, error: 'Card not found.' };
      if (PRE_ISSUE.includes(card.status)) return { ok: false, error: 'Not issued yet. Cancel the request instead.' };
      if (['Void', 'Cancelled'].includes(card.status)) return { ok: false, error: `Already ${card.status}.` };
      if (!String(note || '').trim()) return { ok: false, error: 'Add a note saying why.' };
      const rows = await store.rowsFor(cardId);
      const bal = L.balanceOf(rows);
      if (bal > 0) await store.addRow({ cardId, type: 'void', amount: bal, note: String(note).trim(), who: who || 'admin' });
      await store.updateCard(cardId, { status: 'Void' });
      return { ok: true, card: await view(await store.getCard(cardId)) };
    });
  }

  return { list, logPaymentClaim, createRequest, setPreIssueStatus, issueCard, redeem, quote, hold, confirmSpend, release, adjust, voidCard, view, lookup, store };
}

module.exports = { createService, NOT_VALID };
