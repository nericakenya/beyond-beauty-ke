// Run with: npm test   (no network, no keys needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCheckout, record } = require('../src/paused-orders');

const msg = [
  "Hi Beyond Beauty, I'd like to place an order:", 'Ref: BB-WTEST123', '',
  '*Name*: Amina Test', '*Phone*: 0700000000', '',
  '*Delivery Address*', 'P.O. Box 1, Nairobi', 'Office', 'Location pin: -1.260398, 36.796252', '',
  '*My Order*', '• Mini Duo Zip Bag · Black × 1  —  KSh 4,700', '',
  '*Order Summary*', 'Subtotal: KSh 4,700', 'Delivery (Nairobi): KSh 350', '*Total: KSh 5,050*',
].join('\n');

const run = async (text, result = { ok: true }) => {
  const calls = [], alerts = [];
  await record({ text, conv: {}, chatId: '254700000000', phone: '254700000000' }, {
    runTool: async (...a) => { calls.push(a); return result; },
    notifyAdmins: async m => { alerts.push(m); },
  });
  return { calls, alerts };
};

test('a checkout message is read into a create_order call', () => {
  assert.deepEqual(parseCheckout(msg), {
    ref: 'BB-WTEST123', customer_name: 'Amina Test', phone_given: '0700000000',
    delivery_address: 'P.O. Box 1, Nairobi, Office', delivery_area: 'nairobi',
    location_pin: { lat: -1.260398, lng: 36.796252 },
    items: [{ name: 'Mini Duo Zip Bag', option: 'Black', qty: 1 }],
  });
});

test('paused: a checkout order is created; other messages are ignored', async () => {
  const { calls, alerts } = await run(msg);
  assert.equal(calls[0][0], 'create_order');
  assert.equal(calls[0][2].checkoutText, msg);
  assert.equal(alerts.length, 0);
  assert.equal((await run('Ok')).calls.length, 0);
});

test('paused: the team is told when an order cannot be recorded', async () => {
  const failed = await run(msg, { ok: false, problems: ['Mini Duo Zip Bag is out of stock'] });
  assert.match(failed.alerts[0], /NOT recorded.*BB-WTEST123.*out of stock/);
  const gift = await run(`${msg}\nGift card: BB-AAAA-BBBB  —  −KSh 500`);
  assert.equal(gift.calls.length, 0);
  assert.match(gift.alerts[0], /gift card/);
});
