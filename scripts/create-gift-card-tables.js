// Creates the two Airtable tables for gift cards: "Gift Cards" and "Gift Card Ledger".
//
// DRY RUN BY DEFAULT: prints what it would create and changes nothing.
//   node scripts/create-gift-card-tables.js          → show the table definitions
//   node scripts/create-gift-card-tables.js --run    → create them (needs a token with schema.bases:write)
require('dotenv').config();
const axios = require('axios');
const cfg = require('../lib/gift-cards/config');

const BASE = process.env.AIRTABLE_BASE_ID;
const HEADERS = { Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}`, 'Content-Type': 'application/json' };
const META = `https://api.airtable.com/v0/meta/bases/${BASE}/tables`;
const dt = { dateFormat: { name: 'iso' }, timeFormat: { name: '24hour' }, timeZone: 'Africa/Nairobi' };
const sel = (...n) => ({ choices: n.map((name) => ({ name })) });

const tables = [
  { name: cfg.tables.cards, description: 'Gift card requests and issued cards. One row per request; it becomes a card when issued. The balance is NOT stored here: it is the sum of the Gift Card Ledger.',
    fields: [
      { name: 'Ref', type: 'singleLineText', description: 'GC-YYYY-NNNNN, one per buyer request' },
      { name: 'Seq', type: 'number', options: { precision: 0 } },
      { name: 'Year', type: 'number', options: { precision: 0 } },
      { name: 'Code', type: 'singleLineText', description: 'BB-XXXX-XXXX, only after the card is issued. Never share outside the chat with the buyer' },
      { name: 'Design', type: 'singleSelect', options: sel('signature', 'festive', 'celebrate') },
      { name: 'Face Value', type: 'number', options: { precision: 0 }, description: 'KSh' },
      { name: 'Status', type: 'singleSelect', options: sel('Requested', 'Awaiting payment', 'Issued', 'Cancelled', 'Void', 'Expired'), description: 'Part used and Used are worked out from the ledger' },
      { name: 'To', type: 'singleLineText' },
      { name: 'From', type: 'singleLineText' },
      { name: 'Message', type: 'multilineText' },
      { name: 'Buyer WhatsApp', type: 'singleLineText' },
      { name: 'M-Pesa Code', type: 'singleLineText', description: 'Set when the card is issued (the confirmed payment)' },
      { name: 'Payment Claim', type: 'multilineText', description: 'What the buyer reported in the chat, UNVERIFIED. Joy writes this; the sales team checks the till, then issues the card' },
      { name: 'Issued At', type: 'dateTime', options: dt },
      { name: 'Expires At', type: 'dateTime', options: dt },
      { name: 'Issued By', type: 'singleLineText' },
    ] },
  { name: cfg.tables.ledger, description: 'Every change to a gift card, one row each. Never edit or delete rows: add an adjust row instead.',
    fields: [
      { name: 'Card ID', type: 'singleLineText', description: 'Airtable record id of the card' },
      { name: 'Type', type: 'singleSelect', options: sel('issue', 'hold', 'release', 'spend', 'adjust', 'expire', 'void') },
      { name: 'Amount', type: 'number', options: { precision: 0 }, description: 'KSh. Positive, except adjust which can be negative' },
      { name: 'Order Ref', type: 'singleLineText' },
      { name: 'Note', type: 'multilineText' },
      { name: 'Who', type: 'singleLineText' },
    ] },
];

(async () => {
  if (!process.argv.includes('--run')) {
    console.log('Dry run. Would create these tables in base', BASE, ':\n');
    console.log(JSON.stringify(tables, null, 2));
    console.log('\nRun with --run to create them.');
    return;
  }
  for (const t of tables) {
    const { data } = await axios.post(META, t, { headers: HEADERS });
    console.log('Created table', data.name, data.id);
  }
})().catch((e) => { console.error(e.response ? JSON.stringify(e.response.data) : e.message); process.exit(1); });
