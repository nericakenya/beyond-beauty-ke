/**
 * Saved-item alerts: which notifications are due, as a pure function (no database, no network).
 *
 * An item is something a shopper saved while alerts were on. Three things can make us message them:
 *   price_drop     today's price is below the price when saved (and below any price we already told them about)
 *   low_stock      "Only X left" (the same rule as the badge on the shop)
 *   back_in_stock  it was sold out the last time we looked and is available now
 *
 * dueNotifications() returns the notifications plus the state updates to store, so the caller can
 * persist what it saw. Sending, and marking things as sent, are the caller's job (see routes/alerts.js).
 */
const bb = require('../public/js/badges.js');

const key = (c) => String(c.card_key || c.id);

function cardState(card) {
  const st = bb.productState(card);
  const low = !st.unavailable && bb.availability(card).some((b) => b.type === 'low-stock');
  return { soldOut: st.unavailable, low, stock: card.total_stock_quantity };
}

/**
 * items:  [{ id, subscriber_id, item_key, saved_price, last_price_notified, low_notified, last_state }]
 * cards:  the live shop cards
 */
function dueNotifications({ items, cards }) {
  const byKey = new Map(cards.map((c) => [key(c), c]));
  const due = [];
  const updates = [];
  for (const it of items) {
    const card = byKey.get(String(it.item_key));
    if (!card) continue; // no longer on the shop: nothing to say
    const s = cardState(card);
    const state = s.soldOut ? 'sold_out' : 'in_stock';
    const upd = { id: it.id, last_state: state, low_notified: s.low ? it.low_notified : 0 };
    const base = { item_id: it.id, subscriber_id: it.subscriber_id, key: it.item_key, name: card.name, url: card.url, image: card.image_url };

    if (!s.soldOut && card.price && it.saved_price && card.price < it.saved_price
        && (it.last_price_notified == null || card.price < it.last_price_notified)) {
      due.push({ ...base, type: 'price_drop', from: it.saved_price, to: card.price });
    }
    if (it.last_state === 'sold_out' && !s.soldOut) {
      due.push({ ...base, type: 'back_in_stock' });
    }
    if (s.low && !it.low_notified) {
      due.push({ ...base, type: 'low_stock', stock: s.stock });
    }
    updates.push(upd);
  }
  return { due, updates };
}

// Group notifications by subscriber so each person gets one message about everything
function groupBySubscriber(due, subscribers) {
  const subs = new Map(subscribers.map((s) => [s.id, s]));
  const out = new Map();
  for (const d of due) {
    const sub = subs.get(d.subscriber_id);
    if (!sub) continue;
    if (!out.has(sub.id)) out.set(sub.id, { subscriber: { id: sub.id, name: sub.name, email: sub.email, phone: sub.phone, token: sub.token }, alerts: [] });
    out.get(sub.id).alerts.push(d);
  }
  return [...out.values()];
}

module.exports = { dueNotifications, groupBySubscriber, cardState };
