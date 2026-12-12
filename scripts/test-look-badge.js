// Browser checks for the Buy the Look badge on the product page (V1 design). The look is a fixture
// (the looks API is intercepted); product data is read from the dev server. Needs the dev server.
//   node scripts/test-look-badge.js [baseUrl]
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const feed = await (await fetch(base + '/api/products?cards=1')).json();
  let prod = null;
  // Prefer a bag-like product that carries a quality badge (to check the stack); the feed lists tags per card
  const cands = feed.filter(x => (x.quality_tags || []).length || x.photo_badge).concat(feed);
  for (const x of cands.slice(0, 120)) {
    const d = await (await fetch(`${base}/api/products/${x.id}`)).json();
    const named = (d.images || []).filter(i => i.filename);
    if (named.length >= 3 && !(d.colours && d.colours.length > 1) && (d.quality_tags || []).length) { prod = d; break; }
  }
  if (!prod) { ok(false, 'found a one-colour product with 3+ named photos and a quality tag'); process.exit(1); }
  const lookIdx = 1, lookFile = prod.images[lookIdx].filename;
  console.log('using', prod.name, '· look photo =', lookFile, `(#${lookIdx + 1} of ${prod.images.length})`);
  const item = (o) => Object.assign({ productId: prod.id, variantId: 'vTest', sku: 'T-1', skuless: true, name: prod.name, colour: null, multiColour: false, price: 1000, salePrice: null, originalPrice: null, thumbnail: '', url: '/product?id=' + prod.id, stock: 3, soldOut: false, sizes: [], needsSize: false, sizeLabel: null, isViewedProduct: false }, o);
  const fakeLook = (file) => ({ looks: [{ id: 'recTest', slug: 'test-look', name: 'Test look', status: 'Live', image: null, photoFilename: file, photoFilenames: [].concat(file || []), isHero: true, items: [item({ isViewedProduct: true }), item({ productId: 'pOther', variantId: 'vOther', sku: 'O-1', name: 'Other item', url: '/product?id=pOther' })] }] });

  const b = await chromium.launch();
  for (const [label, vp, touch] of [['mobile', { width: 390, height: 844 }, true], ['desktop', { width: 1280, height: 900 }, false]]) {
    const c = await b.newContext({ viewport: vp, isMobile: touch, hasTouch: touch });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    let lookBody = fakeLook(lookFile);
    await p.route(/\/api\/products\/[^/]+\/looks/, r => r.fulfill({ json: lookBody }));
    const open = async (q = '') => { await p.goto(`${base}/product?id=${prod.id}${q}`, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('.bb-summary__title', { timeout: 90000 }); await p.waitForTimeout(1500); };
    const hero = () => p.$$eval('#galleryStack .bb-btl', e => e.length);
    const chips = () => p.$$eval('#galleryThumbs .bb-gallery__thumb', ts => ts.map((t, i) => t.querySelector('.bb-btl-chip') ? i : -1).filter(i => i >= 0));
    const go = async (i) => { await p.evaluate((i) => goTo(i), i); await p.waitForTimeout(900); };

    await open();
    console.log('--', label);
    ok((await hero()) === 0, 'photo 1 is not the look photo: no Buy the Look badge on the hero');
    ok(JSON.stringify(await chips()) === JSON.stringify([lookIdx]), 'only the look photo’s thumbnail has the hanger chip');
    ok(await p.evaluate(() => { const c = document.querySelector('.bb-btl-chip'); return !!c && !/buy the look/i.test(c.textContent) && !!c.querySelector('svg'); }), 'the chip is icon only');
    ok(await p.evaluate(() => /Buy the Look/.test(document.querySelectorAll('#galleryThumbs .bb-gallery__thumb')[1].getAttribute('aria-label'))), 'the thumbnail’s label says Buy the Look for screen readers');
    ok(await p.$$eval('#galleryThumbs .bb-btl-chip', e => e.every(x => x.closest('.bb-gallery__thumb'))) && !(await p.$('#galleryThumbs .bb-qbadge')), 'thumbnails never show a quality badge');

    await go(lookIdx);
    ok((await hero()) === 1, 'on the look photo the hero shows Buy the Look');
    const g = await p.evaluate(() => {
      const r = s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; };
      const bt = r('#galleryStack .bb-btl'), q = r('#galleryStack .bb-qbadge'), main = r('.bb-gallery__main'), cnt = r('#galleryCount'), av = r('#galleryBadges');
      const cs = getComputedStyle(document.querySelector('#galleryStack .bb-btl'));
      return { bt, q, main, cnt, av, bg: cs.backgroundColor, color: cs.color, h: cs.height };
    });
    ok(g.bg === 'rgb(232, 228, 223)' && g.color === 'rgb(14, 14, 14)', 'stone #e8e4df with dark text (' + g.bg + ')');
    ok(g.h === '28px', 'badge is 28px high, the gallery badge size');
    if (g.q) {
      ok(g.bt.bottom <= g.q.top + 0.5 && Math.abs(g.q.top - g.bt.bottom - 4) < 1.5, 'Buy the Look sits above the quality badge, 4px apart (gap ' + (g.q.top - g.bt.bottom).toFixed(1) + ')');
      ok(Math.abs(g.bt.left - g.q.left) < 1, 'both are on the left edge');
      ok(g.q.bottom <= g.main.bottom + 0.5 && g.main.bottom - g.q.bottom < 30, 'the stack sits at the bottom-left of the photo');
    } else ok(false, 'a quality badge is on the photo (needed to check stacking)');
    ok(!g.cnt || g.cnt.width === 0 || g.bt.right < g.cnt.left, 'the photo counter (when shown) is clear of the badge, bottom-right');
    ok(!g.av || g.av.bottom < g.bt.top, 'availability badges stay top-left, away from the stack');

    const sizes = await p.evaluate(() => [...document.querySelectorAll('#galleryBadges .bb-badge, #galleryStack .bb-btl, #galleryStack .bb-qbadge, #galleryCount')]
      .filter(e => e.getBoundingClientRect().width > 0)
      .map(e => { const c = getComputedStyle(e); const r = e.getBoundingClientRect(); const ic = e.querySelector('svg'); return { cls: e.className.split(' ')[0], h: Math.round(r.height), fs: c.fontSize, fw: c.fontWeight, ls: c.letterSpacing, pad: c.paddingLeft + '/' + c.paddingRight, tt: c.textTransform, icon: ic ? Math.round(ic.getBoundingClientRect().width) : null }; }));
    const sig = z => [z.h, z.fs, z.fw, z.ls, z.pad, z.tt].join('|');
    ok(sizes.length >= 3 && new Set(sizes.map(sig)).size === 1, 'every badge on the photo has the same height, padding and type (' + sizes.map(z => z.cls + ' ' + sig(z)).join(' ; ') + ')');
    ok(sizes.filter(z => z.icon).every(z => z.icon === 16), 'icons in badges are all 16px');
    await go(2);
    ok((await hero()) === 0 && !!(await p.$('#galleryStack .bb-qbadge')), 'moving on: the badge goes, the quality badge stays');
    await go(lookIdx);
    await p.click('#galleryStack .bb-btl');
    await p.waitForSelector('.bb-sheet', { timeout: 5000 }).then(() => ok(true, 'tapping the badge opens the Buy the Look sheet'), () => ok(false, 'tapping the badge opens the Buy the Look sheet'));

    // No match, no badge
    lookBody = fakeLook('some-other-photo.jpg'); await open(); await go(lookIdx);
    ok((await hero()) === 0 && (await chips()).length === 0, 'a look whose photo is not in this gallery shows no badge');
    lookBody = fakeLook(''); await open(); await go(lookIdx);
    ok((await hero()) === 0 && (await chips()).length === 0, 'a look with no photo file name shows no badge');
    lookBody = { looks: [] }; await open(); await go(lookIdx);
    ok((await hero()) === 0 && (await chips()).length === 0, 'no look: no badge');
    ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await c.close();
  }
  // A look with several Look Images: every one that is in this gallery gets the badge
  {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const p = await c.newPage();
    const names = [prod.images[0].filename, 'not-in-this-gallery.jpg', prod.images[2].filename];
    await p.route(/\/api\/products\/[^/]+\/looks/, r => r.fulfill({ json: { looks: [{ ...fakeLook(names[0]).looks[0], photoFilename: names[0], photoFilenames: names }] } }));
    await p.goto(`${base}/product?id=${prod.id}`, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('.bb-summary__title', { timeout: 90000 }); await p.waitForTimeout(1500);
    const chips = await p.$$eval('#galleryThumbs .bb-gallery__thumb', ts => ts.map((t, i) => t.querySelector('.bb-btl-chip') ? i : -1).filter(i => i >= 0));
    ok(JSON.stringify(chips) === JSON.stringify([0, 2]), 'a look with several Look Images badges every matching photo (thumbnails ' + chips.join(',') + ')');
    const heroOn = async (i) => { await p.evaluate((i) => goTo(i), i); await p.waitForTimeout(900); return p.$$eval('#galleryStack .bb-btl', e => e.length); };
    ok((await heroOn(0)) === 1 && (await heroOn(1)) === 0 && (await heroOn(2)) === 1, 'hero shows Buy the Look on photos 1 and 3, not photo 2');
    await c.close();
  }
  await b.close();
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
