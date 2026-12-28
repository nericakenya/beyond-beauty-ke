// GET /api/hub — read-only summary for the private Control Hub page (orders, stock, customers).
// Locked with HUB_KEY (header x-hub-key). HUB_KEY is its own key, separate from ADMIN_KEY,
// so it can only ever read this one summary. Off (404) until HUB_KEY is set.
const express = require('express');
const crypto = require('crypto');
const axios = require('axios');
const { buildHub } = require('../lib/hub');
const ga4 = require('../lib/ga4');

const router = express.Router();
const TABLES = { orders: 'Orders', items: 'Order Items', customers: 'Customers', stockItems: 'Stock Items', expenses: 'Operating Expenses' };
const CACHE_MS = 2 * 60 * 1000;
let cache = { at: 0, data: null, pending: null };
// GA4 has its own cache and its own failure handling: a Google error never breaks the Airtable summary.
const GA4_CACHE_MS = 10 * 60 * 1000;
let ga = { at: 0, data: null, pending: null };

async function loadGa4() {
  if (!ga4.configured()) return { connected: false, reason: 'not configured' };
  if (!ga.data || Date.now() - ga.at > GA4_CACHE_MS) {
    try {
      ga.pending = ga.pending || ga4.fetchGa4().finally(() => { ga.pending = null; });
      ga.data = await ga.pending; ga.at = Date.now();
    } catch (e) {
      const why = (e.response && e.response.data && e.response.data.error && (e.response.data.error.message || e.response.data.error_description || e.response.data.error)) || e.message;
      console.error('hub: ga4 failed', typeof why === 'string' ? why : JSON.stringify(why));
      if (!ga.data) return { connected: false, reason: 'Could not read Google Analytics' };
      return { ...ga.data, stale: true };
    }
  }
  return { ...ga.data, fetchedAt: new Date(ga.at).toISOString() };
}

async function fetchAll(table) {
  const base = process.env.AIRTABLE_BASE_ID;
  const headers = { Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}` };
  const records = [];
  let offset;
  do {
    const { data } = await axios.get(`https://api.airtable.com/v0/${base}/${encodeURIComponent(table)}`, {
      headers, params: { pageSize: 100, ...(offset ? { offset } : {}) }, timeout: 20000,
    });
    records.push(...data.records);
    offset = data.offset;
  } while (offset);
  return records;
}

const nairobiToday = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);

function keyOk(given) {
  const want = process.env.HUB_KEY || '';
  if (!want || typeof given !== 'string') return false;
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function load() {
  const [orders, items, customers, stockItems, expenses] = await Promise.all(Object.values(TABLES).map(fetchAll));
  return buildHub({ orders, items, customers, stockItems, expenses, today: nairobiToday() });
}

router.get('/', async (req, res) => {
  if (!process.env.HUB_KEY) return res.status(404).json({ error: 'Not found' });
  if (!keyOk(req.headers['x-hub-key'])) return res.status(401).json({ error: 'Unauthorized' });
  try {
    if (!cache.data || Date.now() - cache.at > CACHE_MS) {
      cache.pending = cache.pending || load().finally(() => { cache.pending = null; });
      cache.data = await cache.pending; cache.at = Date.now();
    }
    res.set('Cache-Control', 'no-store');
    res.json({ ...cache.data, fetchedAt: new Date(cache.at).toISOString(), ga4: await loadGa4() });
  } catch (e) {
    console.error('hub: failed', e.message);
    if (cache.data) return res.json({ ...cache.data, fetchedAt: new Date(cache.at).toISOString(), stale: true, ga4: await loadGa4() });
    res.status(502).json({ error: 'Could not read Airtable' });
  }
});

module.exports = router;
