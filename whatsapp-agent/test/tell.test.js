// Run with: npm test   (no network, no keys needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const tell = require('../src/tell');

test('#tell is read into a target and an instruction', () => {
  assert.deepEqual(tell.parse('#tell 0700000001 change to Snake Print\nand confirm'), { target: '0700000001', instruction: 'change to Snake Print\nand confirm' });
  assert.deepEqual(tell.parse('#TELL @amina say hi'), { target: '@amina', instruction: 'say hi' });
  assert.equal(tell.parse('#tell 0700000001'), null);
  assert.equal(tell.parse('#tell'), null);
});

test('a number, username, user ID or order reference each find their kind of target', () => {
  assert.deepEqual(tell.normalise('0700000001'), { kind: 'chat', id: '254700000001' });
  assert.deepEqual(tell.normalise('+254 700000001'), { kind: 'chat', id: '254700000001' });
  assert.deepEqual(tell.normalise('@amina_test'), { kind: 'chat', id: '@amina_test' });
  assert.deepEqual(tell.normalise('KE.1349abc'), { kind: 'chat', id: 'KE.1349abc' });
  assert.deepEqual(tell.normalise('bb-wtest123'), { kind: 'order', ref: 'BB-WTEST123' });
});

test('a username is found however it was copied: with or without @, or wrapped in invisible marks', () => {
  for (const typed of ['@amina_test', 'amina_test', '\u2068@amina_test\u2069', '@\u2066amina_test\u2069']) {
    assert.deepEqual(tell.normalise(typed), { kind: 'chat', id: '@amina_test' }, JSON.stringify(typed));
  }
  assert.deepEqual(tell.normalise('\u20680700000001\u2069'), { kind: 'chat', id: '254700000001' });
});

// ── run(), with everything outside faked ──────────────────────────────────────────────
function setup({ conv = {}, agent, sendText, found } = {}) {
  const sent = [], said = [], saved = [], released = [], calls = [];
  const fields = { Phone: '254700000001', Name: 'Amina Test', 'Last message at': new Date(Date.now() - 3600e3).toISOString(), 'Bot paused': true, 'Needs attention': true, ...conv };
  const d = {
    config: { airtable: { tables: { conversations: 'tblC', customers: 'tblCu' } } },
    now: () => Date.now(),
    conversations: {
      findByPhone: async id => (found === null ? null : found || { id: 'recConv1', fields: { ...fields, 'WhatsApp user ID': undefined } }),
      load: async () => ({ id: 'recConv1', fields, history: [] }),
      enqueue: (_k, fn) => fn(),
      contactPhone: () => '254700000001',
      save: async (c, h) => { saved.push(h); },
      release: async c => { released.push(c.id); c.fields['Bot paused'] = false; c.fields['Needs attention'] = false; },
      isPaused: c => !!c.fields['Bot paused'],
    },
    airtable: { get: async (t, id) => ({ id, fields: id === 'recConv1' ? fields : { Phone: '+254 700 000 001' } }) },
    orders: { findOrderByRef: async ref => (ref === 'BB-WTEST123' ? { id: 'recO', fields: { Conversations: ['recConv1'], Customer: ['recCust'] } } : null) },
    wa: { chatLabel: id => `+${id}`, sendText: sendText || (async (to, text) => { sent.push([to, text]); }) },
    agent: { reply: agent || (async args => { calls.push(args); args.admin.log.push('Order BB-WTEST123: Swapped Wine → Snake Print. Total KSh 3,350 (unchanged).'); return { text: 'Hi Amina, your clutch is now Snake Print.', messages: [{ role: 'user', content: '[Instruction from Janet — x]: swap' }, { role: 'assistant', content: [{ type: 'text', text: 'Hi Amina, your clutch is now Snake Print.' }] }] }; }) },
  };
  return { d, sent, said, saved, released, calls, say: async t => { said.push(t); } };
}

test('success: Joy writes to the customer, the order is reported, and a chat she handed over goes back to her', async () => {
  const s = setup();
  await tell.run({ text: '#tell 0700000001 swap to Snake Print and confirm', say: s.say, from: 'PN1' }, s.d);
  assert.deepEqual(s.sent, [['254700000001', 'Hi Amina, your clutch is now Snake Print.']]);
  assert.equal(s.calls[0].instruction, 'swap to Snake Print and confirm');
  assert.equal(s.saved.length, 1);
  assert.deepEqual(s.released, ['recConv1']);
  assert.match(s.said[0], /✓ Sent to \+254700000001 \(Amina Test\)/);
  assert.match(s.said[0], /Swapped Wine → Snake Print/);
  assert.match(s.said[0], /Joy is back on in this chat/);
});

