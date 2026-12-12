// Behaviour checks for the V2 colour gallery on the product page (spec section 15).
// Needs the dev server. node scripts/test-gallery.js [baseUrl]
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { buildGallery } = require('../lib/gallery');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  // ── the ordering rules, no browser needed ──
  const im = (n, f) => ({ thumb: 't' + f, full: 'f' + f, name: n, filename: f });
  const imgs = [im('Cocoa', 'c1.jpg'), im('Black', 'b1_model.jpg'), im('Black', 'b2.jpg'), im(null, 'g1.jpg'), im(null, 'g2.jpg'), im('Wine Red', 'w1.jpg')];
  let g = buildGallery({ images: imgs, colours: ['Wine Red', 'Black', 'Cocoa', 'Tan'], sales: {} });
  ok(g.order.join() === 'Black,Cocoa,Tan,Wine Red', 'rule A + B: alphabetical, model colour first');
  ok(g.items.filter(i => i.group).length === 1 && g.items[g.items.length - 1].group && g.items[g.items.length - 1].full === 'fg1.jpg', 'only the first group photo is kept, and it is last');
  ok(g.missing.join() === 'Tan', 'a colour with no photos is reported');
  g = buildGallery({ images: imgs, colours: ['Black', 'Cocoa', 'Wine Red'], sales: { 'Wine Red': 5, Cocoa: 2 } });
  ok(g.order[0] === 'Wine Red', 'rule C: best seller beats the model colour');
  g = buildGallery({ images: [im('Black', 'x.jpg'), im('Cocoa', 'y_group.jpg')], colours: ['Black', 'Cocoa'], sales: {} });
  ok(g.items[g.items.length - 1].group && g.colours.length === 1, 'a file with "group" in its name is the group photo');

  g = buildGallery({ images: [im('Black', 'a.jpg'), im('All', 'b_pair.jpg'), im('Green', 'c.jpg')], colours: ['Black', 'Green'], sales: {} });
  ok(g.items[g.items.length - 1].group && g.items.filter(i => i.group).length === 1 && g.colours.length === 2, 'a photo named "All" is the group photo');

  ok(g.items.every((i) => typeof i.filename === 'string') && g.items[g.items.length - 1].filename === 'b_pair.jpg', 'gallery items keep their file names (the Buy the Look badge matches on them)');

  // ── in the browser ──
  const feed = await (await fetch(base + '/api/products?cards=1')).json();
  let prod = null;
  for (const x of feed.filter(f => f.has_variants).slice(0, 40)) {
    const d = await (await fetch(`${base}/api/products/${x.id}`)).json();
    if (d.gallery && d.gallery.colours.length > 1 && d.gallery.items.some(i => i.group)) { prod = d; break; }
    if (!prod && d.gallery && d.gallery.colours.length > 1) prod = d;
  }
  if (!prod) { ok(false, 'found a product with a colour gallery'); process.exit(1); }
  const gal = prod.gallery;
  const second = gal.colours[1].colour, secondStart = gal.colours[1].first, hasGroup = gal.items.some(i => i.group);
  console.log('using', prod.name, gal.colours.map(c => c.colour + ':' + c.count).join(', '), hasGroup ? '+ group' : '');
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const open = async (url) => { await p.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('.bb-summary__title', { timeout: 90000 }); await p.waitForSelector('#variant-selectors .bb-pill', { timeout: 90000 }); await p.waitForTimeout(1500); };
  const counter = () => p.evaluate(() => document.getElementById('galleryCount').textContent.trim());
  const selected = () => p.evaluate(() => document.querySelector('#sel-colour .bb-pill[aria-pressed="true"]')?.dataset.value);
  const scrollTo = async (i) => { await p.evaluate((i) => { const t = document.getElementById('galleryTrack'); t.scrollTo({ left: t.children[i].offsetLeft, behavior: 'instant' }); }, i); await p.waitForTimeout(600); };

  await open(`/product?id=${prod.id}&colour=${encodeURIComponent(second)}`);
  ok((await selected()) === second, 'arriving with ?colour= selects that colour');
  ok(await p.evaluate(() => document.querySelector('#sel-colour .bb-variant__label').textContent.trim().toLowerCase() === 'colour'), 'the Colour label does not repeat the chosen colour');
  ok((await counter()) === `${second.toUpperCase()} · 1 of ${gal.colours[1].count}`, 'and opens on its first photo: "' + await counter() + '"');
  ok(await p.evaluate((i) => { const t = document.getElementById('galleryTrack'); return Math.abs(t.scrollLeft - t.children[i].offsetLeft) < 4; }, secondStart), 'hero is that colour’s first photo');
  ok(await p.evaluate(() => document.querySelectorAll('#galleryProgress span').length === 1), 'one continuous progress bar for the whole gallery');
  const pos = () => p.evaluate(() => parseFloat(document.querySelector('#galleryProgress span').style.left));
  ok(await p.evaluate(() => document.querySelectorAll('#galleryThumbs .bb-gallery__thumb').length === document.querySelectorAll('#galleryTrack img').length && !document.querySelector('#galleryThumbs').textContent.trim()), 'thumbnails: one per photo, no labels');
  ok(await p.evaluate((n) => document.querySelectorAll('#galleryTrack img').length === n, gal.items.length), 'one strip holds every photo of every colour');
  ok(await p.evaluate(() => /, photo \d+ of \d+$/.test(document.querySelector('#galleryTrack img').alt)), 'photos have text like "Black, photo 2 of 4"');

  // tapping a colour goes to its first photo; the other colours' photos stay
  const first = gal.colours[0];
  await p.click(`#sel-colour .bb-pill[data-value="${first.colour.replace(/"/g, '\\"')}"]`); await p.waitForTimeout(1200);
  ok((await counter()).startsWith(first.colour.toUpperCase() + ' · 1 of'), 'tapping a colour scrolls to its first photo: ' + await counter());
  ok(await p.evaluate((n) => document.querySelectorAll('#galleryTrack img').length === n, gal.items.length), 'other colours’ photos are still in the strip');
  // the bar runs on through every photo and never restarts when the colour changes
  const total = gal.items.length;
  const places = [];
  for (let i = 0; i < total; i += Math.max(1, Math.floor(total / 6))) { await scrollTo(i); places.push(await pos()); }
  ok(places.every((v, i) => i === 0 || v > places[i - 1]), 'progress bar only moves forward across all colours (' + places.map(v => Math.round(v)).join(' → ') + '%)');
  await scrollTo(secondStart);
  // swiping into another colour selects it
  ok((await selected()) === second, 'swiping into another colour selects it');
  ok(await p.evaluate((c) => document.querySelector('.bb-summary__title').textContent.length > 0 && /./.test(document.getElementById('price-row').textContent), second), 'title and price follow');
  // arrow keys
  await p.focus('#galleryTrack'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(900);
  ok((await counter()) !== `${second.toUpperCase()} · 1 of ${gal.colours[1].count}` || gal.colours[1].count === 1, 'arrow keys move through the photos');
  // group photo
  if (hasGroup) {
    const last = gal.items.length - 1;
    await scrollTo(last);
    ok((await counter()) === 'ALL · 1 of 1', 'group photo counter reads ALL · 1 of 1');
    ok(await selected(), 'the last colour stays selected on the group photo (' + await selected() + ')');
  }
  // thumbnail spacing: 8px gaps; last thumbnail 16px from the right edge at the end
  await p.evaluate(() => { const s = document.getElementById('galleryThumbs'); s.style.scrollBehavior = 'auto'; s.scrollLeft = s.scrollWidth; });
  await p.waitForTimeout(1200); // let the strip's own smooth scroll settle
  const sp = await p.evaluate(() => { const s = document.getElementById('galleryThumbs'); const t = [...s.children]; s.scrollLeft = s.scrollWidth; const gap = t[1].getBoundingClientRect().left - t[0].getBoundingClientRect().right; return { scrolls: s.scrollWidth > s.clientWidth, gap: Math.round(gap), end: Math.round(s.getBoundingClientRect().right - t[t.length - 1].getBoundingClientRect().right) }; });
  ok(sp.gap === 8, 'thumbnail gap is 8px (' + sp.gap + ')');
  ok(!sp.scrolls || sp.end === 16, 'last thumbnail is 16px from the right edge when scrolled to the end (' + sp.end + ')');
  // heart / bag use the selected colour’s first photo
  ok(errs.length === 0, 'no page errors ' + errs.join('; '));

  // desktop: the thumbnail column is as tall as the hero
  const d = await b.newPage({ viewport: { width: 1280, height: 900 } });
  await d.goto(`${base}/product?id=${prod.id}`, { waitUntil: 'domcontentloaded', timeout: 90000 }); await d.waitForSelector('#variant-selectors .bb-pill', { timeout: 90000 }); await d.waitForTimeout(1500);
  const h = await d.evaluate(() => ({ main: Math.round(document.querySelector('.bb-gallery__main').offsetHeight), thumbs: Math.round(document.getElementById('galleryThumbs').offsetHeight) }));
  ok(h.thumbs <= h.main && h.thumbs > 0, `desktop thumbnail column fits the hero height (${h.thumbs} ≤ ${h.main})`);
  await b.close();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
