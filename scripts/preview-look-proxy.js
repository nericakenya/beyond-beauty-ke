#!/usr/bin/env node
// Local review helper for the Buy the Look badge. NOT part of the shop.
//
// Sits in front of a locally running shop (default http://localhost:3100) and passes everything
// through, except GET /api/products/:id/looks, which it answers with a made-up look whose photo is
// the product's 2nd gallery photo, so the badge shows on every product that has 2+ photos.
// The made-up look never reaches Airtable or the real site. Open it from a phone on the same Wi-Fi.
//
//   PORT=3100 node server.js                      (the shop)
//   node scripts/preview-look-proxy.js            (this, on :3200)
const http = require('http');
const BACKEND = process.env.BACKEND || 'http://localhost:3100';
const PORT = Number(process.env.PREVIEW_PORT || 3200);
const jget = async (p) => (await fetch(BACKEND + p)).json();
let feedCache = null;

async function fakeLook(id) {
  const p = await jget(`/api/products/${encodeURIComponent(id)}`);
  const imgs = (p.gallery && p.gallery.items && p.gallery.items.length ? p.gallery.items : p.images || []).filter(i => i.filename);
  if (imgs.length < 2) return { looks: [] };
  feedCache = feedCache || await jget('/api/products?cards=1');
  const other = feedCache.find(x => x.id !== p.id && x.price && x.in_stock && !x.has_variants && x.image_url);
  const item = (x, viewed) => ({ productId: x.id, variantId: 'preview-' + x.id, sku: null, skuless: true, name: x.name, colour: null, multiColour: false,
    price: x.price, salePrice: null, originalPrice: null, thumbnail: x.image_url, url: `/product?id=${x.id}`, stock: 5, soldOut: false, sizes: [], needsSize: false, sizeLabel: null, isViewedProduct: viewed });
  return { looks: [{ id: 'recPreviewLook', slug: 'preview-look', name: 'Preview look', status: 'Preview', image: null, photoFilename: imgs[1].filename, photoFilenames: [imgs[1].filename], isHero: true,
    items: [item(p, true), ...(other ? [item(other, false)] : [])] }] };
}

http.createServer(async (req, res) => {
  const m = req.method === 'GET' && req.url.match(/^\/api\/products\/([^/?]+)\/looks/);
  if (m) {
    try { const body = JSON.stringify(await fakeLook(decodeURIComponent(m[1]))); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(body); }
    catch (e) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"looks":[]}'); }
  }
  const u = new URL(BACKEND);
  const up = http.request({ host: u.hostname, port: u.port, path: req.url, method: req.method, headers: { ...req.headers, host: u.host } }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { res.writeHead(502); res.end('shop not running on ' + BACKEND); });
  req.pipe(up);
}).listen(PORT, '0.0.0.0', () => console.log(`Preview on http://localhost:${PORT}  (shop at ${BACKEND})`));
