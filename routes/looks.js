// Buy the Look — GET /api/products/:id/looks
//
// A look is one styled photo with several of our products in it. It lives in the Airtable
// "Looks" table (Items = links to Variants, so the colour in the photo is pinned). The look
// shows on the page of every product in it. All display rules are applied here, so the page
// only has to draw what it is given. See buy-the-look-claude-code/docs/01-spec-buy-the-look-v2.md.
const express = require('express');
const router = express.Router();
const axios = require('axios');
const bb = require('../public/js/badges');
const { getProducts, getVariantsByProduct, applySale } = require('./products');

const AIRTABLE_LOOKS  = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/Looks`;
const AIRTABLE_HEADERS = () => ({ Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}` });
const CACHE_TTL = 5 * 60 * 1000;
let looksCache = { data: null, fetchedAt: 0 };
let warnedMissingTable = false;

// All Looks rows. If the table does not exist yet (or is not readable) there are simply no
// looks, so product pages carry on exactly as before.
async function fetchLookRecords() {
  if (looksCache.data && Date.now() - looksCache.fetchedAt < CACHE_TTL) return looksCache.data;
  const records = [];
  let offset = null;
  try {
    do {
      const params = { pageSize: 100 };
      if (offset) params.offset = offset;
      const { data } = await axios.get(AIRTABLE_LOOKS, { headers: AIRTABLE_HEADERS(), params });
      records.push(...data.records);
      offset = data.offset || null;
    } while (offset);
  } catch (err) {
    const code = err.response?.status;
    if (code === 404 || code === 403 || code === 422) {
      if (!warnedMissingTable) { console.warn('[Looks] Looks table not available — no looks will show'); warnedMissingTable = true; }
      looksCache = { data: [], fetchedAt: Date.now() };
      return [];
    }
    throw err;
  }
  looksCache = { data: records, fetchedAt: Date.now() };
  return records;
}

function sizeLabel(v) { return v.size != null && v.size !== '' ? String(v.size) : (v.length != null ? `${v.length}"` : null); }

