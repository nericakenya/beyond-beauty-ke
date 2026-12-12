// Checks the badge and tag rules in public/js/badges.js.  Run: node scripts/test-badges.js
const assert = require('assert');
const bb = require('../public/js/badges');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok  ' + name); }

// A product as the API sends it
function product({ stock = 10, price = 2000, was = null, flags = [], ageDays = 100, listedOn = '2026-01-01', tags, photo } = {}) {
  const badges = bb.badgeNames({ flags, stock, hasPrice: !!price, onSale: was != null, ageDays, listedOn });
  return {
    badges, price, original_price: was, total_stock_quantity: stock,
    sold_out: badges.includes('Out of Stock'), quality_tags: tags, photo_badge: photo,
  };
}
const labels = o => bb.availability(product(o)).map(b => b.label);

test('nothing applies → no badge', () => assert.deepStrictEqual(labels(), []));
test('Sale shows the real percentage', () => {
  assert.deepStrictEqual(labels({ price: 2099, was: 2790 }), ['25% OFF']);
  assert.deepStrictEqual(labels({ price: 1800, was: 2000 }), ['10% OFF']);
  assert.deepStrictEqual(labels({ price: 1999.99, was: 2000 }), []);
});
test('Only X Left: 1 always, 2 only after 60 days, real number', () => {
  assert.deepStrictEqual(labels({ stock: 1, ageDays: 0 }), ['Only 1 Left']);
  assert.deepStrictEqual(labels({ stock: 2, ageDays: 59 }), []);
  assert.deepStrictEqual(labels({ stock: 2, ageDays: 60 }), ['Only 2 Left']);
  assert.deepStrictEqual(labels({ stock: 3, ageDays: 400 }), []);
});
test('Out of Stock stands alone', () =>
  assert.deepStrictEqual(labels({ stock: 0, was: 3000, flags: ['New In', 'Selling Fast'] }), ['Out of Stock']));
test('no price and no stock → not Out of Stock', () => assert.deepStrictEqual(labels({ stock: 0, price: null }), []));
test('Coming Soon stands alone, even with no stock', () => {
  assert.deepStrictEqual(labels({ stock: 0, flags: ['Coming Soon', 'New In'] }), ['Coming Soon']);
  assert.deepStrictEqual(labels({ stock: 1, was: 3000, flags: ['Coming Soon'] }), ['Coming Soon']);
});
test('New In and Selling Fast only when Airtable sets them', () => {
  assert.deepStrictEqual(labels({ ageDays: 1 }), []);
  assert.deepStrictEqual(labels({ flags: ['New In'] }), ['New In']);
  assert.deepStrictEqual(labels({ flags: ['Selling Fast'] }), ['Selling Fast']);
  assert.deepStrictEqual(labels({ flags: ['Selling Fast', 'New In'] }), ['Selling Fast', 'New In']);
});
test('at most two, picked by priority, drawn Sale first', () => {
  assert.deepStrictEqual(labels({ stock: 1, was: 3000, flags: ['New In'] }), ['33% OFF', 'Only 1 Left']);
  assert.deepStrictEqual(labels({ was: 3000, flags: ['New In', 'Selling Fast'] }), ['33% OFF', 'Selling Fast']);
  assert.deepStrictEqual(labels({ stock: 1, flags: ['New In'] }), ['Only 1 Left', 'New In']);
});
test('Selling Fast never with Only X Left', () =>
  assert.deepStrictEqual(labels({ stock: 1, flags: ['Selling Fast', 'New In'] }), ['Only 1 Left', 'New In']));
test('one-off: stock added 21 Nov–5 Dec with 1 left shows New In until 19 Dec', () => {
  const expected = bb.todayNairobi() < '2026-12-19' ? ['New In'] : ['Only 1 Left'];
  assert.deepStrictEqual(labels({ stock: 1, ageDays: 3, listedOn: '2026-12-01' }), expected);
  assert.deepStrictEqual(labels({ stock: 2, ageDays: 3, listedOn: '2026-12-01' }), []);
  assert.deepStrictEqual(labels({ stock: 1, ageDays: 3, listedOn: '2026-12-06' }), ['Only 1 Left']);
});

