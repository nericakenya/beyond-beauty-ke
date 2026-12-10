/**
 * Product feeds for ad platforms.
 *
 *   GET /feed/meta-catalog.csv?key=<FEED_KEY>   Meta catalogue feed (scheduled fetch from Commerce Manager)
 *   GET /feed/img/<attachment id>.jpg|png       stable image URL for the feed (Airtable's own links expire)
 *
 * The feed is built from the same cached product data as the shop (routes/products.js), kept
 * for FEED_CACHE_MINUTES (default 30), and rebuilt on demand. If a rebuild fails, or comes back
 * suspiciously small (a partial Airtable response would make Meta delete products), the last
 * good copy is served instead.
 *
 * Needs FEED_KEY in the environment; without it the feed answers 404 (switched off).
 */
const express = require('express');
const crypto = require('crypto');
const axios = require('axios');
const products = require('./products');
const { buildFeed, toCsv } = require('../lib/meta-feed');

const router = express.Router();
const CACHE_MS = (Number(process.env.FEED_CACHE_MINUTES) || 30) * 60 * 1000;
const MIN_KEEP = 0.6; // a rebuild with fewer than 60% of the last good rows is rejected

const originOf = (req) => (process.env.SITE_URL || `https://${req.get('host')}`).replace(/\/+$/, '');

// ── feed cache ──
let last = null;        // last good { csv, stats, at, origin }
let building = null;    // in-flight rebuild

async function rebuild(origin) {
  const [live, variantsByProduct] = await Promise.all([products.getProducts(), products.getVariantsByProduct()]);
  const out = buildFeed({
    products: live, variantsByProduct, origin,
    deps: { buildColourGroups: products.buildColourGroups, applySale: products.applySale, nameWithColour: products.nameWithColour },
  });
  if (last && out.rows.length < last.stats.rows * MIN_KEEP) {
    throw new Error(`rebuild returned ${out.rows.length} rows, last good had ${last.stats.rows} - keeping the last good feed`);
  }
  if (!out.rows.length) throw new Error('rebuild returned no rows');
  last = { csv: toCsv(out.rows), stats: out.stats, at: Date.now(), origin };
  console.log(`[feed] meta-catalog rebuilt: ${out.stats.rows} rows (${out.stats.colourRows} colour rows, ${out.stats.excluded} excluded)`);
  return last;
}

async function getFeed(origin) {
  if (last && last.origin === origin && Date.now() - last.at < CACHE_MS) return { ...last, stale: false };
  if (!building) building = rebuild(origin).finally(() => { building = null; });
  try {
    return { ...(await building), stale: false };
  } catch (e) {
    console.error('[feed] rebuild failed:', e.message);
    if (last) return { ...last, stale: true };
    throw e;
  }
}

function keyOk(given) {
  const want = process.env.FEED_KEY;
  if (!want || !given) return false;
  const a = Buffer.from(String(given)), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.get('/meta-catalog.csv', async (req, res) => {
  if (!process.env.FEED_KEY) return res.status(404).end();
  if (!keyOk(req.query.key)) return res.status(403).end();
  try {
    const f = await getFeed(originOf(req));
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Rows': String(f.stats.rows),
      'X-Feed-Generated': new Date(f.at).toISOString(),
      'X-Feed-Stale': f.stale ? '1' : '0',
    });
    res.send(f.csv);
  } catch (e) {
    res.status(503).set('Retry-After', '300').send('Feed temporarily unavailable');
  }
});

// ── stable image URLs ──
// attachment id -> current Airtable URL, rebuilt from the shop's own cached data (so only
// photos of real products are ever served; this is not an open proxy).
let imgIndex = { map: new Map(), at: 0 };
async function imageIndex() {
  if (Date.now() - imgIndex.at < 4 * 60 * 1000 && imgIndex.map.size) return imgIndex.map;
  const [all, variantsByProduct] = await Promise.all([products.getAllProducts(), products.getVariantsByProduct()]);
  const map = new Map();
  const add = (img) => { if (img && img.att_id && img.full) map.set(img.att_id, img.full); };
  all.forEach(p => (p.images || []).forEach(add));
  variantsByProduct.forEach(vs => vs.forEach(v => (v.images || []).forEach(add)));
  imgIndex = { map, at: Date.now() };
  return map;
}

// At most a few photos stream at once: Meta's first crawl asks for hundreds
const MAX_ACTIVE = 4, MAX_QUEUE = 150;
let active = 0;
const waiting = [];
const acquire = () => new Promise((resolve, reject) => {
  if (active < MAX_ACTIVE) { active++; return resolve(); }
  if (waiting.length >= MAX_QUEUE) return reject(new Error('busy'));
  waiting.push(resolve);
});
const release = () => { const next = waiting.shift(); if (next) next(); else active--; };

router.get('/img/:id.:ext', async (req, res) => {
  const { id, ext } = req.params;
  if (!/^att[A-Za-z0-9]{10,24}$/.test(id) || !['jpg', 'png'].includes(ext)) return res.status(404).end();
  try {
    let url = (await imageIndex()).get(id);
    if (!url) { imgIndex.at = 0; url = (await imageIndex()).get(id); } // a photo added in the last minutes
    if (!url) return res.status(404).end();
    try { await acquire(); } catch { return res.status(503).set('Retry-After', '30').end(); }
    try {
      const up = await axios.get(url, { responseType: 'stream', timeout: 20000 });
      res.set('Content-Type', up.headers['content-type'] || (ext === 'png' ? 'image/png' : 'image/jpeg'));
      if (up.headers['content-length']) res.set('Content-Length', up.headers['content-length']);
      res.set('Cache-Control', 'public, max-age=604800, immutable'); // an attachment id never changes content
      up.data.on('close', release).on('error', () => { res.destroy(); });
      up.data.pipe(res);
      res.on('close', () => up.data.destroy());
    } catch (e) {
      release();
      res.status(502).end();
    }
  } catch (e) {
    res.status(502).end();
  }
});

module.exports = router;
