// Saved-item alerts. The browser keeps its list of saved items and, once the shopper has given an
// email and/or WhatsApp number, keeps this table in step (see public/js/saved.js).
//
//   POST /api/alerts/subscribe    { name, email, phone, items[], token? }  -> { token, email, phone }
//   POST /api/alerts/sync         { token, items[] }                       replaces the watched items
//   POST /api/alerts/unsubscribe  { token }
//   GET  /alerts/unsubscribe?token=...   the link at the bottom of every alert email
//   GET  /api/alerts/due   (admin key)   what should be sent now, grouped by person
//   POST /api/alerts/ack   (admin key)   { sent: [{ item_id, type, price? }] } marks them as sent
//
// Joy's agent (whatsapp-agent/src/saved-alerts.js) polls /due and /ack; this server never sends.
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../database');
const adminAuth = require('../middleware/adminAuth');
const { dueNotifications, groupBySubscriber } = require('../lib/alerts');

const MAX_ITEMS = 100;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// 0712345678 / 254712345678 / +254712345678 / 01… -> 254712345678, or null
function normalisePhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && /^0[17]/.test(d)) return '254' + d.slice(1);
  if (d.length === 12 && /^254[17]/.test(d)) return d;
  return null;
}

const cleanItems = (items) => (Array.isArray(items) ? items : []).slice(0, MAX_ITEMS)
  .filter((i) => i && (i.key || i.id))
  .map((i) => ({
    key: String(i.key || i.id).slice(0, 255), id: i.id ? String(i.id).slice(0, 64) : null,
    sku: i.sku ? String(i.sku).slice(0, 64) : null, name: String(i.name || '').slice(0, 255),
    price: Number(i.price) > 0 ? Number(i.price) : null,
  }));

async function saveItems(subscriberId, items) {
  const keep = items.map((i) => i.key);
  if (keep.length) await pool.query('DELETE FROM alert_items WHERE subscriber_id = ? AND item_key NOT IN (?)', [subscriberId, keep]);
  else await pool.execute('DELETE FROM alert_items WHERE subscriber_id = ?', [subscriberId]);
  for (const i of items) {
    // A price we are already watching from is kept: saving the same thing again must not reset it
    await pool.execute(
      `INSERT INTO alert_items (subscriber_id, item_key, product_id, sku, name, saved_price) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE product_id = VALUES(product_id), sku = VALUES(sku), name = VALUES(name)`,
      [subscriberId, i.key, i.id, i.sku, i.name, i.price]);
  }
}

const dbDown = (res, e) => { console.error('[alerts]', e.message); return res.status(503).json({ error: 'Alerts are not available right now. Please try again later.' }); };

router.post('/subscribe', async (req, res) => {
  const { name, email, phone, token } = req.body || {};
  const em = String(email || '').trim().toLowerCase();
  const ph = phone ? normalisePhone(phone) : null;
  if (!em && !ph) return res.status(400).json({ error: 'Add an email or a WhatsApp number to turn on alerts.' });
  if (em && !EMAIL.test(em)) return res.status(400).json({ error: 'That email address does not look right.' });
  if (phone && !ph) return res.status(400).json({ error: 'Use a Kenyan number like 0712 345 678.' });
  try {
    let sub = null;
    if (token) [[sub]] = await pool.execute('SELECT id, token FROM alert_subscribers WHERE token = ?', [String(token)]);
    if (!sub && em) [[sub]] = await pool.execute('SELECT id, token FROM alert_subscribers WHERE email = ? ORDER BY id DESC LIMIT 1', [em]);
    if (!sub && ph) [[sub]] = await pool.execute('SELECT id, token FROM alert_subscribers WHERE phone = ? ORDER BY id DESC LIMIT 1', [ph]);
    if (sub) {
      await pool.execute("UPDATE alert_subscribers SET name = ?, email = ?, phone = ?, status = 'on' WHERE id = ?", [String(name || '').slice(0, 120), em || null, ph, sub.id]);
    } else {
      const t = crypto.randomBytes(24).toString('hex');
      const [r] = await pool.execute('INSERT INTO alert_subscribers (token, name, email, phone) VALUES (?, ?, ?, ?)', [t, String(name || '').slice(0, 120), em || null, ph]);
      sub = { id: r.insertId, token: t };
    }
    await saveItems(sub.id, cleanItems(req.body.items));
    res.json({ token: sub.token, email: em, phone: ph ? '0' + ph.slice(3) : '' });
  } catch (e) { dbDown(res, e); }
});

