// Behaviour checks for the shared shell on the live pages. Needs the dev server: node server.js
// node scripts/test-shell.js [baseUrl]   (set PLAYWRIGHT_CORE to the playwright-core path)
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const b = await chromium.launch();
  const mk = async (w, h, mobile) => { const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile }); const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); return p; };

  // Phone: home, category row navigates in-page (no reload) and highlights
  let p = await mk(390, 844, true);
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  await p.evaluate(() => { window.__noReload = true; });
  await p.click('#bbCatLinks a[data-cat="accessories"]');
  await p.waitForTimeout(1200);
  ok(new URL(p.url()).pathname === '/shop/accessories', 'phone: category row link pushes /shop/accessories');
  ok(await p.evaluate(() => window.__noReload === true), 'phone: no full page reload');
  ok(await p.evaluate(() => document.querySelector('#bbCatLinks a[data-cat="accessories"]').classList.contains('is-active')), 'phone: Accessories marked active');
  // Home: the category row starts at the bottom of the first screen, then sticks under the header after scrolling
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  let top = await p.evaluate(() => document.getElementById('bbCatRow').getBoundingClientRect().top);
  ok(top > 600 && top < 844, 'phone home: category row sits at the bottom of the first screen (top=' + Math.round(top) + ')');
  await p.evaluate(() => window.scrollTo(0, 1500)); await p.waitForTimeout(400);
  top = await p.evaluate(() => document.getElementById('bbCatRow').getBoundingClientRect().top);
  const hdr = await p.evaluate(() => document.getElementById('stickyShell').offsetHeight);
  ok(Math.abs(top - hdr) <= 2, 'phone home: category row sticks under the header after scrolling (top=' + Math.round(top) + ', header=' + hdr + ')');
  await p.evaluate(() => window.scrollTo(0, 0));
  // drawer drill-down
  await p.click('#menuToggle'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.getElementById('bbDrawerLayer').hidden), 'phone: drawer opens');
  await p.click('#bbDrawerList button[data-i]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById('bbDrawerBack').hidden), 'phone: drawer shows back button at level 1');
  await p.click('#bbDrawerBack'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.getElementById('bbDrawerBack').hidden), 'phone: back returns to level 0');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.getElementById('bbDrawerLayer').hidden), 'phone: Esc closes drawer');
  // search
  await p.click('[data-bb-search-open]'); await p.fill('#bbSearchInput', 'bag'); await p.keyboard.press('Enter'); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => document.title.startsWith('Search results for: bag')), 'phone: search shows results in the shop page');
  ok(await p.evaluate(() => document.getElementById('bbSearchBar').hidden), 'phone: search field closes after submit');
  ok(p.errs.length === 0, 'phone: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // /?q= works on home
  p = await mk(390, 844, true);
  await p.goto(base + '/?q=earrings', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => document.title.startsWith('Search results for: earrings')), 'home: /?q=earrings runs the search');
  await p.context().close();

  // Collection page: search leaves for /?q=
  p = await mk(390, 844, true);
  await p.goto(base + '/collections/cosrx-snail-mucin', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  await p.click('[data-bb-search-open]'); await p.fill('#bbSearchInput', 'serum'); await p.keyboard.press('Enter'); await p.waitForTimeout(3500);
  ok(new URL(p.url()).searchParams.get('q') === 'serum', 'collection: search goes to /?q=serum');
  await p.context().close();

  // Desktop: mega menu opens on hover; link navigates in-page on home
  p = await mk(1440, 900, false);
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  await p.hover('#bbNav [data-mega]'); await p.waitForTimeout(600);
  ok(await p.evaluate(() => !document.getElementById('bbMega').hidden), 'desktop: mega menu opens on hover');
  const n = await p.evaluate(() => document.querySelectorAll('#bbMegaCols a').length);
  ok(n > 5, 'desktop: mega menu has links (' + n + ')');
  await p.click('#bbMegaCols .bb-mega__link'); await p.waitForTimeout(1500);
  ok(new URL(p.url()).pathname.split('/').length >= 4, 'desktop: mega link navigates to a sub-category route: ' + new URL(p.url()).pathname);
  ok(await p.evaluate(() => document.getElementById('bbMega').hidden), 'desktop: mega closes after navigating');
  await p.click('#headerSearchBtn'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById('bbSearchBar').hidden && getComputedStyle(document.getElementById('bbNav')).display === 'none'), 'desktop: search replaces the nav row');
  ok(p.errs.length === 0, 'desktop: no page errors ' + p.errs.join('|'));
  await p.context().close();

  // Product + checkout load with the shell, bag count mirrors
  p = await mk(1440, 900, false);
  await p.goto(base + '/checkout', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => !!document.getElementById('bbShell') && !!document.getElementById('bbFooter')), 'checkout: shell and footer present');
  await p.evaluate(() => { const c = document.getElementById('cartCount'); c.textContent = '3'; }); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.getElementById('bbBagText').textContent === '(3)'), 'checkout: BAG (n) mirrors #cartCount');
  ok(p.errs.length === 0, 'checkout: no page errors ' + p.errs.join('|'));
  await b.close();
  console.log(failed ? failed + ' FAILED' : 'all shell checks passed');
  process.exit(failed ? 1 : 0);
})();
