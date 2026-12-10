// Builds the Meta catalogue feed from live Airtable data, writes it to
// exports/meta-catalog-feed.csv and prints a report. Same builder as the hosted feed
// (routes/feeds.js -> /feed/meta-catalog.csv), so this is a safe dry run / manual upload.
//   node scripts/export-meta-catalog.js [origin]     origin defaults to https://beyondbeauty.co.ke
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const products = require('../routes/products');
const { buildFeed, toCsv } = require('../lib/meta-feed');

const origin = (process.argv[2] || 'https://beyondbeauty.co.ke').replace(/\/+$/, '');
const OUT = path.join(__dirname, '..', 'exports', 'meta-catalog-feed.csv');

(async () => {
  const [live, variantsByProduct] = await Promise.all([products.getAllProducts(), products.getVariantsByProduct()]);
  const { rows, excluded, warnings, stats } = buildFeed({
    products: live, variantsByProduct, origin,
    deps: { buildColourGroups: products.buildColourGroups, applySale: products.applySale, nameWithColour: products.nameWithColour },
  });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, toCsv(rows), 'utf8');

  console.log(`\nWrote ${rows.length} rows to ${OUT}`);
  console.log(stats);
  const byCat = {};
  rows.forEach(r => { byCat[r.custom_label_0 || '(none)'] = (byCat[r.custom_label_0 || '(none)'] || 0) + 1; });
  console.log('Rows by category:', byCat);
  if (excluded.length) {
    console.log(`\nLeft out (${excluded.length}):`);
    excluded.forEach(e => console.log(`  - ${e.name} [${e.id}]: ${e.reason}`));
  }
  if (warnings.length) {
    console.log(`\nWarnings (${warnings.length}, rows still included):`);
    warnings.slice(0, 40).forEach(w => console.log('  - ' + w));
    if (warnings.length > 40) console.log(`  ...and ${warnings.length - 40} more`);
  }
})().catch(e => { console.error('Export failed:', e.response?.data || e); process.exit(1); });
