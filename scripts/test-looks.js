// Fixture tests for the Buy the Look display rules (routes/looks.js resolveLooks).
// Run: node scripts/test-looks.js
process.env.AIRTABLE_BASE_ID = process.env.AIRTABLE_BASE_ID || 'test';
const assert = require('assert');
const { resolveLooks } = require('../routes/looks');

const prod = (id, name, price, extra = {}) => ({ id, name, price, original_price: null, badge_flags: [], images: [], image_url: `${id}.jpg`, ...extra });
const vr = (id, products, o = {}) => ({ id, sku: o.sku || id.toUpperCase(), colour: o.colour ?? null, size: o.size ?? null, length: o.length ?? null,
  price_override: o.price ?? null, original_price: o.original ?? null, stock_quantity: o.stock ?? 5, active: o.active !== false, images: [], products });

const products = [
  prod('pBag', 'Amber Slouch Bag', 3999), prod('pEar', 'Pearl Hoop Earrings', 1200), prod('pNeck', 'Pendant Necklace', 1350),
  prod('pRing', 'Multi-Gem Ring', 1350), prod('pOut', 'Sold Out Scarf', 900), prod('pSoon', 'Coming Soon Charm', 500, { badge_flags: ['Coming Soon'] }),
  prod('pFree', 'Unpriced Thing', null),
];
const variants = [
  vr('vBag', ['pBag'], { colour: 'Amber', stock: 2 }), vr('vEar', ['pEar']), vr('vNeck', ['pNeck'], { stock: 1 }),
  vr('vR6', ['pRing'], { colour: 'Gold', size: '6', stock: 3 }), vr('vR7', ['pRing'], { colour: 'Gold', size: '7', stock: 1 }), vr('vR8', ['pRing'], { colour: 'Gold', size: '8', stock: 0 }),
  vr('vOut', ['pOut'], { stock: 0 }), vr('vSoon', ['pSoon']), vr('vFree', ['pFree']),
];
const variantsByProduct = new Map(); const variantsById = new Map();
variants.forEach(v => { variantsById.set(v.id, v); v.products.forEach(p => { if (!variantsByProduct.has(p)) variantsByProduct.set(p, []); variantsByProduct.get(p).push(v); }); });
const productsById = new Map(products.map(p => [p.id, p]));
const look = (id, status, items, extra = {}) => ({ id, createdTime: extra.created || '2026-12-01T00:00:00Z', fields: { 'Look Name': id, Slug: id, Status: status, Items: items, 'Hero Product': extra.hero || ['pBag'], ...extra.fields } });
const run = (recs, productId = 'pBag', preview = false) => resolveLooks({ lookRecords: recs, productId, preview, today: '2026-12-07', productsById, variantsById, variantsByProduct });

// Preview hidden without the flag, shown with it; Live always; Draft never
assert.equal(run([look('a', 'Preview', ['vBag', 'vEar'])]).length, 0);
assert.equal(run([look('a', 'Preview', ['vBag', 'vEar'])], 'pBag', true).length, 1);
assert.equal(run([look('a', 'Live', ['vBag', 'vEar'])]).length, 1);
assert.equal(run([look('a', 'Draft', ['vBag', 'vEar'])], 'pBag', true).length, 0);

// Shows on every product in it, viewed product first and flagged; not on products outside it
const l1 = look('l1', 'Live', ['vBag', 'vEar', 'vNeck', 'vR6']);
const onEar = run([l1], 'pEar')[0];
assert.equal(onEar.items[0].productId, 'pEar'); assert.equal(onEar.items[0].isViewedProduct, true);
assert.equal(run([l1], 'pSoon').length, 0);

// "Hero Page Only": shown on the hero product's page and nowhere else, even on other items' pages
const hp = look('hp', 'Live', ['vBag', 'vEar'], { hero: ['pBag'], fields: { 'Hero Page Only': true } });
assert.equal(run([hp], 'pBag').length, 1);
assert.equal(run([hp], 'pEar').length, 0);

// Sizes: dropdown, sizes sorted, stock summed, no sku until chosen; sold-out size kept at 0
const ring = run([l1])[0].items.find(i => i.productId === 'pRing');
assert.equal(ring.needsSize, true); assert.equal(ring.sku, null);
assert.deepEqual(ring.sizes.map(s => [s.label, s.stock]), [['6', 3], ['7', 1], ['8', 0]]); assert.equal(ring.stock, 4);

// Sold-out items move to the bottom and are flagged
const l2 = look('l2', 'Live', ['vBag', 'vOut', 'vEar']);
const r2 = run([l2])[0].items; assert.deepEqual(r2.map(i => i.productId), ['pBag', 'pEar', 'pOut']); assert.equal(r2[2].soldOut, true);

// Hidden items: Coming Soon, no price; look hidden when only the viewed product is buyable
assert.deepEqual(run([look('l3', 'Live', ['vBag', 'vSoon', 'vFree', 'vEar'])])[0].items.map(i => i.productId), ['pBag', 'pEar']);
assert.equal(run([look('l4', 'Live', ['vBag', 'vSoon', 'vFree', 'vOut'])]).length, 0);

// Viewed product sold out but another item in stock: look still shows
assert.equal(run([look('l5', 'Live', ['vOut', 'vEar'])], 'pOut').length, 1);

// Dates
assert.equal(run([look('d1', 'Live', ['vBag', 'vEar'], { fields: { 'Start Date': '2026-12-20' } })]).length, 0);
assert.equal(run([look('d2', 'Live', ['vBag', 'vEar'], { fields: { 'End Date': '2026-12-01' } })]).length, 0);

// Several looks: where the product is the hero first, then newest
const m = run([look('old', 'Live', ['vBag', 'vEar'], { hero: ['pEar'], created: '2026-11-01T00:00:00Z' }), look('new', 'Live', ['vBag', 'vNeck'], { hero: ['pEar'], created: '2026-12-01T00:00:00Z' }), look('hero', 'Live', ['vBag', 'vEar'], { created: '2026-10-01T00:00:00Z' })]);
assert.deepEqual(m.map(x => x.id), ['hero', 'new', 'old']);

// Sale price flows through
const saleProduct = prod('pSale', 'Sale Bag', 1000, { original_price: 1500 });
productsById.set('pSale', saleProduct); const vs = vr('vSale', ['pSale']); variantsById.set('vSale', vs); variantsByProduct.set('pSale', [vs]);
const sale = run([look('s', 'Live', ['vSale', 'vEar'])], 'pSale')[0].items[0];
assert.equal(sale.price, 1000); assert.equal(sale.originalPrice, 1500);
console.log('looks: all tests passed');
