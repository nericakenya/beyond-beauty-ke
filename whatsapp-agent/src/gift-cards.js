// Gift cards, Joy's part. Joy runs the chat up to the payment: she recognises a "Gift Card Request",
// confirms the details, sends the M-Pesa instructions after a YES, and logs the buyer's M-Pesa message
// as an UNVERIFIED claim for the team. She never issues a card and never sees a code: Janet checks the
// till and issues from the shop's admin page, exactly like confirming an order payment.
//
// Everything goes through the shop's own API (the shop is the only writer of gift card records).
// Off unless GIFT_CARDS_ENABLED is set for Joy, so nothing changes until the feature is live on the site.
const { config } = require('./config');
const { notifyAdmins } = require('./notify');

const REF = /^GC-\d{4}-\d{5}$/;
const ksh = n => `KSh ${Number(n || 0).toLocaleString('en-KE')}`;

async function shop(path, { method = 'GET', body } = {}) {
  if (!config.shopAdminKey) throw new Error('SHOP_ADMIN_KEY is not set, so gift cards cannot be looked up');
  const res = await fetch(`${config.shopUrl}/api/gift-cards/admin${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-admin-key': config.shopAdminKey, 'x-admin-name': 'Joy' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const out = await res.json().catch(() => ({ ok: false, error: 'Unexpected answer from the shop.' }));
  if (res.status === 404 && !out.ok) return { ok: false, error: 'Gift cards are not switched on at the shop.' };
  return out;
}

// The request record for a reference, without any code (the shop leaves it out for agent reads).
async function load(ref) {
  const r = String(ref || '').trim().toUpperCase();
  if (!REF.test(r)) return { error: 'That is not a gift card reference. It looks like GC-2026-00042.' };
  const found = await shop(`/cards?q=${encodeURIComponent(r)}`);
  const hit = found.ok && (found.cards || []).find(c => c.ref === r);
  if (!hit) return { error: found.ok === false ? (found.error || 'Could not look that up.') : `No gift card request ${r}.` };
  const full = await shop(`/cards/${encodeURIComponent(hit.id)}?agent=1`);
  if (!full.ok) return { error: full.error || 'Could not load that request.' };
  return { card: full.card, replies: full.replies };
}

const digits = s => String(s || '').replace(/\D/g, '');
const samePhone = (a, b) => digits(a).slice(-9) === digits(b).slice(-9);
const reply = (replies, stage) => (replies.find(r => r.stage === stage) || {}).text || null;

const TOOLS = [
  {
    name: 'get_gift_card_request',
    description: 'Looks up a gift card request by its reference (GC-YYYY-NNNNN, from the "Ref:" line of a "Gift Card Request" message). The shop\'s record is the truth, not the customer\'s message. Returns the amount, who it is for and from, the message, the design, the status, whether the buyer\'s number matches this chat, and the exact confirm_message to send. It never returns a code.',
    input_schema: { type: 'object', properties: { ref: { type: 'string', description: 'e.g. GC-2026-00042' } }, required: ['ref'], additionalProperties: false },
  },
  {
    name: 'gift_card_send_payment_details',
    description: 'Call ONLY after the buyer has replied YES to the confirm message. Moves the request to "Awaiting payment" and returns the exact payment_message (amount, till number, till name) to send. Safe to call again.',
    input_schema: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'], additionalProperties: false },
  },
  {
    name: 'log_gift_card_payment',
    description: 'Records the M-Pesa payment details the buyer sent for a gift card (from an SMS or screenshot) as UNVERIFIED, and alerts the team to check the till. Does NOT issue the card and does not mean it is paid.',
    input_schema: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Gift card reference, e.g. GC-2026-00042' },
        mpesa_code: { type: 'string', description: 'Transaction code, e.g. SLK4H7Q2XE' },
        amount: { type: 'number' },
        payer_name: { type: 'string' },
      },
      required: ['ref', 'mpesa_code', 'amount'],
      additionalProperties: false,
    },
  },
];
const NAMES = new Set(TOOLS.map(t => t.name));

async function run(name, input, ctx) {
  if (name === 'get_gift_card_request') {
    const r = await load(input.ref);
    if (r.error) return { error: r.error };
    const c = r.card;
    const base = {
      ref: c.ref, status: c.status, amount: ksh(c.faceValue), for: c.to, from: c.from, message: c.message || null, design: c.design,
      buyer_number_matches_this_chat: ctx.phone ? samePhone(c.phone, ctx.phone) : null,
    };
    if (c.status === 'Requested') return { ...base, confirm_message: reply(r.replies, 2), next: 'Send confirm_message (details exactly as given). Wait for the buyer to say YES before anything else.' };
    if (c.status === 'Awaiting payment') return { ...base, next: 'Details are confirmed and payment details were already sent. Wait for the M-Pesa message; do not send the payment details again unless they ask.' };
    return { ...base, next: `This request is ${c.status}. Do not issue or re-send anything. If they are asking about their card, hand over to Janet.` };
  }
  if (name === 'gift_card_send_payment_details') {
    const r = await load(input.ref);
    if (r.error) return { error: r.error };
    if (r.card.status === 'Requested') {
      const s = await shop(`/cards/${encodeURIComponent(r.card.id)}/status`, { method: 'POST', body: { status: 'Awaiting payment' } });
      if (!s.ok) return { error: s.error || 'Could not update the request.' };
    } else if (r.card.status !== 'Awaiting payment') {
      return { error: `This request is ${r.card.status}, so payment details can't be sent.` };
    }
    return { ok: true, payment_message: reply(r.replies, 3), note: 'Send payment_message exactly. Then wait for the buyer\'s M-Pesa message.' };
  }
  if (name === 'log_gift_card_payment') {
    const r = await load(input.ref);
    if (r.error) return { error: r.error };
    const out = await shop(`/cards/${encodeURIComponent(r.card.id)}/payment-claim`, { method: 'POST', body: { mpesaCode: input.mpesa_code, amount: input.amount, payerName: input.payer_name } });
    if (!out.ok) return { error: out.error || 'Could not record that.' };
    const warn = [out.mismatch, out.duplicate].filter(Boolean).join(' ');
    await notifyAdmins(`🎁 Gift card payment to verify — ${r.card.ref} (${ksh(r.card.faceValue)}, for ${r.card.to})\nM-Pesa ${out.mpesaCode} · ${ksh(input.amount)} · ${input.payer_name || 'payer ?'}${warn ? `\n⚠️ ${warn}` : ''}\nCheck the till, then Issue card at ${config.shopUrl}/admin/gift-cards`);
    return { ok: true, note: 'Recorded as unverified and the team is alerted. Thank the buyer and say the team will confirm the payment and send the card here shortly. Never say it is paid or issued.', ...(warn ? { warning_for_team_only: warn } : {}) };
  }
  return { error: `Unknown tool "${name}".` };
}

