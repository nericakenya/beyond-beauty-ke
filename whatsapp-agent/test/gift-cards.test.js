// Joy's gift card handling, run against the shop's real gift card routes (in memory, no Airtable, no network).
// Run with: npm test
process.env.META_APP_SECRET = 'test-secret';
process.env.GIFT_CARDS_ENABLED = '1';
process.env.ADMIN_KEY = 'test-admin-key';
process.env.GIFT_CARDS_STORE = 'memory';
process.env.SHOP_ADMIN_KEY = 'test-admin-key';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..', '..');
const express = require(path.join(root, 'node_modules', 'express'));
const server = express();
server.use(express.json());
server.use('/api/gift-cards/admin', require(path.join(root, 'routes', 'gift-cards-admin')));
server.use('/api/gift-cards', require(path.join(root, 'routes', 'gift-cards')));
const shopLib = require(path.join(root, 'lib', 'gift-cards'));

// The port must be known before Joy's config is read, so listen now and point her at it
const listener = server.listen(0);
process.env.SHOP_URL = `http://127.0.0.1:${listener.address().port}`;

const notify = require('../src/notify');
const alerts = [];
notify.notifyAdmins = async msg => { alerts.push(msg); };

test.after(() => listener.close());

// Required after the env above is set (config reads it at load)
const load = () => ({ gift: require('../src/gift-cards'), tools: require('../src/tools'), agent: require('../src/agent') });
const newRequest = async (over = {}) => shopLib.getService().createRequest({ design: 'celebrate', amount: 5000, to: 'Wanjiru', from: 'Janet', message: 'Happy birthday!', phone: '0712345678', ...over });
const ctx = { chatId: '254712345678', phone: '254712345678', conv: { fields: {}, history: [] } };

test('gift card tools and rules exist only while the feature is on', () => {
  const { tools } = load();
  assert.ok(tools.TOOLS.some(t => t.name === 'get_gift_card_request'));
  const off = JSON.parse(execFileSync('node', ['-e', "process.env.GIFT_CARDS_ENABLED='';const t=require('./src/tools');console.log(JSON.stringify(t.TOOLS.map(x=>x.name)))"], { cwd: path.join(__dirname, '..'), env: { ...process.env, GIFT_CARDS_ENABLED: '' } }).toString().trim().split('\n').pop());
  assert.ok(!off.some(n => /gift_card/.test(n)), 'no gift card tools when off');
});

test('a gift card request message is recognised', () => {
  const { agent } = load();
  const msg = "Hi Beyond Beauty, I'd like to buy a gift card:\n\nGift Card Request\nRef: GC-2026-00042\nAmount: KSh 5,000";
  assert.match(agent.messageSource(msg), /gift card request/);
  assert.doesNotMatch(agent.messageSource("I'd like to place an order\nRef: BB-W1A2B3C"), /gift card/);
});