router.post('/sync', async (req, res) => {
  try {
    const [[sub]] = await pool.execute("SELECT id FROM alert_subscribers WHERE token = ? AND status = 'on'", [String(req.body?.token || '')]);
    if (!sub) return res.status(404).json({ error: 'Not subscribed' });
    await saveItems(sub.id, cleanItems(req.body.items));
    res.json({ ok: true });
  } catch (e) { dbDown(res, e); }
});

router.post('/unsubscribe', async (req, res) => {
  try {
    await pool.execute("UPDATE alert_subscribers SET status = 'off' WHERE token = ?", [String(req.body?.token || '')]);
    res.json({ ok: true });
  } catch (e) { dbDown(res, e); }
});

// ── Joy's side ──────────────────────────────────────────────────────────
async function currentCards() {
  const { getProducts, toShopCards } = require('./products');
  return toShopCards(await getProducts());
}

router.get('/due', adminAuth, async (req, res) => {
  try {
    const [subs] = await pool.execute("SELECT id, token, name, email, phone FROM alert_subscribers WHERE status = 'on'");
    if (!subs.length) return res.json({ groups: [] });
    const [items] = await pool.query('SELECT * FROM alert_items WHERE subscriber_id IN (?)', [subs.map((s) => s.id)]);
    const { due, updates } = dueNotifications({
      items: items.map((i) => ({ id: i.id, subscriber_id: i.subscriber_id, item_key: i.item_key, saved_price: i.saved_price == null ? null : Number(i.saved_price),
        last_price_notified: i.last_price_notified == null ? null : Number(i.last_price_notified), low_notified: i.low_notified, last_state: i.last_state })),
      cards: await currentCards(),
    });
    // Remember what we saw, so "back in stock" can be told apart from "was never out of stock"
    for (const u of updates) await pool.execute('UPDATE alert_items SET last_state = ?, low_notified = ? WHERE id = ?', [u.last_state, u.low_notified, u.id]);
    res.json({ groups: groupBySubscriber(due, subs) });
  } catch (e) { dbDown(res, e); }
});

router.post('/ack', adminAuth, async (req, res) => {
  try {
    for (const s of Array.isArray(req.body?.sent) ? req.body.sent : []) {
      if (s.type === 'price_drop') await pool.execute('UPDATE alert_items SET last_price_notified = ? WHERE id = ?', [Number(s.price) || null, Number(s.item_id)]);
      else if (s.type === 'low_stock') await pool.execute('UPDATE alert_items SET low_notified = 1 WHERE id = ?', [Number(s.item_id)]);
      // back_in_stock needs nothing: the state is already "in stock"
    }
    res.json({ ok: true });
  } catch (e) { dbDown(res, e); }
});

// The page behind the unsubscribe link in every alert email
async function unsubscribePage(req, res) {
  let done = false;
  try {
    const [r] = await pool.execute("UPDATE alert_subscribers SET status = 'off' WHERE token = ?", [String(req.query.token || '')]);
    done = r.affectedRows > 0;
  } catch (e) { console.error('[alerts]', e.message); }
  res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Alerts</title>
<body style="font-family:Jost,Helvetica,Arial,sans-serif;color:#0e0e0e;text-align:center;padding:72px 24px">
<h1 style="font-family:'Cormorant Garamond',Georgia,serif;font-style:italic;font-weight:400;font-size:36px">${done ? 'You’re unsubscribed' : 'We couldn’t find that subscription'}</h1>
<p style="color:#6b6560">${done ? 'We won’t send you any more alerts about the things you saved. Your saved items are still on your device.' : 'It may already have been turned off.'}</p>
<p><a href="/saved" style="color:#0e0e0e">Back to saved items</a></p></body>`);
}

module.exports = router;
module.exports.unsubscribePage = unsubscribePage;
module.exports.normalisePhone = normalisePhone;
