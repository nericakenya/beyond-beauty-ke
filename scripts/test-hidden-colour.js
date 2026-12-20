// Rule checks for products with a colour ticked "Hide on website". No network needed.
//   node scripts/test-hidden-colour.js
const { withoutHiddenVariants } = require('../routes/products');
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
const im = (name, filename) => ({ name, filename, thumb: 't' + filename, full: 'f' + filename });
const v = (colour, hidden = false) => ({ colour, hidden, active: !hidden, stock_quantity: 2 });
const prod = (o = {}) => ({ name: 'Classic Leather Patch Backpack', split_colours: true, price: 4700, original_price: null,
  badge_flags: [], badges: [], images: [im('Black', 'b1'), im('All', 'BLAC_pair'), im('Khaki', 'k1'), im('Khaki', 'k2'), im('All', 'KHAK_pair')], ...o });

let r = withoutHiddenVariants(prod(), [v('Khaki'), v('Black', true)]);
ok(r.name === 'Classic Leather Patch Backpack in Khaki', 'one colour left: name carries the colour');
ok(r.images.map(i => i.filename).join() === 'k1,k2' && r.image_url === 'tk1', 'group photos and hidden colour photos go; hero is Khaki');

r = withoutHiddenVariants(prod({ name: 'Khaki Backpack' }), [v('Khaki'), v('Black', true)]);
ok(r.name === 'Khaki Backpack', 'name already has the colour: unchanged');

r = withoutHiddenVariants(prod({ split_colours: false }), [v('Khaki'), v('Black', true)]);
ok(r.name === 'Classic Leather Patch Backpack', 'not a split-colours product: name unchanged');

r = withoutHiddenVariants(prod({ images: [im('Black', 'b1'), im('Khaki', 'k1'), im('Red', 'r1'), im('All', 'pair')] }), [v('Khaki'), v('Red'), v('Black', true)]);
ok(r.name === 'Classic Leather Patch Backpack' && r.images.map(i => i.filename).join() === 'k1,r1', 'two colours left: name unchanged, group photo gone');

r = withoutHiddenVariants(prod(), [v('Khaki'), v('Black')]);
ok(r === prod() || r.images.length === 5 && r.name === 'Classic Leather Patch Backpack', 'nothing hidden: untouched');

r = withoutHiddenVariants(prod(), [v('Khaki', true), v('Black', true)]);
ok(r === null, 'everything hidden: product leaves the site');
process.exit(failed ? 1 : 0);