test('full chat: look up, confirm, payment details, M-Pesa claim — Joy never issues or sees a code', async () => {
  const { tools } = load();
  const r = await newRequest();
  const got = await tools.runTool('get_gift_card_request', { ref: r.ref }, ctx);
  assert.equal(got.status, 'Requested');
  assert.equal(got.amount, 'KSh 5,000'); assert.equal(got.for, 'Wanjiru'); assert.equal(got.buyer_number_matches_this_chat, true);
  assert.match(got.confirm_message, /Karibu Janet! Here's your gift card:/);
  assert.match(got.confirm_message, /Reply YES to continue\.$/, 'no sales-team sign-off: Joy signs in her own way');

  const pay = await tools.runTool('gift_card_send_payment_details', { ref: r.ref }, ctx);
  assert.ok(pay.ok); assert.match(pay.payment_message, /Till Number: 3481515/); assert.match(pay.payment_message, /KSh 5,000/);
  assert.equal((await tools.runTool('get_gift_card_request', { ref: r.ref }, ctx)).status, 'Awaiting payment');
  assert.ok((await tools.runTool('gift_card_send_payment_details', { ref: r.ref }, ctx)).ok, 'safe to repeat');

  const claim = await tools.runTool('log_gift_card_payment', { ref: r.ref, mpesa_code: 'SLK4J7XQ2P', amount: 5000, payer_name: 'Janet W' }, ctx);
  assert.ok(claim.ok); assert.match(claim.note, /Never say it is paid or issued/);
  assert.equal(alerts.length, 1); assert.match(alerts[0], /Gift card payment to verify — GC-\d{4}-\d{5}/); assert.match(alerts[0], /SLK4J7XQ2P/); assert.match(alerts[0], /\/admin\/gift-cards/);
  const card = await shopLib.getService().store.getCard(r.id);
  assert.equal(card.status, 'Awaiting payment', 'still not issued'); assert.ok(!card.code); assert.match(card.claim, /^SLK4J7XQ2P/);

  // the team issues; Joy still sees no code, whatever she is asked
  const issued = await shopLib.getService().issueCard(r.id, { mpesaCode: 'SLK4J7XQ2P', who: 'janet' });
  assert.ok(issued.ok);
  const after = await tools.runTool('get_gift_card_request', { ref: r.ref }, ctx);
  assert.equal(after.status, 'Issued');
  assert.match(after.next, /hand over/);
  assert.ok(!JSON.stringify(after).includes(issued.card.code), 'the code never reaches Joy');
  assert.ok(!JSON.stringify(after).includes('SLK4J7XQ2P'));
  assert.ok(!(await tools.runTool('gift_card_send_payment_details', { ref: r.ref }, ctx)).ok, 'cannot send payment details after issue');
  assert.ok((await tools.runTool('log_gift_card_payment', { ref: r.ref, mpesa_code: 'AAAAAAAA11', amount: 5000 }, ctx)).error, 'no claims after issue');
});

test('the agent-safe card view leaves out the code even from the raw API', async () => {
  const r = await newRequest(); const i = await shopLib.getService().issueCard(r.id, { mpesaCode: 'RAWVIEW001', who: 'janet' });
  const res = await fetch(`${process.env.SHOP_URL}/api/gift-cards/admin/cards/${r.id}?agent=1`, { headers: { 'x-admin-key': 'test-admin-key', 'x-admin-name': 'Joy' } });
  const text = await res.text();
  assert.ok(!text.includes(i.card.code) && !text.includes('RAWVIEW001'));
  const full = await (await fetch(`${process.env.SHOP_URL}/api/gift-cards/admin/cards/${r.id}`, { headers: { 'x-admin-key': 'test-admin-key', 'x-admin-name': 'Janet' } })).text();
  assert.ok(full.includes(i.card.code), 'the sales team view still has it');
});

test('a mismatched amount or a reused M-Pesa code warns the team', async () => {
  const { tools } = load();
  alerts.length = 0;
  const a = await newRequest(), b = await newRequest();
  const used = await shopLib.getService().issueCard(a.id, { mpesaCode: 'REUSED0001' }); assert.ok(used.ok);
  const out = await tools.runTool('log_gift_card_payment', { ref: b.ref, mpesa_code: 'REUSED0001', amount: 4000 }, ctx);
  assert.ok(out.ok); assert.match(out.warning_for_team_only, /KSh 4,000 but the card is KSh 5,000/); assert.match(out.warning_for_team_only, /already used/);
  assert.match(alerts[0], /⚠️/);
});

test('a number that does not match this chat is flagged, and bad references are refused', async () => {
  const { tools } = load();
  const r = await newRequest({ phone: '0799999999' });
  assert.equal((await tools.runTool('get_gift_card_request', { ref: r.ref }, ctx)).buyer_number_matches_this_chat, false);
  assert.equal((await tools.runTool('get_gift_card_request', { ref: r.ref }, { ...ctx, phone: null })).buyer_number_matches_this_chat, null, 'username customers: cannot tell');
  assert.match((await tools.runTool('get_gift_card_request', { ref: 'nonsense' }, ctx)).error, /not a gift card reference/);
  assert.match((await tools.runTool('get_gift_card_request', { ref: 'GC-2026-99999' }, ctx)).error, /No gift card request/);
});

test('the rules Joy is given keep to the spec', () => {
  const { gift } = load();
  assert.match(gift.RULES, /never write, read out or ask for a gift card code/);
  assert.match(gift.RULES, /You never issue/);
  assert.match(gift.RULES, /Not offered: delivery by email/);
  assert.match(gift.RULES, /KSh 1,000 to KSh 50,000/);
  assert.match(gift.RULES, /3 months/);
});

test('a checkout order paid by gift card gets the fixed line, and the team is alerted without the full code', async () => {
  const { agent } = load();
  const conversations = require('../src/conversations');
  conversations.pause = async () => {}; conversations.setFields = async () => {};
  alerts.length = 0;
  const text = "Hi Beyond Beauty, I'd like to place an order\nRef: BB-W1A2B3C\nGift card: BB-ZP39-NFYB  —  −KSh 2,750\nFully covered by my gift card. No payment needed.";
  const out = await agent.reply({ conv: { fields: {}, history: [{ role: 'user', content: 'hi' }] }, chatId: '254712345678', phone: '254712345678', userContent: text, text });
  assert.equal(out.text, 'Give me a moment to verify your gift voucher.');
  assert.equal(out.messages.length, 3);
  assert.equal(alerts.length, 1); assert.match(alerts[0], /BB-••••-NFYB/); assert.ok(!alerts[0].includes('ZP39'));
});
