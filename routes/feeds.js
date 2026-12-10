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
const { pipeline } = require('stream/promises');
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

// Only a few photos stream at once (Meta's crawl asks for hundreds); the rest wait their turn.
// A slot MUST always come back, however the download ends: a visitor who gives up, an upstream
// that stalls, or an error. (A leaked slot once left every feed image answering 503.)
const MAX_ACTIVE = 8, MAX_QUEUE = 600;
const QUEUE_WAIT_MS = 45000;   // longest wait for a turn
const TRANSFER_MS = 45000;     // longest a single photo may take
let active = 0;
const waiting = [];

// true = you have a slot (call release() once); false = gave up waiting, or the visitor left
function acquire(res) {
  return new Promise(resolve => {
    if (res.destroyed) return resolve(false);
    if (active < MAX_ACTIVE) { active++; return resolve(true); }
    if (waiting.length >= MAX_QUEUE) return resolve(false);
    const turn = () => { clearTimeout(timer); res.off('close', leave); resolve(true); };
    const leave = () => {
      clearTimeout(timer);
      res.off('close', leave);
      const i = waiting.indexOf(turn);
      if (i >= 0) waiting.splice(i, 1);
      resolve(false);
    };
    const timer = setTimeout(leave, QUEUE_WAIT_MS);
    res.once('close', leave);
    waiting.push(turn);
  });
}
const release = () => { const next = waiting.shift(); if (next) next(); else active--; };

async function sendImage(url, ext, res) {
  if (!(await acquire(res))) {
    if (!res.destroyed) res.status(503).set('Retry-After', '30').end();
    return;
  }
  const abort = new AbortController();
  const stop = () => abort.abort();
  const timer = setTimeout(stop, TRANSFER_MS);
  res.once('close', stop);
  try {
    if (res.destroyed) return;
    const up = await axios.get(url, { responseType: 'stream', timeout: 20000, signal: abort.signal });
    res.set('Content-Type', up.headers['content-type'] || (ext === 'png' ? 'image/png' : 'image/jpeg'));
    if (up.headers['content-length']) res.set('Content-Length', up.headers['content-length']);
    res.set('Cache-Control', 'public, max-age=604800, immutable'); // an attachment id never changes content
    await pipeline(up.data, res, { signal: abort.signal });
  } catch (e) {
    if (!res.headersSent && !res.destroyed) res.status(502).end();
    else res.destroy();
  } finally {
    clearTimeout(timer);
    res.off('close', stop);
    release();
  }
}

router.get('/img/:id.:ext', async (req, res) => {
  const { id, ext } = req.params;
  if (!/^att[A-Za-z0-9]{10,24}$/.test(id) || !['jpg', 'png'].includes(ext)) return res.status(404).end();
  try {
    let url = (await imageIndex()).get(id);
    if (!url) { imgIndex.at = 0; url = (await imageIndex()).get(id); } // a photo added in the last minutes
    if (!url) return res.status(404).end();
    await sendImage(url, ext, res);
  } catch (e) {
    if (!res.headersSent) res.status(502).end();
  }
});

module.exports = router;
