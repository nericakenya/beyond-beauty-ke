// A customer who sends several photos at once: Joy must see all of them in one turn.
// Run with: npm test   (no network, no keys needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const airtable = require('../src/airtable');
const wa = require('../src/whatsapp');
const agent = require('../src/agent');
const conversations = require('../src/conversations');
const { handleCustomer } = require('../index');

// Stand-ins for Airtable, WhatsApp and Claude
function setup(t, fields = {}) {
  const row = { id: 'recConv', fields: { Phone: '254700000000', ...fields } };
  const turns = [];
  t.mock.method(airtable, 'list', async () => [row]);
  t.mock.method(airtable, 'update', async (_t, _id, patch) => { Object.assign(row.fields, patch); });
  t.mock.method(wa, 'downloadMedia', async id => {
    if (id === 'broken') throw new Error('Media download failed (404)');
    return { base64: id, mimeType: 'image/jpeg' };
  });
  t.mock.method(wa, 'markReadAndTyping', async () => {});
  t.mock.method(wa, 'sendText', async () => {});
  t.mock.method(agent, 'reply', async args => {
    turns.push(args);
    return { text: 'Here they are', messages: [{ role: 'user', content: args.userContent }, { role: 'assistant', content: 'Here they are' }] };
  });
  return { row, turns };
}
const ev = (type, extra = {}) => ({ kind: 'message', from: '254700000000', id: `m${Math.random()}`, type, text: '', ...extra });
const photo = (mediaId, text = '') => ev('image', { mediaId, text });
const images = content => content.filter(b => b.type === 'image').map(b => b.source.data);

test('every photo in a burst reaches Joy, in order, in one reply', async t => {
  const { row, turns } = setup(t);
  await handleCustomer([ev('unsupported'), photo('one'), photo('two'), photo('three', 'is this available?'), photo('four'), photo('five')]);
  assert.equal(turns.length, 1);
  const { userContent, text } = turns[0];
  assert.deepEqual(images(userContent), ['one', 'two', 'three', 'four', 'five']);
  assert.ok(JSON.stringify(userContent).includes('[Photo 5 of 5]'));
  assert.ok(!JSON.stringify(userContent).includes('unsupported'), 'the empty item is not mentioned to Joy');
  assert.equal(text, 'is this available?');
  assert.ok(!row.fields.History.includes('"base64"'), 'pictures are not stored');
  assert.equal(row.fields.History.split(conversations.PHOTO_PLACEHOLDER).length - 1, 5);
});

test('one photo that fails to open does not hide the others', async t => {
  const { turns } = setup(t);
  t.mock.method(console, 'error', () => {});
  await handleCustomer([photo('one'), photo('broken'), ev('text', { text: 'and this' })]);
  assert.deepEqual(images(turns[0].userContent), ['one']);
  assert.match(JSON.stringify(turns[0].userContent), /could not be opened/);
  assert.match(JSON.stringify(turns[0].userContent), /and this/);
});

test('a single text message is passed on unchanged', async t => {
  const { turns } = setup(t);
  await handleCustomer([ev('text', { text: 'Hello' })]);
  assert.equal(turns[0].userContent, 'Hello');
});

test('more than 20 photos: the extra ones are flagged, not silently dropped', async t => {
  const { turns } = setup(t);
  await handleCustomer(Array.from({ length: 22 }, (_, i) => photo(`p${i}`)));
  assert.equal(images(turns[0].userContent).length, 20);
  assert.match(JSON.stringify(turns[0].userContent), /too many at once/);
});

test('paused chat: the whole burst is remembered and Joy stays quiet', async t => {
  const { row, turns } = setup(t, { 'Bot paused': true });
  await handleCustomer([photo('one'), photo('two')]);
  assert.equal(turns.length, 0);
  assert.equal(row.fields.History.split(conversations.PHOTO_PLACEHOLDER).length - 1, 2);
});