// Sizes read 6, 7, 8 · 16", 18" · S, M, L in a sensible order
const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];
function compareSizes(a, b) {
  const na = parseFloat(a), nb = parseFloat(b);
  if (!isNaN(na) && !isNaN(nb)) return na - nb;
  const ia = SIZE_ORDER.indexOf(String(a).toUpperCase()), ib = SIZE_ORDER.indexOf(String(b).toUpperCase());
  if (ia !== -1 && ib !== -1) return ia - ib;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

// Plain product photo for a look item (see resolveItem). Returns a thumb URL or null.
const NOT_PLAIN = /(^|[^a-z])(model|crop|group|pair|closeup|close-up|detail|worn)([^a-z]|$)/i;
function plainPhoto(p, colour) {
  const imgs = (p.images || []).map((img, order) => ({ img, order, n: Number(((img.filename || '').match(/_(\d{1,3})(?:_|\.)/) || [])[1]) || 999 }))
    .filter(x => (x.img.thumb || x.img.full) && !NOT_PLAIN.test(x.img.filename || '') && !/^all$/i.test(x.img.name || ''));
  const pick = list => list.sort((a, b) => a.n - b.n || a.order - b.order)[0];
  const own = colour ? imgs.filter(x => x.img.name === colour) : [];
  const untagged = imgs.filter(x => !x.img.name);
  const multiColour = new Set((p.images || []).map(i => i.name).filter(n => n && !/^all$/i.test(n))).size > 1;
  const chosen = own.length ? pick(own) : (!multiColour && imgs.length ? pick(imgs) : (untagged.length ? pick(untagged) : null));
  return chosen ? (chosen.img.thumb || chosen.img.full) : null;
}

// One look item from its pinned Variant, or null when it must be hidden
// (product not live, Coming Soon, no price, no active variant of that colour).
function resolveItem(variantRecord, ctx) {
  const pinned = variantRecord;
  const p = (pinned.products || []).map(id => ctx.productsById.get(id)).find(Boolean);
  if (!p) return null;                                                   // Draft or unknown product
  if ((p.badge_flags || []).includes('Coming Soon') || p.availability_status === 'coming_soon') return null;

  const all = applySale(p, ctx.variantsByProduct.get(p.id) || []).filter(v => v.active);
  const sameColour = all.filter(v => (v.colour || null) === (pinned.colour || null));
  const sizeLabels = new Set(sameColour.map(sizeLabel).filter(Boolean));
  const needsSize = sizeLabels.size >= 2;
  const own = sameColour.find(v => v.id === pinned.id) || sameColour[0];
  if (!own) return null;

  // The product page adds a line WITHOUT a SKU when the product has nothing to choose
  // (no size, one length, one colour, one texture). The look must add and match the same way,
  // or the same product would end up as two bag lines.
  const distinct = k => new Set(all.map(v => v[k]).filter(x => x != null)).size;
  const skuless = !(distinct('size') >= 1 || distinct('length') >= 2 || distinct('colour') >= 2 || distinct('texture') >= 2);

  const unitPrice = v => v.price_override ?? p.price;
  const stockOf = v => Math.max(v.stock_quantity || 0, 0);

  let sizes = [];
  let stock;
  let price;
  let original = null;
  if (needsSize) {
    sizes = sameColour
      .filter(v => sizeLabel(v))
      .sort((a, b) => compareSizes(sizeLabel(a), sizeLabel(b)))
      .map(v => ({ label: sizeLabel(v), sku: v.sku, variantId: v.id, stock: stockOf(v), price: unitPrice(v), originalPrice: v.original_price ?? null }));
    stock = sizes.reduce((n, s) => n + s.stock, 0);
    const cheapest = sizes.filter(s => s.price != null).sort((a, b) => a.price - b.price)[0];
    price = cheapest ? cheapest.price : null;
    original = cheapest ? cheapest.originalPrice : null;
  } else {
    stock = stockOf(own);
    price = unitPrice(own);
    original = own.original_price ?? null;
  }
  if (!price) return null;                                               // no price: hidden

  // The picture beside each item is a plain one of the product: the front view (photo 01 in the
  // file name order), never a model shot, close-up, group or pair photo, so the customer can see
  // exactly what they are adding. Falls back to the old choice only when no plain photo exists.
  const image = own.images?.[0] || sameColour.find(v => v.images?.length)?.images?.[0] || null;
  const colourImage = (p.images || []).find(i => i.name && i.name === own.colour);
  const thumbnail = plainPhoto(p, own.colour) || image?.thumb || colourImage?.thumb || p.image_url || '';

  return {
    productId: p.id,
    variantId: own.id,
    sku: needsSize ? null : own.sku,
    skuless,
    name: p.name,
    colour: own.colour || null,
    multiColour: new Set(all.map(v => v.colour).filter(Boolean)).size > 1, // the bag line names the colour only then
    price,
    salePrice: original != null ? price : null,   // price already is the sale price
    originalPrice: original,
    thumbnail,
    url: `/product?id=${p.id}`,
    stock,
    soldOut: stock <= 0,
    sizes,
    needsSize,
    sizeLabel: needsSize ? (sameColour.some(v => v.length != null && !v.size) ? 'Length' : 'Size') : null,
  };
}

// Pure: records and caches in, looks for one product out. `preview` allows Preview-status looks.
function resolveLooks({ lookRecords, productId, preview, today, productsById, variantsById, variantsByProduct }) {
  const out = [];
  for (const rec of lookRecords) {
    const f = rec.fields || {};
    const status = f['Status'];
    if (status !== 'Live' && !(preview && status === 'Preview')) continue;
    if (f['Start Date'] && f['Start Date'] > today) continue;
    if (f['End Date'] && f['End Date'] < today) continue;

    const ctx = { productsById, variantsByProduct };
    const items = (f['Items'] || [])
      .map(id => variantsById.get(id))
      .filter(Boolean)
      .map(v => resolveItem(v, ctx))
      .filter(Boolean);

    const viewed = items.find(i => i.productId === productId);
    if (!viewed) continue;                                              // this product is not in the look
    if (f['Hero Page Only'] && !(f['Hero Product'] || []).includes(productId)) continue; // ticked: only the hero product's page shows it
    // One product listed twice (two colours of it) keeps only the viewed one's row
    const seen = new Set();
    const unique = items.filter(i => {
      if (i.productId === productId && i !== viewed) return false;
      const key = `${i.productId}|${i.variantId}`;
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });
    if (!unique.some(i => i.productId !== productId && !i.soldOut)) continue; // nothing else to buy

    // Viewed product first, then in-stock items in display order, sold-out items last
    const ordered = [
      viewed,
      ...unique.filter(i => i !== viewed && !i.soldOut),
      ...unique.filter(i => i !== viewed && i.soldOut),
    ].map(i => ({ ...i, isViewedProduct: i === viewed }));

    const img = (f['Look Image'] || [])[0];
    out.push({
      id: rec.id,
      slug: f['Slug'] || '',
      name: f['Look Name'] || '',
      status,
      image: img ? { url: img.thumbnails?.large?.url || img.url, focus: f['Photo Focus'] || '50% 35%' } : null,
      photoFilename: img?.filename || '',   // first Look Image
      photoFilenames: (f['Look Image'] || []).map(a => a.filename).filter(Boolean),   // every Look Image: a product-page photo with one of these file names gets the Buy the Look badge
      isHero: (f['Hero Product'] || []).includes(productId),
      createdTime: rec.createdTime,
      items: ordered,
    });
  }
  // Where this product is the hero first, then the newest
  out.sort((a, b) => (b.isHero - a.isHero) || String(b.createdTime).localeCompare(String(a.createdTime)));
  return out.map(({ createdTime, ...look }) => look);
}

// GET /api/products/:id/looks[?looks=preview]
router.get('/:id/looks', async (req, res) => {
  try {
    const [lookRecords, products, variantsByProduct] = await Promise.all([
      fetchLookRecords(), getProducts(), getVariantsByProduct(),
    ]);
    if (!lookRecords.length) return res.json({ looks: [] });
    const variantsById = new Map();
    variantsByProduct.forEach((vs, pid) => vs.forEach(v => variantsById.set(v.id, { ...v, products: [...(variantsById.get(v.id)?.products || []), pid] })));
    const looks = resolveLooks({
      lookRecords,
      productId: req.params.id,
      preview: req.query.looks === 'preview',
      today: bb.todayNairobi(),
      productsById: new Map(products.map(p => [p.id, p])),
      variantsById,
      variantsByProduct,
    });
    res.json({ looks });
  } catch (err) {
    console.error('[Looks]', err.message);
    res.status(500).json({ error: 'Could not load looks' });   // the page treats any failure as "no look"
  }
});

module.exports = router;
module.exports.resolveLooks = resolveLooks;
