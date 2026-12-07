// Saved-item alerts: the matcher (pure) and the API against the running dev server + its database.
// node scripts/test-alerts.js [baseUrl]
require('dotenv').config();
const assert = require('assert');
const { dueNotifications, groupBySubscriber } = require('../lib/alerts');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };

// ── the matcher ──
const card = (o) => ({ id: 'recA', card_key: 'recA:Black', name: 'Lavigne Round Bag in Black', price: 1950, original_price: null, total_stock_quantity: 5, sold_out: false, badges: [], badge_flags: [], days_on_shop: 100, url: '/product?id=recA', image_url: 'x.jpg', ...o });
const item = (o) => ({ id: 1, subscriber_id: 9, item_key: 'recA:Black', saved_price: 1950, last_price_notified: null, low_notified: 0, last_state: 'in_stock', ...o });
let r = dueNotifications({ items: [item()], cards: [card()] });
ok(r.due.length === 0, 'no change -> nothing due');
r = dueNotifications({ items: [item()], cards: [card({ price: 1500, original_price: 1950 })] });
ok(r.due.length === 1 && r.due[0].type === 'price_drop' && r.due[0].from === 1950 && r.due[0].to === 1500, 'price below the saved price -> price_drop');
r = dueNotifications({ items: [item({ last_price_notified: 1500 })], cards: [card({ price: 1500 })] });
ok(r.due.length === 0, 'the same lower price is not announced twice');
r = dueNotifications({ items: [item({ last_price_notified: 1500 })], cards: [card({ price: 1200 })] });
ok(r.due.length === 1 && r.due[0].to === 1200, 'a further drop is announced again');
r = dueNotifications({ items: [item()], cards: [card({ total_stock_quantity: 1, badges: ["Only 'X' Left"], badge_flags: [] })] });
ok(r.due.some((d) => d.type === 'low_stock' && d.stock === 1), 'one left -> low_stock');
r = dueNotifications({ items: [item({ low_notified: 1 })], cards: [card({ total_stock_quantity: 1, badges: ["Only 'X' Left"] })] });
ok(!r.due.some((d) => d.type === 'low_stock'), 'low stock is told once');
r = dueNotifications({ items: [item({ low_notified: 1 })], cards: [card({ total_stock_quantity: 5 })] });
ok(r.updates[0].low_notified === 0, 'stock recovers -> low-stock flag resets');
r = dueNotifications({ items: [item({ last_state: 'sold_out' })], cards: [card()] });
ok(r.due.some((d) => d.type === 'back_in_stock'), 'sold out before, available now -> back_in_stock');
r = dueNotifications({ items: [item()], cards: [card({ total_stock_quantity: 0, sold_out: true })] });
ok(r.due.length === 0 && r.updates[0].last_state === 'sold_out', 'sold out now: nothing to send, state remembered');
r = dueNotifications({ items: [item({ item_key: 'gone' })], cards: [card()] });
ok(r.due.length === 0 && r.updates.length === 0, 'an item no longer on the shop is ignored');
const g = groupBySubscriber([{ subscriber_id: 9, type: 'price_drop' }, { subscriber_id: 9, type: 'low_stock' }, { subscriber_id: 3, type: 'price_drop' }], [{ id: 9, name: 'A', email: 'a@x.co', phone: null, token: 't9' }, { id: 3, name: 'B', email: null, phone: '254712345678', token: 't3' }]);
ok(g.length === 2 && g.find((x) => x.subscriber.id === 9).alerts.length === 2, 'one group per person, everything they need to hear in it');

// ── the API ──
(async () => {
  const post = (p, body, h) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(h || {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
  const email = `alerts-test-${Date.now()}@example.com`;
  const items = [{ key: 'recT1:Black', id: 'recT1', name: 'Test bag', price: 2000 }, { key: 'recT2', id: 'recT2', name: 'Test ring', price: 900 }];
  let res = await post('/api/alerts/subscribe', { name: 'Test', email: '', phone: '', items });
  ok(res.status === 400, 'subscribe: needs an email or a number');
  res = await post('/api/alerts/subscribe', { email: 'nope', items });
  ok(res.status === 400, 'subscribe: rejects a bad email');
  res = await post('/api/alerts/subscribe', { phone: '12345', items });
  ok(res.status === 400, 'subscribe: rejects a bad phone');
  res = await post('/api/alerts/subscribe', { name: 'Test', email, phone: '0712 345 678', items });
  ok(res.status === 200 && res.json.token && res.json.phone === '0712345678', 'subscribe: returns a token');
  const token = res.json.token;
  const { pool } = require('../database');
  let [rows] = await pool.execute('SELECT i.item_key, i.saved_price FROM alert_items i JOIN alert_subscribers s ON s.id = i.subscriber_id WHERE s.token = ?', [token]);
  ok(rows.length === 2, 'subscribe: both items stored');
  res = await post('/api/alerts/sync', { token, items: [items[0]] });
  [rows] = await pool.execute('SELECT i.item_key FROM alert_items i JOIN alert_subscribers s ON s.id = i.subscriber_id WHERE s.token = ?', [token]);
  ok(res.status === 200 && rows.length === 1 && rows[0].item_key === 'recT1:Black', 'sync: removed items stop being watched');
  res = await post('/api/alerts/subscribe', { token, email, items: [{ ...items[0], price: 1000 }] });
  [rows] = await pool.execute('SELECT i.saved_price FROM alert_items i JOIN alert_subscribers s ON s.id = i.subscriber_id WHERE s.token = ?', [token]);
  ok(res.json.token === token && Number(rows[0].saved_price) === 2000, 'subscribe again: same person, the price we watch from is kept');
  res = await fetch(base + '/api/alerts/due'); ok(res.status === 401, 'due: needs the admin key');
  if (process.env.ADMIN_KEY) {
    const due = await (await fetch(base + '/api/alerts/due', { headers: { 'x-admin-key': process.env.ADMIN_KEY } })).json();
    ok(Array.isArray(due.groups), 'due: returns groups');
  }
  const page = await (await fetch(`${base}/alerts/unsubscribe?token=${token}`)).text();
  ok(/unsubscribed/.test(page), 'unsubscribe link: shows the confirmation');
  [rows] = await pool.execute("SELECT status FROM alert_subscribers WHERE token = ?", [token]);
  ok(rows[0].status === 'off', 'unsubscribe link: turns alerts off');
  res = await post('/api/alerts/sync', { token, items });
  ok(res.status === 404, 'sync after unsubscribing: refused');
  await pool.execute('DELETE i FROM alert_items i JOIN alert_subscribers s ON s.id = i.subscriber_id WHERE s.token = ?', [token]);
  await pool.execute('DELETE FROM alert_subscribers WHERE token = ?', [token]);
  await pool.end();
  console.log(failed ? failed + ' FAILED' : 'all alert checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
