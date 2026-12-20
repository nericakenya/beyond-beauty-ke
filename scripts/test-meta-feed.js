// Rule checks for the Meta catalogue feed (lib/meta-feed.js). No network needed.
//   node scripts/test-meta-feed.js
const { buildFeed, toCsv, COLUMNS } = require('../lib/meta-feed');
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };

const im = (id, mime = 'image/jpeg', name = null) => ({ att_id: id, mime, name, filename: id + '.x', full: 'f' + id, thumb: 't' + id });
const base = (o) => ({ id: 'recP', name: 'Test Bag', status: null, description: 'A bag.', price: 1000, original_price: null,
  cat_name: 'Accessories', sub_name: 'Bags & Wallets', sec_name: 'Clutches', badges: [], badge_flags: [], images: [im('att1')],
  total_stock_quantity: 3, sold_out: false, split_colours: false, brand: null, materials: null, ...o });
const deps = {
  applySale: (p, v) => v,
  nameWithColour: (n, c) => (new RegExp(`(^|[^a-z0-9])${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i").test(n) ? n : `${n} in ${c}`),
  buildColourGroups: (p, variants) => {
    const by = new Map(); variants.filter(v => v.active && v.colour).forEach(v => by.set(v.colour, [...(by.get(v.colour) || []), v]));
    if (by.size < 2) return [];
    return [...by].map(([colour, vs]) => ({ colour, variants: vs, images: p.images.filter(i => i.name === colour), stock: vs.reduce((s, v) => s + v.stock_quantity, 0), price: p.price, original_price: p.original_price }));
  },
};
const run = (products, variants = new Map()) => buildFeed({ products, variantsByProduct: variants, origin: 'https://x.test', deps });

let f = run([base({})]);
ok(f.rows.length === 1 && f.rows[0].id === 'recP' && f.rows[0].item_group_id === '', 'plain product: one row, id = product record ID, no group');
ok(f.rows[0].image_link === 'https://x.test/feed/img/att1.jpg', 'image link is the stable /feed/img URL');
ok(f.rows[0].price === '1000.00 KES' && f.rows[0].sale_price === '', 'price formatted, no sale price');

f = run([base({ status: 'Draft' }), base({ id: 'recC', badge_flags: ['Coming Soon'] })]);
ok(f.rows.length === 0 && f.excluded.length === 2, 'Draft and Coming Soon are left out and reported');

f = run([base({ images: [im('w', 'image/webp'), im('j', 'image/jpeg'), im('p', 'image/png'), im('j', 'image/jpeg')] })]);
ok(f.rows[0].image_link.endsWith('/j.jpg') && f.rows[0].additional_image_link === 'https://x.test/feed/img/p.png', 'WebP skipped, duplicates dropped, PNG keeps .png');
f = run([base({ images: [im('w', 'image/webp')] })]);
ok(f.rows.length === 0 && /JPEG\/PNG/.test(f.excluded[0].reason), 'product with only WebP photos is left out with a reason');

f = run([base({ price: 700, original_price: 1000 })]);
ok(f.rows[0].price === '1000.00 KES' && f.rows[0].sale_price === '700.00 KES' && f.rows[0].custom_label_1 === 'Sale', 'sale: price = original, sale_price = current');

f = run([base({ sold_out: true, total_stock_quantity: 0 })]);
ok(f.rows[0].availability === 'out of stock' && f.rows[0].inventory === 0, 'sold out stays in the feed as out of stock');
f = run([base({ total_stock_quantity: 1 })]);
ok(f.rows[0].custom_label_3 === 'Last piece', 'one left is labelled Last piece');

const vars = new Map([['recP', [
  { active: true, colour: 'Black', stock_quantity: 2 }, { active: true, colour: 'Tan', stock_quantity: 0 }, { active: false, colour: 'Red', stock_quantity: 5 }]]]);
f = run([base({ split_colours: true, images: [im('b', 'image/jpeg', 'Black'), im('t', 'image/jpeg', 'Tan')] })], vars);
ok(f.rows.length === 2 && f.rows.every(r => r.item_group_id === 'recP_group'), 'split-colour product: one row per active colour, shared item_group_id');
ok(f.rows.map(r => r.id).join() === 'recP_black,recP_tan' && f.rows[0].title === 'Test Bag in Black', 'colour row ids are product id + colour, titles carry the colour');
ok(f.rows[0].availability === 'in stock' && f.rows[1].availability === 'out of stock', 'availability follows each colour\'s own stock');
ok(f.rows[0].link.endsWith('?id=recP&colour=Black'), 'colour row links to that colour');

f = run([base({ split_colours: true }), ], new Map([['recP', [{ active: true, colour: 'Black', stock_quantity: 1 }]]]));
ok(f.rows.length === 1 && f.rows[0].id === 'recP' && f.rows[0].color === 'Black', 'one colour only: stays one row with the product ID, colour filled in');

f = run([base({ name: 'Say "hi", ok', description: 'line one\n- point\nline two' })]);
const csv = toCsv(f.rows);
ok(csv.split('\r\n')[0] === COLUMNS.join(',') && csv.includes('"Say ""hi"", ok"'), 'CSV header and quoting');
ok(!/\n(?!$)/.test(csv.replace(/\r\n/g, '')) && f.rows[0].description === 'line one • point line two', 'descriptions are flattened to one line');
f = run([base({ cat_name: 'Beauty', sub_name: 'Skincare', sec_name: '' }), base({ id: 'r2', sub_name: 'Jewellery', sec_name: 'Rings', cat_name: 'Accessories' })]);
ok(/Skin Care/.test(f.rows[0].google_product_category) && /Rings/.test(f.rows[1].google_product_category), 'Google category mapping');
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
