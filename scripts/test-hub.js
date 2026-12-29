// Rule checks for the Control Hub summary (lib/hub.js) and its route lock. No network needed.
//   node scripts/test-hub.js
const { buildHub, summariseMtd, actionName, monthKeys } = require('../lib/hub');
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
const rec = (id, fields) => ({ id, fields });

ok(JSON.stringify(monthKeys('2026-07', '2026-12')) === '["2026-07","2026-08","2026-09","2026-10","2026-11","2026-12"]', 'months run Jul to the current month');
ok(monthKeys('2026-11', '2027-02').length === 4, 'months roll over the year end');
ok(actionName('🔴 Clear now — markdown/bundle') === 'Clear now', 'action: clear now');
ok(actionName('🟢 On track — hold') === 'Hold', 'action: on track becomes Hold');
ok(actionName('🟢 Winner — replenish; test a price rise') === 'Winner', 'action: winner');
ok(actionName('🟠 Investigate — page/price; test 10% off') === 'Investigate', 'action: investigate');

const orders = [
  rec('o1', { 'Order Date': '2026-12-05', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 1000, 'Delivery Fee': 350, 'Rider Cost': 250, Customer: ['c1'] }),
  rec('o2', { 'Order Date': '2026-12-09', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 2000, 'Delivery Fee': 0, Customer: ['c1'] }),
  rec('o3', { 'Order Date': '2026-12-10', 'Payment Status': 'Paid', Status: 'Cancelled', Subtotal: 0, 'Delivery Fee': 450 }),
  rec('o4', { 'Order Date': '2026-06-30', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 999 }),
  rec('o5', { 'Web Ref': 'BB-ABC', 'Payment Status': 'Pending', Status: 'Delivered', Total: 1850 }),
  rec('o6', { 'Web Ref': 'BB-OLD', 'Payment Status': 'Paid', 'Order Date': '2026-11-02', Status: 'Delivered', Subtotal: 500 }),
];
const items = [
  rec('i1', { Order: ['o1'], Variant: ['v1'], Quantity: 2, Subtotal: 1000 }),
  rec('i2', { Order: ['o2'], Variant: ['v2'], Quantity: 1, Subtotal: 2000 }),
  rec('i3', { Order: ['o3'], Variant: ['v1'], Quantity: 1, Subtotal: 700 }),
];
const stock = [
  rec('s1', { 'Product Name': 'Bag A', 'Style Code': 'SHB-001', Category: 'Bags', 'Stock on hand': 3, 'Units sold': 1, 'Stock value (KES)': 3000, 'Avg weekly sales': 0.5, 'Recommended action': '🟢 On track — hold', Variant: ['v1'] }),
  rec('s2', { 'Product Name': 'Bag A', 'Style Code': 'SHB-001', Category: 'Bags', 'Stock on hand': 1, 'Units sold': 0, 'Stock value (KES)': 1000, 'Avg weekly sales': 0, 'Recommended action': '🔴 Clear now — markdown/bundle', Variant: [] }),
  rec('s3', { 'Product Name': 'Ring B', 'Style Code': 'RNG-001', Category: 'Jewellery', 'Stock on hand': 0, 'Units sold': 2, 'Stock value (KES)': 0, 'Recommended action': '⚪ Out of stock — reorder if a winner', Variant: ['v2'] }),
];
const customers = [rec('c1', { Orders: ['o1', 'o2'] }), rec('c2', { Orders: ['o3'] })];
const h = buildHub({ orders, items: items.map(i => i.id === 'i1' ? rec('i1', { ...i.fields, 'Unit WAC': 500 }) : i), customers, stockItems: stock, expenses: [rec('e1', { Amount: 1200 })], today: '2026-12-22' });
const dec = h.months.find(m => m.key === '2026-12'), nov = h.months.find(m => m.key === '2026-11');

ok(dec.n === 2 && dec.s === 3000, 'December: paid orders only, cancelled one left out (2 orders, 3,000)');
ok(dec.f === 350 && dec.r === 250, 'delivery fees and rider cost summed from counted orders');
ok(nov.n === 1 && nov.s === 500, 'a paid order with a Web Ref is a sale');
ok(h.months.length === 6 && h.months[0].key === '2026-07', 'orders before July are not counted');
ok(h.pending.length === 1 && h.pending[0].ref === 'BB-ABC' && h.pending[0].total === 1850, 'unpaid web order is listed as pending');
ok(h.unitsSold === 3 && h.categories.find(c => c.name === 'Bags').units === 2, 'units by category skip cancelled orders');
ok(h.customers.total === 2 && h.customers.repeat === 1, 'repeat customers = more than one counted order');
const a = h.grid.find(g => g.name === 'Bag A'), b = h.grid.find(g => g.name === 'Ring B');
ok(a.onhand === 4 && a.sold === 1 && a.val === 4000, 'stock rows group by product and sum');
ok(a.action === 'Clear now' && a.flag === 'r', 'row takes the most urgent action among variants in stock');
ok(a.wos === 8 && a.strp === 0.2, 'weeks of stock = on hand / weekly sales; sell-through = sold / (sold + on hand)');
ok(b.action === 'Out of stock' && b.wos === null, 'zero stock shows Out of stock');

ok(h.variants === 3 && h.lines.total === 2 && h.lines.costed === 1, 'variant count and product-cost coverage (counted orders only)');
ok(h.expenses.count === 1 && h.expenses.total === 1200, 'recorded operating expenses counted');

