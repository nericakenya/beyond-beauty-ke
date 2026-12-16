// Replays customer screenshots through the real Claude model and the live shop (read only).
// Airtable and WhatsApp are stand-ins: nothing is sent or written. Costs a few US cents a run.
//   node test/live-photos.js <photo> [<photo> ...]     (needs ANTHROPIC_API_KEY)
process.env.DRY_RUN = '1';
const fs = require('fs');
const path = require('path');
const airtable = require('../src/airtable');
const wa = require('../src/whatsapp');
const { handleCustomer } = require('../index');

const files = process.argv.slice(2).map(f => path.resolve(f));
if (!files.length || !process.env.ANTHROPIC_API_KEY) {
  console.error('Usage: ANTHROPIC_API_KEY=… node test/live-photos.js <photo> [<photo> ...]');
  process.exit(1);
}

const row = { id: 'recTest', fields: { Phone: '254700000000' } };
airtable.list = async table => (table === require('../src/config').config.airtable.tables.conversations ? [row] : []);
airtable.create = async (_t, fields) => ({ id: 'recTest', fields });
airtable.update = async (_t, _id, patch) => { Object.assign(row.fields, patch); };
wa.downloadMedia = async file => ({ base64: fs.readFileSync(file).toString('base64'), mimeType: 'image/jpeg' });
wa.markReadAndTyping = async () => {};
wa.sendImage = wa.sendReaction = wa.sendTemplate = async () => {};
wa.sendText = async (to, text) => console.log(`\n--- to ${to === '254700000000' ? 'customer' : 'team'} ---\n${text}`);

handleCustomer(files.map((f, i) => ({ kind: 'message', from: '254700000000', name: 'Test', id: `t${i}`, type: 'image', mediaId: f, text: '' })))
  .then(() => process.exit(0));
