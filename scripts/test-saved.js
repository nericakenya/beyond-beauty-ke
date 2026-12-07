// Behaviour checks for hearts, the Saved sheet and toast, the Saved items page and alerts opt-in.
// Needs the dev server (and its database). node scripts/test-saved.js [baseUrl]
require('dotenv').config();
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const b = await chromium.launch();
  const mk = async (w, h, mobile) => { const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile }); const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); return p; };
  const shop = async (p, path) => { await p.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('#productGrid .bb-product-card', { timeout: 90000 }); await p.waitForTimeout(1200); };
  const stored = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('bb_saved') || '[]'));

  let p = await mk(390, 844, true);
  await shop(p, '/shop/accessories');
  await p.click('#productGrid .bb-product-card:nth-child(1) [data-bb-wish]'); await p.waitForTimeout(600);
  ok(await p.evaluate(() => !!document.querySelector('.bb-layer:not([hidden]) #bbSaveTitle') && /Saved/.test(document.getElementById('bbSaveTitle').textContent)), 'first heart tap saves and opens the Saved sheet');
  ok((await stored(p)).length === 1, 'the item is already saved (alerts are not a gate)');
  ok(await p.evaluate(() => document.querySelector('#productGrid .bb-product-card:nth-child(1) [data-bb-wish]').getAttribute('aria-pressed') === 'true'), 'the heart shows as saved');
  await p.click('#bbAlertOn'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => /Add an email or a WhatsApp number/.test(document.getElementById('bbAlertErr').textContent)), 'alerts need an email or a number');
  await p.fill('#s-email', 'not-an-email'); await p.click('#bbAlertOn'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => /does not look right/.test(document.getElementById('bbAlertErr').textContent)), 'a bad email is explained');
  await p.click('[data-dialog-close].bb-button--text'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.querySelector('.bb-layer:not([hidden])')), 'NOT NOW closes the sheet and keeps the item saved');
  ok((await stored(p)).length === 1, 'still saved after "not now"');
  // later hearts: toast with Undo
  await p.click('#productGrid .bb-product-card:nth-child(2) [data-bb-wish]'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => document.querySelector('.bb-savetoast.is-open') && /Saved/.test(document.querySelector('.bb-savetoast').textContent) && !document.querySelector('.bb-layer:not([hidden])')), 'later heart taps save instantly with a toast, no sheet');
  ok((await stored(p)).length === 2, 'two saved');
  await p.click('.bb-savetoast [data-undo]'); await p.waitForTimeout(300);
  ok((await stored(p)).length === 1, 'Undo removes it again');
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('#productGrid .bb-product-card', { timeout: 90000 }); await p.waitForTimeout(800);
  ok(await p.evaluate(() => document.querySelector('#productGrid .bb-product-card:nth-child(1) [data-bb-wish]').getAttribute('aria-pressed') === 'true'), 'hearts survive a reload');
  await p.click('#menuToggle'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => /Saved items\s*\(1\)/.test(document.querySelector('.bb-drawer__utility').textContent)), 'drawer: Saved items (1)');
  await p.keyboard.press('Escape');
  ok(p.errs.length === 0, 'shop: no page errors ' + p.errs.join('|'));

  // ── Saved items page ──
  await p.goto(base + '/saved', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.bb-saveditem', { timeout: 30000 }); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => document.querySelectorAll('.bb-saveditem').length === 1 && /1 item/.test(document.getElementById('savedCount').textContent)), 'Saved page lists the item');
  ok(await p.evaluate(() => /Turn on alerts/.test(document.getElementById('savedBanner').textContent)), 'alerts off: the banner offers to turn them on');
  await p.waitForFunction(() => window.feed && window.feed.length > 0 || true, null, { timeout: 90000 }).catch(() => {});
  await p.waitForTimeout(500);
  ok(await p.evaluate(() => !!document.querySelector('.bb-saveditem [data-add], .bb-saveditem .bb-saveditem__actions a')), 'each item has Add to bag (or Notify me when sold out)');
  // turn alerts on from the page (real server + database)
  await p.click('#alertsOn'); await p.waitForTimeout(500);
  await p.fill('#s-email', `saved-test-${Date.now()}@example.com`); await p.fill('#s-phone', '0712 345 678');
  await p.click('#bbAlertOn'); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => /You.re on the list/.test(document.querySelector('.bb-layer:not([hidden])').textContent)), 'turning alerts on shows "You’re on the list"');
  const al = await p.evaluate(() => JSON.parse(localStorage.getItem('bb_alerts')));
  ok(al && al.on && al.token && al.phone === '0712345678', 'the alert token is kept on the device');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => /Alerts on · 1 item/.test(document.getElementById('savedBanner').textContent) && /email and WhatsApp/.test(document.getElementById('savedBanner').textContent)), 'banner now says alerts are on, by email and WhatsApp');
  // saving another item syncs it to the server
  await shop(p, '/shop/accessories');
  await p.click('#productGrid .bb-product-card:nth-child(3) [data-bb-wish]'); await p.waitForTimeout(1800);
  const { pool } = require('../database');
  let [rows] = await pool.execute('SELECT COUNT(*) c FROM alert_items i JOIN alert_subscribers s ON s.id = i.subscriber_id WHERE s.token = ?', [al.token]);
  ok(rows[0].c === 2, 'a new heart is synced to the server (2 items watched)');
  await p.goto(base + '/saved', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.bb-saveditem'); await p.waitForTimeout(1200);
  await p.click('#alertsEdit'); await p.waitForTimeout(400);
  await p.click('#bbAlertOff'); await p.waitForTimeout(800);
  [rows] = await pool.execute('SELECT status FROM alert_subscribers WHERE token = ?', [al.token]);
  ok(rows[0].status === 'off' && await p.evaluate(() => !localStorage.getItem('bb_alerts') || localStorage.getItem('bb_alerts') === 'null'), 'Turn off alerts switches them off on the server and on the device');
  await p.click('.bb-saveditem [data-remove]'); await p.waitForTimeout(300);
  ok((await stored(p)).length === 1, 'Remove takes an item off the Saved page');
  ok(p.errs.length === 0, 'saved: no page errors ' + p.errs.join('|'));
  await pool.execute('DELETE i FROM alert_items i JOIN alert_subscribers s ON s.id = i.subscriber_id WHERE s.token = ?', [al.token]);
  await pool.execute('DELETE FROM alert_subscribers WHERE token = ?', [al.token]);
  await p.context().close();

  // desktop header link and the product-page heart
  p = await mk(1440, 900, false);
  await shop(p, '/shop/accessories');
  await p.click('#productGrid .bb-product-card:nth-child(1) [data-bb-wish]'); await p.waitForTimeout(500);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => /Saved\s*\(1\)/.test(document.getElementById('savedLink').textContent)), 'desktop: header shows SAVED (1)');
  const purl = await p.evaluate(() => JSON.parse(localStorage.getItem('bb_saved'))[0].url);
  await p.goto(base + purl, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.bb-summary__title', { timeout: 90000 }); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => document.querySelector('.bb-gallery__actions .bb-icon-btn').getAttribute('aria-pressed') === 'true'), 'product page: the heart shows saved for an item saved from the shop');
  await p.click('.bb-gallery__actions .bb-icon-btn'); await p.waitForTimeout(400);
  ok((await stored(p)).length === 0 && await p.evaluate(() => document.querySelector('.bb-gallery__actions .bb-icon-btn').getAttribute('aria-pressed') === 'false'), 'product page: tapping the heart again unsaves it');
  ok(p.errs.length === 0, 'desktop: no page errors ' + p.errs.join('|'));
  await pool.end();
  await b.close();
  console.log(failed ? failed + ' FAILED' : 'all saved-items checks passed');
  process.exit(failed ? 1 : 0);
})();
