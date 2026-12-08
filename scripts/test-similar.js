// Similar styles: same sub-category first, in stock first, price band, one card per style, 6 shown.
// Needs the dev server. node scripts/test-similar.js [baseUrl]
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base = process.argv[2] || 'http://localhost:3000';
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
(async () => {
  const feed = await (await fetch(base + '/api/products?cards=1')).json();
  const cur = feed.find(p => p.sub_slug === 'bags-wallets' && !p.sold_out && p.price);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto(`${base}/product?id=${cur.id}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.waitForSelector('#alsoLikeGrid .bb-product-card', { timeout: 90000 });
  const keys = await p.evaluate(() => [...document.querySelectorAll('#alsoLikeGrid .bb-product-card')].map(c => decodeURIComponent(c.dataset.cardKey)));
  const cards = keys.map(k => feed.find(f => (f.card_key || f.id) === k)).filter(Boolean);
  ok(cards.length === 6, `six similar styles are shown (${cards.length})`);
  ok(cards.every(c => c.sub_slug === 'bags-wallets'), 'a bag shows bags first (same sub-category)');
  ok(new Set(cards.map(c => c.style_key || c.id)).size === cards.length, 'one card per style');
  ok(!cards.some(c => (c.style_key || c.id) === (cur.style_key || cur.id)), 'never the style being viewed');
  ok(cards.every(c => !c.sold_out), 'in-stock styles come first');
  const prices = cards.map(c => c.price);
  ok(prices.every(v => v >= cur.price / 2 && v <= cur.price * 2), `prices sit within half to double (${cur.price}: ${prices.join(', ')})`);
  const dots = await p.evaluate(() => [...document.querySelectorAll('#alsoLikeDots button')].map(b => b.classList.contains('is-active')));
  ok(dots.length >= 2 && dots[0] && dots.filter(Boolean).length === 1, `the rail has page dots, first one lit (${dots.length})`);
  await p.evaluate(() => document.getElementById('alsoLikeGrid').scrollIntoView({ block: 'center' }));
  await p.click('#alsoLikeDots button:last-child'); await p.waitForTimeout(1000);
  ok(await p.evaluate(() => { const d = [...document.querySelectorAll('#alsoLikeDots button')]; return d[d.length - 1].classList.contains('is-active'); }), 'tapping the last dot lights it');
  // discounted products are ranked like any other, by their current price
  const ranked = await p.evaluate(([c, all]) => pickSimilar(c, all).map(x => x.card_key || x.id), [cur, feed]);
  const sale = feed.find(f => f.sub_slug === 'bags-wallets' && f.original_price && f.original_price > f.price && !f.sold_out && (f.style_key || f.id) !== (cur.style_key || cur.id));
  ok(!sale || ranked.includes(sale.card_key || sale.id), 'a discounted bag is in the ranking (not filtered out)');
  await b.close();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
