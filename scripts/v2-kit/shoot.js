// Renders scripts/v2-kit/kit.html with the real /css files at 390, 834 and 1440 and saves screenshots.
// node scripts/v2-kit/shoot.js <outDir>
const path = require('path'), fs = require('fs'), express = require('express');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const out = process.argv[2] || '.';
const app = express();
app.use(express.static(path.join(__dirname, '../../public')));
app.use('/kit', express.static(__dirname));
app.get('/kit/placeholder.svg', (q, r) => r.type('svg').send('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="4"><rect width="3" height="4" fill="#e8e4df"/></svg>'));
const srv = app.listen(0, async () => {
  const url = `http://localhost:${srv.address().port}/kit/kit.html`;
  const b = await chromium.launch();
  for (const w of [390, 834, 1440]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 } });
    const failed = [];
    p.on('requestfailed', r => failed.push(r.url()));
    p.on('response', r => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
    await p.goto(url, { waitUntil: 'networkidle' });
    const fonts = await p.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight + ' ' + f.style); });
    const hdr = await p.evaluate(() => { const h = document.querySelector('.bb-header'); return h ? h.getBoundingClientRect().height : null; });
    console.log(w, 'header height', hdr, 'fonts loaded', JSON.stringify(fonts), 'failed', JSON.stringify(failed));
    await p.screenshot({ path: path.join(out, `kit-${w}.png`), fullPage: true });
    await p.close();
  }
  await b.close(); srv.close();
});
