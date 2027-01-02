// Run with: npm test   (the model is faked: no network, no keys)
const test = require('node:test');
const assert = require('node:assert/strict');

const drafts = [];
const requests = [];
class FakeAnthropic {
  constructor() {
    this.beta = { messages: { create: async req => { requests.push(req.messages.length); return { stop_reason: 'end_turn', content: [{ type: 'text', text: drafts.shift() }] }; } } };
  }
}
require.cache[require.resolve('@anthropic-ai/sdk')] = { exports: FakeAnthropic };
require.cache[require.resolve('../src/learning')] = { exports: { approvedExamples: async () => '' } };
const agent = require('../src/agent');

let prevAt = null;
const ask = (...texts) => {
  drafts.splice(0, drafts.length, ...texts);
  requests.length = 0;
  return agent.reply({ conv: { fields: { Name: 'Amina Test' }, history: [] }, chatId: '254700000001', phone: '254700000001', userContent: 'Is it available?', text: 'Is it available?', prevAt });
};
const sentInHistory = out => out.messages.filter(m => m.role === 'assistant').map(m => m.content.map(b => b.text).join(''));

test('the note before the greeting is cut, and history keeps only what was sent', async () => {
  const out = await ask('Coffee is only in the suede one.\n\nGood afternoon Amina 👋🏽 yes, it is available.');
  assert.equal(out.text, 'Good afternoon Amina 👋🏽 yes, it is available.');
  assert.deepEqual(sentInHistory(out), [out.text]);
});

test('a draft that offers an actual photo is rewritten; the draft and the check are not kept', async () => {
  const out = await ask('Sure, let me take an actual photo of the bag.', "Good morning 👋🏽 unfortunately I can't do that.");
  assert.equal(out.text, "Good morning 👋🏽 unfortunately I can't do that.");
  assert.equal(requests.length, 2);
  assert.deepEqual(sentInHistory(out), [out.text]);
  assert.ok(!JSON.stringify(out.messages).includes('System check'));
});

test('a rewrite that still names Janet loses that sentence before sending', async () => {
  const out = await ask('Janet says it fits.', 'Here are the photos. Janet has confirmed it fits.');
  assert.match(out.text, /^Good (morning|afternoon|evening) 👋🏽\n\nHere are the photos\.$/);
});

test('a reply within the same conversation gets no greeting', async () => {
  prevAt = new Date(Date.now() - 60e3).toISOString();
  const out = await ask('Yes, the strap is adjustable.');
  assert.equal(out.text, 'Yes, the strap is adjustable.');
  prevAt = null;
});