const photo = o => bb.photoBadge(product(o));
test('quality: nothing set → nothing shown', () => {
  assert.strictEqual(photo({}), null);
  assert.strictEqual(bb.tagsHtml(product({})), '');
  assert.strictEqual(bb.photoBadgeHtml(product({}), 'card'), '');
});
test('Auto follows the priority order', () => {
  assert.strictEqual(photo({ tags: ['Lined interior', 'Handmade', 'Made in Kenya'] }), 'Made in Kenya');
  assert.strictEqual(photo({ tags: ['100% Leather', 'Handmade'], photo: 'Auto' }), 'Handmade');
  assert.strictEqual(photo({ tags: ['Fits a phone', 'Adjustable strap'] }), 'Adjustable strap');
});
test('a product can override the photo badge, or hide it', () => {
  assert.strictEqual(photo({ tags: ['Handmade', 'Gold-plated'], photo: 'Gold-plated' }), 'Gold-plated');
  assert.strictEqual(photo({ tags: ['Handmade'], photo: 'None' }), null);
  assert.deepStrictEqual(bb.qualityTags(product({ photo: 'Nickel-free' })), ['Nickel-free']);
});
test('every fact shows as a tag, in the brief’s order', () =>
  assert.deepStrictEqual(bb.qualityTags(product({ tags: ['Fits a phone', '100% Leather', 'Handmade'] })), ['Handmade', '100% Leather', 'Fits a phone']));
test('Leather, Suede and Vegan Leather never together (conflicting data shows none)', () => {
  assert.deepStrictEqual(bb.qualityTags(product({ tags: ['100% Leather', 'Vegan Leather', 'Handmade'] })), ['Handmade']);
  assert.strictEqual(photo({ tags: ['100% Leather'], photo: '100% Suede' }), null);
});
test('all 13 labels exist', () => assert.strictEqual(bb.QUALITY.length, 13));

const line = (o, extra = {}) => {
  const p = product(o);
  return { price: p.price, original_price: p.original_price, ...extra, live: p };
};
test('bag: only Only X Left and Out of Stock become badges; quality is a text line', () => {
  const sale = bb.bagLineHtml(line({ was: 3000, flags: ['New In', 'Selling Fast'], tags: ['100% Leather'] }));
  assert(!sale.includes('data-badge'));
  assert(sale.includes('>100% leather<'));
  assert(bb.bagLineHtml(line({ stock: 2 })).includes('Only 2 Left'));
  assert(bb.bagLineHtml(line({ tags: ['Made in Kenya'] })).includes('>Made in Kenya<'));
});
test('bag: sold-out line is flagged, blocks checkout and leaves the totals', () => {
  const cart = [line({}), line({ stock: 0 })];
  assert(bb.bagLineHtml(cart[1]).includes(bb.SOLD_OUT_MESSAGE));
  assert.strictEqual(bb.bagBlocked(cart), true);
  assert.strictEqual(bb.payableLines(cart).length, 1);
  assert.strictEqual(bb.bagBlocked([line({})]), false);
});
test('bag: a line with no live data yet shows nothing', () => {
  assert.strictEqual(bb.bagLineHtml({ price: 100 }), '');
  assert.strictEqual(bb.lineSoldOut({ price: 100 }), false);
});
test('no icons in the markup', () => {
  const p = product({ was: 3000, stock: 1, tags: ['Handmade'] });
  assert(!/<svg|<img|<i\b/.test(bb.availabilityHtml(p, 'card') + bb.photoBadgeHtml(p, 'card') + bb.tagsHtml(p)));
});

// ── Buy the Look badge (V1) ──
test('look photo: matched by file name, case and spaces ignored, blank never matches', () => {
  assert.strictEqual(bb.isLookPhoto({ filename: ' CRB-001_Model_02.JPG ' }, 'crb-001_model_02.jpg'), true);
  assert.strictEqual(bb.isLookPhoto({ filename: 'CRB-001_03.jpg' }, 'crb-001_model_02.jpg'), false);
  assert.strictEqual(bb.isLookPhoto({ filename: '' }, ''), false);
  assert.strictEqual(bb.isLookPhoto({ filename: '' }, 'a.jpg'), false);
  assert.strictEqual(bb.isLookPhoto(null, 'a.jpg'), false);
  assert.strictEqual(bb.isLookPhoto({ filename: 'a.jpg' }, undefined), false);
  // several Look Images: any of them matches
  assert.strictEqual(bb.isLookPhoto({ filename: 'b.jpg' }, ['a.jpg', 'B.jpg']), true);
  assert.strictEqual(bb.isLookPhoto({ filename: 'c.jpg' }, ['a.jpg', 'b.jpg']), false);
  assert.strictEqual(bb.isLookPhoto({ filename: 'c.jpg' }, []), false);
});
test('look badge: words on the hero, icon only on the thumbnail chip', () => {
  assert(/Buy the Look<\/span>/.test(bb.lookBadgeHtml()) && /<button type="button"/.test(bb.lookBadgeHtml()));
  assert(!/Buy the Look/i.test(bb.lookChipHtml().replace(/data-badge="look"/, '')), 'chip has no words');
  assert(/<svg/.test(bb.lookChipHtml()));
});

console.log(`\n${passed} checks passed`);