// Added to Joy's system prompt only while gift cards are on.
const RULES = `# Gift cards (website gift card requests)
A gift card is prepaid store credit from KSh 1,000 to KSh 50,000 (in steps of KSh 100). The buyer builds it at ${config.shopUrl}/gift-cards, taps "Send request on WhatsApp", and pays by M-Pesa to the till. The card (an image with a unique code) arrives in THIS chat once the team has confirmed the payment, and the buyer forwards it to the person it is for. It is spent at checkout on beyondbeauty.co.ke, across several orders until the balance is zero. Valid for 12 months from the day it is issued. Not exchangeable for cash. It cannot pay for another gift card. If an order is more than the balance, the customer pays the rest (on delivery in Nairobi and Greater Nairobi; before dispatch outside Nairobi).
Not offered: delivery by email, sending straight to the recipient, paying on the website, physical cards. Never offer them or say they are coming.

A "Gift Card Request" message starts "Hi Beyond Beauty, I'd like to buy a gift card:" and has a "Ref: GC-2026-00042" line. How to handle it, step by step:
1. Call get_gift_card_request with the Ref. The shop's record is the truth, not the customer's wording. If buyer_number_matches_this_chat is false, or the lookup fails, give the holding line and use handoff_to_human (reason other).
2. If the status is Requested, send confirm_message exactly as returned (it asks them to reply YES). Greet and sign off by your usual rules for the first message of a chat, and add nothing else to the details.
3. Only after they say YES (or clearly agree), call gift_card_send_payment_details and send payment_message exactly as returned.
4. When they send an M-Pesa confirmation (SMS text or screenshot), read the code, amount and payer name and call log_gift_card_payment. Thank them and say the team will confirm the payment and send the card here shortly.
5. The team (Janet) checks the till and issues the card. You never issue, never say a card is paid or issued, never write, read out or ask for a gift card code, and never state a balance. If the status is anything after Awaiting payment, the team has it: if they ask about their card, give the holding line and hand over.
6. Any change (amount, names, message, design) or a cancellation: hand over (handoff_to_human, reason order_change). Do not edit the request yourself, and do not make a new one for them in chat: point them to ${config.shopUrl}/gift-cards.
7. A code that will not work at checkout, a balance question, a lost code, or a refund: hand over.
If someone asks about gift cards without a request, explain the points above briefly and share ${config.shopUrl}/gift-cards . Details on terms: ${config.shopUrl}/policies/gift-card-terms .`;

module.exports = { TOOLS, run, handles: n => NAMES.has(n), RULES, REF, enabled: () => !!config.giftCards };
