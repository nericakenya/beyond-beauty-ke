// Screenshot a running page at phone / tablet / desktop widths and report console errors.
// node scripts/v2-kit/page-shots.js <url> <outPrefix> [--full] [--steps=search,drawer,mega]
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const [url, out] = process.argv.slice(2);
const full = process.argv.includes('--full');
const steps = (process.argv.find(a => a.startsWith('--steps=')) || '').replace('--steps=', '').split(',').filter(Boolean);
(async () => {
  const b = await chromium.launch();
  for (const [name, w, h, mobile] of [['m', 390, 844, true], ['t', 834, 1112, true], ['d', 1440, 900, false]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push('pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    p.on('response', r => { if (r.status() >= 400 && !/googletagmanager|favicon/.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
    await p.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => errs.push('goto: ' + e.message));
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${out}-${name}.png`, fullPage: full });
    if (steps.includes('drawer') && w < 1024) {
      await p.click('#menuToggle'); await p.waitForTimeout(500);
      await p.screenshot({ path: `${out}-${name}-drawer.png` });
      await p.click('#bbDrawerList button[data-i]'); await p.waitForTimeout(300);
      await p.screenshot({ path: `${out}-${name}-drawer2.png` });
      await p.keyboard.press('Escape');
    }
    if (steps.includes('mega') && w >= 1024) {
      await p.hover('#bbNav [data-mega]'); await p.waitForTimeout(700);
      await p.screenshot({ path: `${out}-${name}-mega.png` });
    }
    if (steps.includes('search')) {
      await p.click(w >= 1024 ? '#headerSearchBtn' : '[data-bb-search-open]'); await p.waitForTimeout(400);
      await p.fill('#bbSearchInput', 'bag');
      await p.screenshot({ path: `${out}-${name}-search.png` });
    }
    console.log(name, w, errs.length ? errs : 'no errors');
    await ctx.close();
  }
  await b.close();
})();
