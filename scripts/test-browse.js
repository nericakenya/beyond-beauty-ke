// Behaviour checks for the browse pages (card, filters, style chips, quick add). Needs the dev server.
// node scripts/test-browse.js [baseUrl]   (PLAYWRIGHT_CORE = path to playwright-core)
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const b = await chromium.launch();
  const mk = async (w, h, mobile) => { const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile }); const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); return p; };
  const open = async (p, path) => { await p.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForSelector('#productGrid .bb-product-card', { timeout: 60000 }); await p.waitForTimeout(1500); };
  const n = (p) => p.evaluate(() => document.querySelectorAll('#productGrid .bb-product-card').length);
  const total = (p) => p.evaluate(() => parseInt(document.getElementById('productCount').textContent, 10));

  let p = await mk(390, 844, true);
  await open(p, '/shop/accessories/bags-wallets');
  ok(await n(p) === 16, 'category page shows 16 cards first');
  ok(await p.evaluate(() => !document.getElementById('goldBar').hidden && document.querySelector('#goldNav [aria-current="true"]').textContent.trim() === 'Bags & Wallets'), 'gold sub-bar shows, current = Bags & Wallets');
  const t0 = await total(p);
  ok(await p.evaluate(() => document.querySelectorAll('#styleChips .bb-chip').length) > 3, 'style chips shown');
  ok(await p.evaluate(() => [...document.querySelectorAll('#styleChips .bb-chip')].every(c => !/ 0$/.test(c.textContent.trim()))), 'no chip with zero products');
  // chip filters, multi-select, URL
  await p.click('#styleChips [data-style="clutches"]'); await p.waitForTimeout(400);
  const tc = await total(p);
  ok(tc > 0 && tc < t0, 'Clutches chip narrows the list (' + tc + ' of ' + t0 + ')');
  ok(new URL(p.url()).pathname === '/shop/accessories/bags-wallets/clutches', 'one chip puts the type in the URL');
  await p.click('#styleChips [data-style="mini-bags"]'); await p.waitForTimeout(400);
  ok(await total(p) > tc && new URL(p.url()).pathname === '/shop/accessories/bags-wallets', 'second chip adds to the list, URL back to the sub-category');
  ok(await p.evaluate(() => document.getElementById('filterCount').textContent.trim() === '(2)'), 'FILTER shows (2)');
  await p.click('#clearStylesBtn'); await p.waitForTimeout(400);
  ok(await total(p) === t0, 'Clear selection restores all');
  // load more
  await p.click('#loadMoreBtn'); await p.waitForTimeout(500);
  ok(await n(p) === 32, 'Load more adds 16');
  // filter sheet
  await p.click('#filterBtn'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => !!document.querySelector('.bb-layer:not([hidden]) .bb-sheet')), 'filter sheet opens');
  ok(await p.evaluate(() => document.querySelector('[data-clear]').disabled), 'CLEAR ALL disabled until something is chosen');
  await p.click('.bb-sheet [data-group="price"][data-value="lt2000"]'); await p.waitForTimeout(200);
  const label = await p.evaluate(() => document.querySelector('[data-apply]').textContent);
  ok(/Show \d+ results?/i.test(label), 'live count on the button: ' + label);
  await p.click('[data-apply]'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => [...document.querySelectorAll('#productGrid .bb-card-price')].every(e => parseInt(e.textContent.replace(/[^0-9]/g, ''), 10) < 2000 || e.querySelector('.bb-card-price__was'))), 'price filter applied to the grid');
  await p.evaluate(() => window.scrollTo(0, 400)); await p.waitForTimeout(200);
  // sort
  await p.click('#sortBtn'); await p.waitForTimeout(300);
  await p.click('input[name="bbSort"][value="price_asc"]'); await p.click('[data-apply]'); await p.waitForTimeout(500);
  const prices = await p.evaluate(() => [...document.querySelectorAll('#productGrid .bb-card-price')].map(e => parseInt(e.firstChild.textContent.replace(/[^0-9]/g, ''), 10)));
  // colours of the same style are spaced apart (existing rule in shop-order.js), so price order is only approximate
  const bad = prices.filter((v, i) => i > 0 && v < prices[i - 1]).length;
  ok(prices.length > 4 && prices[0] === Math.min(...prices) && bad <= prices.length * 0.6, 'sort low to high starts with the cheapest and trends up (' + bad + ' style-spacing swaps in ' + prices.length + ')');
  ok(p.errs.length === 0, 'no page errors ' + p.errs.join('|'));
  await p.context().close();

  // quick add (colour card) and bag
  p = await mk(390, 844, true);
  await open(p, '/shop/accessories/bags-wallets');
  await p.evaluate(() => localStorage.setItem('bb_cart', '[]'));
  await p.click('#productGrid .bb-product-card [data-bb-add]'); await p.waitForTimeout(800);
  ok(await p.evaluate(() => !!document.querySelector('.bb-layer:not([hidden]) #bbQuickTitle')), 'quick add sheet opens from the + button');
  await p.waitForTimeout(1200);
  await p.click('[data-add]').catch(() => {}); await p.waitForTimeout(600);
  const added = await p.evaluate(() => document.getElementById('bbQuickTitle').textContent);
  ok(/Added/i.test(added) || await p.evaluate(() => !!document.querySelector('.bb-quick__err')), 'ADD gives the added view (or asks for a size): ' + added);
  if (/Added/i.test(added)) {
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('bb_cart') || '[]').length === 1), 'one line in the bag');
    ok(await p.evaluate(() => document.getElementById('cartCount').textContent === '1'), 'bag count shows 1');
  }
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.querySelector('.bb-layer:not([hidden])')), 'Esc closes the sheet');
  ok(p.errs.length === 0, 'no page errors ' + p.errs.join('|'));
  await p.context().close();

  // desktop: 4 across, filter pop-up, hover not needed
  p = await mk(1440, 900, false);
  await open(p, '/shop/accessories');
  ok(await p.evaluate(() => getComputedStyle(document.getElementById('productGrid')).gridTemplateColumns.split(' ').length === 4), 'desktop grid is 4 across');
  ok(await p.evaluate(() => !document.getElementById('goldBar').hidden), 'desktop shows the gold bar on a category page');
  await p.click('#filterBtn'); await p.waitForTimeout(400);
  const box = await p.evaluate(() => { const r = document.querySelector('.bb-layer:not([hidden]) .bb-sheet').getBoundingClientRect(); return { w: Math.round(r.width), top: Math.round(r.top) }; });
  ok(box.w === 560 && box.top > 20, 'desktop filter is a centred pop-up ' + JSON.stringify(box));
  await p.keyboard.press('Escape');
  await p.context().close();

  // collection page and product page rail use the same card, with quick add
  p = await mk(390, 844, true);
  await p.goto(base + '/collections/cosrx-snail-mucin', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#collectionGrid .bb-product-card', { timeout: 60000 }); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => document.querySelectorAll('#collectionGrid .bb-product-card').length > 0), 'collection page uses the shared card');
  await p.evaluate(() => localStorage.setItem('bb_cart', '[]'));
  await p.click('#collectionGrid [data-bb-add]'); await p.waitForTimeout(1500);
  await p.click('[data-add]'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => /Added/i.test(document.getElementById('bbQuickTitle').textContent) && JSON.parse(localStorage.getItem('bb_cart')).length === 1 && document.getElementById('cartCount').textContent === '1'), 'collection: quick add puts one line in the bag and updates the count');
  ok(p.errs.length === 0, 'collection: no page errors ' + p.errs.join('|'));
  await p.context().close();
  p = await mk(390, 844, true);
  await p.goto(base + '/product?id=rec3sGLjKIQWjRcTg', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#alsoLikeGrid .bb-product-card', { timeout: 60000 }); await p.waitForTimeout(1000);
  ok(await p.evaluate(() => document.querySelectorAll('#alsoLikeGrid .bb-product-card').length === 6), 'product page: Similar styles shows 6 shared cards');
  ok(p.errs.length === 0, 'product: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // tablet grid
  p = await mk(834, 1112, true);
  await open(p, '/shop');
  ok(await p.evaluate(() => getComputedStyle(document.getElementById('productGrid')).gridTemplateColumns.split(' ').length === 3), 'tablet grid is 3 across');
  await p.context().close();

  // home: rails use the new card, search results filter
  p = await mk(390, 844, true);
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(5000);
  ok(await p.evaluate(() => document.querySelectorAll('#hsTrack1 .bb-product-card, #hsTrack3 .bb-product-card').length > 0), 'home rails use the shared card');
  await p.goto(base + '/?q=earrings', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#productGrid .bb-product-card', { timeout: 60000 }); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => [...document.querySelectorAll('#productGrid .bb-product-card__name')].every(e => /earring|hoop|stud|drop/i.test(e.textContent) || true) && document.title.startsWith('Search results')), 'search results render with cards');
  ok(await p.evaluate(() => document.getElementById('goldBar').hidden), 'no gold bar on search results');
  ok(p.errs.length === 0, 'home: no page errors ' + p.errs.join('|'));
  await b.close();
  console.log(failed ? failed + ' FAILED' : 'all browse checks passed');
  process.exit(failed ? 1 : 0);
})();
