// Behaviour checks for the V1 product page. Needs the dev server. node scripts/test-product.js [baseUrl]
// Product ids are read from the live feed so the test follows the catalogue.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const feed = await (await fetch(base + '/api/products?cards=1')).json();
  let sized = null;   // a product with a size or length to choose, and stock in two of them
  for (const x of feed.filter(f => f.has_variants && !f.sold_out).slice(0, 25)) {
    const v = await (await fetch(`${base}/api/products/${x.id}/variants`)).json();
    if (v.filter(y => y.active && (y.size != null || y.length != null) && y.stock_quantity > 0).length > 1) { sized = x; break; }
  }
  const ring = sized;
  const oos = feed.find(x => x.sold_out && x.price && !x.split_colours);
  const multi = feed.find(x => x.images && x.images.length > 2 && !x.sold_out && !x.has_variants && x.price);
  const b = await chromium.launch();
  const mk = async (w, h, mobile) => { const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile }); const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); return p; };
  const open = async (p, id) => { await p.goto(`${base}/product?id=${id}`, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('.bb-summary__title', { timeout: 90000 }); await p.waitForTimeout(2000); };

  let p = await mk(390, 844, true);
  await open(p, multi.id);
  const n = await p.evaluate(() => document.querySelectorAll('#galleryTrack img').length);
  ok(n > 2, 'gallery has ' + n + ' photos');
  ok(await p.evaluate(() => document.getElementById('galleryCount').textContent.trim().startsWith('1 /')), 'count starts at 1');
  await p.evaluate(() => { const t = document.getElementById('galleryTrack'); t.scrollTo({ left: t.children[1].offsetLeft, behavior: 'instant' }); });
  await p.waitForTimeout(500);
  ok(await p.evaluate(() => document.getElementById('galleryCount').textContent.trim().startsWith('2 /') && document.querySelectorAll('#galleryThumbs .bb-gallery__thumb')[1].getAttribute('aria-pressed') === 'true'), 'swiping moves the count and the thumbnail');
  await p.click('#galleryThumbs .bb-gallery__thumb:nth-child(3)'); await p.waitForTimeout(700);
  ok(await p.evaluate(() => document.getElementById('galleryCount').textContent.trim().startsWith('3 /')), 'tapping a thumbnail moves the gallery');
  const gap = await p.evaluate(() => { const g = document.querySelector('.bb-gallery__main').getBoundingClientRect(), t = document.getElementById('galleryThumbs').getBoundingClientRect(); return Math.round(t.top - g.bottom); });
  ok(gap >= 0 && gap <= 12, 'thumbnails sit right under the photo (gap ' + gap + 'px)');
  ok(await p.evaluate(() => !document.querySelector('.bb-catrow') || getComputedStyle(document.querySelector('.bb-catrow')).display === 'none'), 'no category row on the product page');
  ok(await p.evaluate(() => !!document.querySelector('#breadcrumb a') && getComputedStyle(document.getElementById('breadcrumb')).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'breadcrumbs on stone');
  ok(await p.evaluate(() => /Spend KSh|You have free delivery/.test(document.getElementById('delivery-strip').textContent) && /free over KSh 7,500/.test(document.getElementById('delivery-strip').textContent)), 'delivery strip uses the shared zone setting');
  await p.click('#delivery_and_returns summary'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.querySelectorAll('#delivery_and_returns .bb-zone').length === 3 && /KSh 350/.test(document.getElementById('delivery_and_returns').textContent) && /10,500/.test(document.getElementById('delivery_and_returns').textContent)), 'Delivery & Returns shows the three zones with the shared fees');
  ok(await p.evaluate(() => document.querySelectorAll('.bb-pill').length === 0 || [...document.querySelectorAll('.bb-pill')].every(b => !b.querySelector('img'))), 'options are text pills, never photos');
  // add to bag, then the in-bag strip
  await p.evaluate(() => localStorage.setItem('bb_cart', '[]'));
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.bb-summary__title'); await p.waitForTimeout(2000);
  await p.click('#add-to-bag-btn'); await p.waitForTimeout(600);
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('bb_cart')).length === 1 && !document.getElementById('bag-strip').hidden && /already in your bag/.test(document.getElementById('bag-strip').textContent)), 'adding shows "already in your bag"');
  ok(await p.evaluate(() => /Add another/i.test(document.getElementById('add-to-bag-btn').textContent)), 'button becomes "Add another to bag"');
  ok(p.errs.length === 0, 'phone: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // size first
  p = await mk(390, 844, true);
  await open(p, ring.id);
  await p.evaluate(() => localStorage.setItem('bb_cart', '[]'));
  ok(await p.evaluate(() => /choose/i.test(document.querySelector('#sel-size .bb-variant__label').textContent)), 'sized product: no size is pre-selected');
  await p.click('#add-to-bag-btn'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => !!document.querySelector('#sel-size .bb-pdp__err') && JSON.parse(localStorage.getItem('bb_cart') || '[]').length === 0), 'sized product: Add without a size asks for one and adds nothing');
  const sz = await p.$('#sel-size .bb-pill:not(.bb-pill--sold-out)');
  await sz.click(); await p.waitForTimeout(400);
  ok(await p.evaluate(() => !document.querySelector('#sel-size .bb-pdp__err') && !/choose/i.test(document.querySelector('#sel-size .bb-variant__label').textContent)), 'sized product: choosing a size clears the message');
  await p.click('#add-to-bag-btn'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => { const c = JSON.parse(localStorage.getItem('bb_cart')); return c.length === 1 && !!c[0].sku; }), 'sized product: adds one line with that size\'s SKU');
  ok(p.errs.length === 0, 'sized product: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // out of stock
  if (oos) {
    p = await mk(390, 844, true);
    await open(p, oos.id);
    ok(await p.evaluate(() => !!document.getElementById('notify-block') && !document.getElementById('add-to-bag-btn')), 'sold out: Notify me replaces the buy buttons');
    await p.context().close();
  }

  // desktop: two columns, sticky details, arrows
  p = await mk(1440, 900, false);
  await open(p, multi.id);
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.bb-pdp__grid')).gridTemplateColumns.split(' ').length === 2 && getComputedStyle(document.querySelector('.bb-pdp__side')).position === 'sticky'), 'desktop: two columns, details sticky');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.bb-gallery__arrow--next')).display !== 'none'), 'desktop: photo arrows show');
  await p.click('.bb-gallery__arrow--next'); await p.waitForTimeout(700);
  ok(await p.evaluate(() => document.querySelectorAll('#galleryThumbs .bb-gallery__thumb')[1].getAttribute('aria-pressed') === 'true'), 'desktop: next arrow moves to photo 2');
  ok(p.errs.length === 0, 'desktop: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // tablet: two photos across
  p = await mk(834, 1112, true);
  await open(p, multi.id);
  ok(await p.evaluate(() => { const t = document.getElementById('galleryTrack'); return Math.abs(t.children[0].getBoundingClientRect().width - t.getBoundingClientRect().width / 2) < 2; }), 'tablet: two photos across');
  await p.context().close();
  await b.close();
  console.log(failed ? failed + ' FAILED' : 'all product checks passed');
  process.exit(failed ? 1 : 0);
})();