// GA4 shaping (no network): a recorded-style batchRunReports response
const ga4 = require('../lib/ga4');
const R = (d, m) => ({ dimensionValues: d.map(value => ({ value })), metricValues: m.map(value => ({ value: String(value) })) });
const g = ga4.shapeGa4([
  { rows: [R([], [7400, 9400, 9600, 25, 123456.5])] },
  { rows: [R(['Paid Social'], [5000, 10]), R(['Direct'], [800, 5])] },
  { rows: [R(['view_item'], [4000, 9800]), R(['purchase'], [25, 25])] }, // add_to_cart + begin_checkout missing -> 0
  { rows: [R(['20261227'], [300, 280])] },
  { rows: [R(['Bags & Wallets'], [2700])] },
], 535621318);
ok(g.connected && g.propertyId === '535621318' && g.totals.sessions === 7400 && g.totals.users === 9400 && g.totals.purchases === 25, 'ga4: totals read in order');
ok(g.channels.length === 2 && g.channels[0].name === 'Paid Social' && g.channels[0].sessions === 5000, 'ga4: channels keep order');
ok(g.funnel.map(f => f.event).join() === 'view_item,add_to_cart,begin_checkout,purchase' && g.funnel[0].users === 4000 && g.funnel[1].users === 0 && g.funnel[3].users === 25, 'ga4: funnel is always the four steps, missing events are 0');
ok(g.daily[0].date === '2026-12-27' && g.pages[0].views === 2700, 'ga4: dates formatted, pages listed');
ok(ga4.shapeGa4([], 1).totals.sessions === 0 && ga4.shapeGa4(undefined, 1).channels.length === 0, 'ga4: empty report does not crash');
const key = require('crypto').generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const keyJson = JSON.stringify({ client_email: 'x@y.iam.gserviceaccount.com', private_key: key });
ok(ga4.parseCredentials(keyJson).client_email === 'x@y.iam.gserviceaccount.com', 'ga4: raw JSON key accepted');
ok(ga4.parseCredentials(Buffer.from(keyJson).toString('base64')).private_key.includes('BEGIN PRIVATE KEY'), 'ga4: base64 key accepted');
ok(ga4.parseCredentials(keyJson.replace(/\\n/g, '\\n')) !== null && ga4.parseCredentials('nonsense') === null && ga4.parseCredentials('') === null, 'ga4: bad key rejected');
ok(!ga4.configured({}) && !ga4.configured({ GA4_PROPERTY_ID: '1' }) && ga4.configured({ GA4_PROPERTY_ID: '1', GA4_SERVICE_ACCOUNT_JSON: 'x' }), 'ga4: needs both env vars');
ok(ga4.configured({ GA4_PROPERTY_ID: '1', GA4_OAUTH_CLIENT_ID: 'a', GA4_OAUTH_CLIENT_SECRET: 'b', GA4_OAUTH_REFRESH_TOKEN: 'c' }), 'ga4: OAuth env vars alone are enough');
ok(!ga4.configured({ GA4_PROPERTY_ID: '1', GA4_OAUTH_CLIENT_ID: 'a', GA4_OAUTH_CLIENT_SECRET: 'b' }), 'ga4: OAuth needs all three values');
ga4.fetchGa4({}).then(r => ok(r.connected === false, 'ga4: not configured -> connected:false, no network call'));

// Month to date vs same days last month
const mo = [
  rec('m1', { 'Order Date': '2026-11-03', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 100, 'Delivery Fee': 10, 'Rider Cost': 5 }),
  rec('m2', { 'Order Date': '2026-11-29', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 200 }),
  rec('m3', { 'Order Date': '2026-11-30', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 400 }),
  rec('m4', { 'Order Date': '2026-12-02', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 1000 }),
  rec('m5', { 'Order Date': '2026-12-29', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 50 }),
  rec('m6', { 'Order Date': '2026-12-30', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 999 }),
  rec('m7', { 'Order Date': '2026-12-05', 'Payment Status': 'Paid', Status: 'Cancelled', Subtotal: 777 }),
];
const t = summariseMtd(mo, '2026-12-29');
ok(t.cur.s === 1050 && t.cur.n === 2, 'MTD: this month counts only days up to today, cancelled left out');
ok(t.prev.s === 300 && t.prev.n === 2 && t.prevDay === 29, 'MTD: last month counts the same days only (30 Nov excluded)');
ok(t.prev.f === 10 && t.prev.r === 5, 'MTD: delivery fees and rider cost carried');
ok(summariseMtd(mo, '2026-03-31') === null, 'MTD: null when last month is before the hub start');
ok(summariseMtd([rec('a', { 'Order Date': '2027-02-28', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 1 }), rec('b', { 'Order Date': '2027-01-31', 'Payment Status': 'Paid', Status: 'Delivered', Subtotal: 2 })], '2027-02-28').prev.s === 0 && summariseMtd([], '2027-03-31').prevDay === 28 && summariseMtd([], '2027-01-15').prevKey === '2026-12', 'MTD: 31 Jan order is outside "to 28 Feb"; 31 Mar compares to end of Feb; January looks back to December');
ok(h.mtd && h.mtd.curKey === '2026-12' && h.mtd.day === 22, 'summary carries mtd');

// Route lock
const router = require('../routes/hub');
const call = (headers, hubKey) => new Promise((resolve) => {
  if (hubKey === undefined) delete process.env.HUB_KEY; else process.env.HUB_KEY = hubKey;
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, b }); return this; }, set() {} };
  router.handle({ method: 'GET', url: '/', headers, get: () => '' }, res, () => resolve({ code: 'next' }));
});
(async () => {
  ok((await call({}, undefined)).code === 404, 'off (404) while HUB_KEY is not set');
  ok((await call({}, 'secret')).code === 401, '401 without a key');
  ok((await call({ 'x-hub-key': 'wrong!' }, 'secret')).code === 401, '401 with a wrong key');
  ok((await call({ 'x-hub-key': 'secret'.slice(0, 3) }, 'secret')).code === 401, '401 with a short key (no length crash)');
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