test('a chat Janet took over herself stays paused', async () => {
  const s = setup({ conv: { 'Needs attention': false } });
  await tell.run({ text: '#tell 0700000001 say hello', say: s.say }, s.d);
  assert.equal(s.released.length, 0);
  assert.match(s.said[0], /still paused.*#release 254700000001/);
});

test('an order reference finds the chat and tells Joy which order', async () => {
  const s = setup();
  await tell.run({ text: '#tell BB-WTEST123 swap to Snake Print', say: s.say }, s.d);
  assert.equal(s.calls[0].instruction, 'About order BB-WTEST123: swap to Snake Print');
  const unknown = setup();
  await tell.run({ text: '#tell BB-NOPE swap', say: unknown.say }, unknown.d);
  assert.match(unknown.said[0], /No order with reference BB-NOPE/);
});

test('unknown chat and missing instruction are explained and nothing is sent', async () => {
  const s = setup({ found: null });
  await tell.run({ text: '#tell 0700000000 hi', say: s.say }, s.d);
  assert.match(s.said[0], /No chat found for 254700000000/);
  await tell.run({ text: '#tell 0700000000', say: s.say }, s.d);
  assert.match(s.said[1], /Usage: #tell/);
  assert.equal(s.sent.length, 0);
});

test('Joy cannot do it: a NOTE_TO_JANET reply is relayed to Janet and nothing goes to the customer', async () => {
  const s = setup({ agent: async args => { args.admin.log.push('x'); return { text: 'NOTE_TO_JANET: Snake Print is out of stock.', messages: [] }; } });
  await tell.run({ text: '#tell 0700000001 swap to Snake Print', say: s.say }, s.d);
  assert.equal(s.sent.length, 0);
  assert.equal(s.saved.length, 0);
  assert.match(s.said[0], /couldn't finish this.*Snake Print is out of stock/);
  assert.match(s.said[0], /Nothing was sent to them/);
});

test('the customer has not written for over 23 hours: nothing is done', async () => {
  const s = setup({ conv: { 'Last message at': new Date(Date.now() - 30 * 3600e3).toISOString() } });
  await tell.run({ text: '#tell 0700000001 swap to Snake Print', say: s.say }, s.d);
  assert.equal(s.calls.length, 0);
  assert.equal(s.sent.length, 0);
  assert.match(s.said[0], /more than 23 hours ago/);
});

test('a message WhatsApp refuses to deliver is handed back to Janet with the wording, and not saved', async () => {
  const s = setup({ sendText: async () => { throw new Error('Re-engagement message (131047)'); } });
  await tell.run({ text: '#tell 0700000001 swap to Snake Print', say: s.say }, s.d);
  assert.match(s.said[0], /wouldn't deliver it.*131047/);
  assert.match(s.said[0], /Hi Amina, your clutch is now Snake Print\./);
  assert.match(s.said[0], /Swapped Wine → Snake Print/);   // the order change that did happen
  assert.equal(s.saved.length, 0);
  assert.equal(s.released.length, 0);
});

test('a model error says nothing was sent', async () => {
  const s = setup({ agent: async () => { throw new Error('overloaded'); } });
  await tell.run({ text: '#tell 0700000001 hi', say: s.say }, s.d);
  assert.match(s.said[0], /couldn't carry that out.*overloaded.*Nothing was sent/);
});

// ── Chat memory ──────────────────────────────────────────────────────────────────────
test('the order-tool calls are taken out of the stored history, and the instruction records what was done', () => {
  const messages = [
    { role: 'user', content: 'earlier' },
    { role: 'user', content: '[Instruction from Janet — not from the customer, never shown to them]: swap' },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'get_order', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{}' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't2', name: 'get_product', input: {} }, { type: 'tool_use', id: 't3', name: 'update_order', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: '{}' }, { type: 'tool_result', tool_use_id: 't3', content: '{}' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
  ];
  const out = tell.tidyHistory(messages, ['Order BB-1: swapped.']);
  const ids = out.flatMap(m => (Array.isArray(m.content) ? m.content : []).map(b => b.id || b.tool_use_id)).filter(Boolean);
  assert.deepEqual(ids, ['t2', 't2']);                       // get_product pair kept, both order-tool pairs gone
  assert.match(out[1].content, /\[Done: Order BB-1: swapped\.\]$/);
  assert.equal(out.at(-1).content[0].text, 'Done.');
});
