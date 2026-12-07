// Behaviour checks for the shared bag panel, the WhatsApp checkout and the order-sent screen.
// Needs the dev server. node scripts/test-checkout.js [baseUrl]   (PLAYWRIGHT_CORE = path to playwright-core)
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
const CART = [
  { id: 'recT1', sku: 'T-1', name: 'Quilted Jewel Box · Black', price: 2099, original_price: 2790, image_url: '/images/logo.png', qty: 1 },
  { id: 'recT2', name: 'Lavigne Round Bag · Black', price: 1950, image_url: '/images/logo.png', qty: 1 },
];
(async () => {
  const b = await chromium.launch();
  const mk = async (w, h, mobile, cart) => {
    const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
    const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.addInitScript(items => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bb_cart', JSON.stringify(items)); sessionStorage.setItem('seeded', '1'); } }, cart || []);
    await p.route(/maps\.googleapis\.com/, r => r.abort());   // use the delivery-area list, not Google Places
    await p.route(/\/api\/products\/rec/, r => r.abort());    // test lines are not in Airtable
    return p;
  };

  // ── the bag panel on the shop ──
  let p = await mk(390, 844, true, CART);
  await p.goto(base + '/shop/accessories', { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('#productGrid .bb-product-card', { timeout: 90000 }); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => document.getElementById('cartCount').textContent === '2'), 'shop: bag count shows 2');
  await p.click('#bagBtn'); await p.waitForTimeout(700);
  ok(await p.evaluate(() => !document.getElementById('bagLayer').hidden && /Your bag \(2\)/.test(document.getElementById('bagTitle').textContent)), 'shop: header bag opens the shared bag panel');
  ok(await p.evaluate(() => /Spend KSh 3,451 more for free Nairobi delivery/.test(document.getElementById('bagStrip').textContent)), 'shop: free-delivery progress from the shared setting');
  ok(await p.evaluate(() => /wa\.me\/254114481515\?text=/.test(document.getElementById('bagWhatsapp').href) && /Subtotal%3A%20KSh%204%2C049/.test(document.getElementById('bagWhatsapp').href)), 'shop: ORDER ON WHATSAPP carries the lines and subtotal');
  await p.click('.bb-bagline [data-act="inc"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => /Your bag \(3\)/.test(document.getElementById('bagTitle').textContent) && document.getElementById('cartCount').textContent === '3'), 'shop: stepper updates the bag and the header count');
  await p.click('.bb-bagline [data-act="rm"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('bb_cart')).length === 1), 'shop: Remove takes the line out of the saved bag');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.getElementById('bagLayer').hidden), 'shop: Esc closes the bag');
  ok(p.errs.length === 0, 'shop: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // ── checkout, phone ──
  p = await mk(390, 844, true, CART);
  await p.goto(base + '/checkout', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => document.getElementById('sendBtn').disabled), 'checkout: send button inactive on load');
  ok(await p.evaluate(() => /Add your name, WhatsApp number, delivery location and address details/.test(document.getElementById('sendNote').textContent)), 'checkout: says what is missing');
  ok(await p.evaluate(() => /Checkout · 2 items/.test(document.getElementById('sumBarLabel').textContent) && /4,049|4,399/.test(document.getElementById('sumBarTotal').textContent)), 'checkout: summary bar shows items and total');
  ok(await p.evaluate(() => document.getElementById('orderSummary').hidden), 'checkout: items collapsed');
  await p.click('#sumBar'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById('orderSummary').hidden && document.getElementById('sumBar').getAttribute('aria-expanded') === 'true' && document.querySelectorAll('#orderSummary .bb-co__item').length === 2), 'checkout: tap the bar to open the items');
  await p.fill('#customerName', 'Wanjiru Kamau'); await p.fill('#customerPhone', '0712345678');
  await p.selectOption('#deliveryZone', 'nairobi'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.getElementById('sendBtn').disabled && /address details/.test(document.getElementById('sendNote').textContent)), 'checkout: still inactive without the address');
  ok(await p.evaluate(() => /Nairobi rate · KSh 350 · Pay on delivery/.test(document.getElementById('zoneNote').textContent)), 'checkout: Nairobi shows its rate and pay-on-delivery');
  await p.fill('#deliveryAddress', 'Apt 4B, Kilimani Heights'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById('sendBtn').disabled), 'checkout: button active when everything is filled');
  ok(await p.evaluate(() => /Delivery · Nairobi/.test(document.getElementById('orderSummary').textContent) && /KSh 4,399/.test(document.getElementById('orderSummary').textContent)), 'checkout: total includes the Nairobi fee');
  await p.selectOption('#deliveryZone', 'outside'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => /Pay in full before we dispatch/.test(document.getElementById('zoneNote').textContent)), 'checkout: outside Nairobi says pay before dispatch');
  // sending: window.open is captured; the sent screen shows the web reference
  await p.evaluate(() => { window.__opened = null; window.open = (u) => { window.__opened = u; return {}; }; });
  await p.click('#sendBtn'); await p.waitForTimeout(400);
  const sent = await p.evaluate(() => ({ url: window.__opened, shown: !document.getElementById('coSent').hidden, formHidden: document.getElementById('coMain').hidden, ref: document.getElementById('sentRef').textContent, pay: document.getElementById('sentPay').textContent, items: document.getElementById('sentItems').textContent, again: document.getElementById('sentAgain').href }));
  const msgRef = decodeURIComponent(sent.url.split('text=')[1]).match(/Ref: (BB-W\w+)/);
  ok(sent.shown && sent.formHidden, 'sent: the order-sent screen replaces the form');
  ok(!!msgRef && sent.ref.endsWith(msgRef[1]), 'sent: shows the same web reference as the WhatsApp message (' + (msgRef && msgRef[1]) + ')');
  ok(/Pay in full before we dispatch/.test(sent.pay) && /2 items/.test(sent.items) && decodeURIComponent(sent.again) === decodeURIComponent(sent.url), 'sent: payment rule, items and "open WhatsApp again" use the same message');
  ok(p.errs.length === 0, 'checkout: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // ── empty bag, tablet, desktop ──
  p = await mk(390, 844, true, []);
  await p.goto(base + '/checkout', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => /Your bag is empty/.test(document.getElementById('checkoutInner').textContent)), 'checkout: empty bag message');
  await p.context().close();
  p = await mk(1440, 900, false, CART);
  await p.goto(base + '/checkout', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => getComputedStyle(document.getElementById('asideSummary')).display !== 'none' && getComputedStyle(document.querySelector('.bb-co__sumwrap')).display === 'none' && getComputedStyle(document.querySelector('.bb-co__aside')).position === 'sticky'), 'desktop: summary sits beside the form (sticky), no bar');
  await p.context().close();
  p = await mk(834, 1112, true, CART);
  await p.goto(base + '/checkout', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => Math.round(document.querySelector('.bb-co__col').getBoundingClientRect().width) === 640), 'tablet: one 640px column');
  await p.context().close();
  await b.close();
  console.log(failed ? failed + ' FAILED' : 'all checkout checks passed');
  process.exit(failed ? 1 : 0);
})();
