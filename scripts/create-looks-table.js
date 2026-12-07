// Creates the Airtable "Looks" table for Buy the Look (spec section 5).
//
// DRY RUN BY DEFAULT: prints what it would create and changes nothing.
//   node scripts/create-looks-table.js          → show the table definition
//   node scripts/create-looks-table.js --run    → create it (needs a token with schema.bases:write)
//
// Not created here (add by hand in Airtable if wanted): the "Items in stock" rollup, which
// flags looks that have gone thin.
require('dotenv').config();
const axios = require('axios');

const BASE = process.env.AIRTABLE_BASE_ID;
const HEADERS = { Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}`, 'Content-Type': 'application/json' };
const META = `https://api.airtable.com/v0/meta/bases/${BASE}/tables`;

const table = {
  name: 'Looks',
  description: 'Buy the Look: one styled photo with the products in it. Shown on the page of every product in the look.',
  fields: [
    { name: 'Look Name', type: 'singleLineText', description: 'Internal name, e.g. "Amber slouch weekend"' },
    { name: 'Slug', type: 'singleLineText', description: 'Lowercase, hyphens: amber-slouch-weekend. Used in tracking and, later, the look page address' },
    { name: 'Look Image', type: 'multipleAttachments', description: 'The styled photo shown in the sheet; usually the hero product\'s first gallery photo' },
    { name: 'Photo Focus', type: 'singleLineText', description: 'Crop centre, e.g. "50% 35%" (default). Mobile shows a wide strip, so keep the items in frame' },
    { name: 'Hero Product', type: 'multipleRecordLinks', options: { linkedTableId: process.env.AIRTABLE_TABLE_ID, prefersSingleRecordLink: true }, description: 'The product whose page shows this look first' },
    { name: 'Items', type: 'multipleRecordLinks', options: { linkedTableId: process.env.AIRTABLE_VARIANTS_TABLE_ID }, description: 'The exact colour of each item in the photo, in display order. Sizes of that colour come from the site' },
    { name: 'Status', type: 'singleSelect', options: { choices: [{ name: 'Draft' }, { name: 'Preview' }, { name: 'Live' }] }, description: 'Draft: hidden. Preview: only with ?looks=preview on the product page address. Live: everyone' },
    { name: 'Start Date', type: 'date', options: { dateFormat: { name: 'iso' } }, description: 'Optional, for seasonal looks' },
    { name: 'End Date', type: 'date', options: { dateFormat: { name: 'iso' } }, description: 'Optional' },
  ],
};

(async () => {
  if (!process.argv.includes('--run')) {
    console.log('Dry run. Would create this table in base', BASE, ':\n');
    console.log(JSON.stringify(table, null, 2));
    console.log('\nRun with --run to create it.');
    return;
  }
  const { data } = await axios.post(META, table, { headers: HEADERS });
  console.log('Created table', data.name, data.id);
})().catch(e => { console.error(e.response?.data || e.message); process.exit(1); });
