// Home rails: page dots follow the swipe (one swipe = one dot), the strip sits above "Before Its Too Late".
// Needs the dev server. node scripts/test-home-rails.js [baseUrl]
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const b = await chromium.launch();
  for (const [label, w, h, mobile] of [['phone', 390, 844, true], ['web', 1280, 900, false]]) {
    const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
    await p.waitForSelector('#hsTrack3 .bb-product-card', { timeout: 90000 });
    await p.waitForTimeout(1500);
    const order = await p.evaluate(() => { const ids = ['hsCarousel1', 'newsletterSection', 'hsCollections2', 'hsDivider3', 'hsCarousel3']; const y = ids.map(i => { const e = document.getElementById(i); return e && e.offsetParent !== null ? e.getBoundingClientRect().top + scrollY : null; }); return { ids, y }; });
    const shown = order.y.filter(v => v != null);
    ok(shown.every((v, i) => !i || v > shown[i - 1]), `${label}: sections run Bestsellers → list → collections → strip → Before Its Too Late`);
    ok(order.y[3] != null && order.y[4] != null && order.y[3] < order.y[4], `${label}: the order / pay / delivery strip sits above "Before Its Too Late"`);
    ok(await p.evaluate(() => document.querySelectorAll('#hsDivider3 li').length === 3), `${label}: strip has three items`);
    for (const [track, dots] of [['hsTrack1', 'hsDots1'], ['hsTrack3', 'hsDots3'], ['hs2Track', 'hs2Dots']]) {
      const n = await p.evaluate((d) => document.querySelectorAll('#' + d + ' button').length, dots);
      if (label === 'web' && track !== 'hs2Track') { ok(true, `${label}: ${track} dots ${n} (everything may fit)`); continue; }
      if (n < 2) { ok(true, `${label}: ${track} has ${n} dots (single page)`); continue; }
      const active = () => p.evaluate((d) => [...document.querySelectorAll('#' + d + ' button')].findIndex(x => x.classList.contains('is-active')), dots);
      await p.evaluate((t) => document.getElementById(t).scrollIntoView({ block: 'center' }), track);
      await p.waitForTimeout(400);
      ok((await active()) === 0, `${label}: ${track} starts on dot 1`);
      // one swipe = one page: scroll to the next snap point the way a swipe would, and check one dot moved
      const seq = [0];
      for (let i = 1; i < n; i++) {
        await p.click(`#${dots} button:nth-child(${i + 1})`); await p.waitForTimeout(900);
        seq.push(await active());
      }
      ok(seq.every((v, i) => v === i), `${label}: ${track} tapping dots 1…${n} lights each in turn (${seq.join(',')})`);
      // real swipe from the first page
      await p.click(`#${dots} button:nth-child(1)`); await p.waitForTimeout(900);
      const startX = await p.evaluate((t) => { const r = document.getElementById(t).getBoundingClientRect(); return r.left + r.width * 0.8; }, track);
      const y = await p.evaluate((t) => { const r = document.getElementById(t).getBoundingClientRect(); return Math.min(Math.max(r.top + 120, 60), innerHeight - 60); }, track);
      if (mobile) {
        const cdp = await c.newCDPSession(p);
        await cdp.send('Input.synthesizeScrollGesture', { x: startX, y, xDistance: -200, speed: 800, gestureSourceType: 'touch' });
        await p.waitForTimeout(1200);
        ok((await active()) === 1, `${label}: ${track} one swipe moves exactly one dot (${await active()})`);
      }
      await p.click(`#${dots} button:nth-child(${n})`); await p.waitForTimeout(900);
      ok((await active()) === n - 1, `${label}: ${track} reaching the end lights the last dot`);
    }
    ok(errs.length === 0, `${label}: no page errors ${errs.join('; ')}`);
    await c.close();
  }
  await b.close();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
