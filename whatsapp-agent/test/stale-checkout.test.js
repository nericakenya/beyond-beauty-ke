// Run with: npm test   (no network, no keys needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const orders = require('../src/orders');

const checkout = ref => `Hi Beyond Beauty, I'd like to place an order:\nRef: ${ref}\n\n*My Order*\n• Duo Knot Detail Workbag · Black × 1  —  KSh 5,400`;
const exists = refs => async ref => (refs.includes(ref) ? { id: 'rec1' } : null);

test('an earlier checkout whose order already exists is not demanded of a new order', async () => {
  const old = checkout('BB-WOLD123');
  assert.equal(await orders.currentCheckout(old, undefined, exists(['BB-WOLD123'])), null);              // no ref given: a chat order
  assert.equal(await orders.currentCheckout(old, 'BB-JNEW456', exists(['BB-WOLD123'])), null);           // a different ref
});

test('a live checkout is still checked, so Joy cannot drop its items', async () => {
  const live = checkout('BB-WLIVE789');
  assert.equal(await orders.currentCheckout(live, 'BB-WLIVE789', exists([])), live);                     // same ref
  assert.equal(await orders.currentCheckout(live, 'bb-wlive789', exists(['BB-WLIVE789'])), live);        // re-sent: still checked, any case
  assert.equal(await orders.currentCheckout(live, undefined, exists([])), live);                         // no ref passed, order not made yet
  assert.equal(await orders.currentCheckout(null, 'BB-X', exists([])), null);
  assert.equal(await orders.currentCheckout('Hello there', undefined, exists([])), 'Hello there');
});

test('the Ref line is found with the website\'s bold markers too', async () => {
  const bold = checkout('BB-WOLD123').replace('Ref: BB-WOLD123', '*Ref:* BB-WOLD123');
  assert.equal(await orders.currentCheckout(bold, undefined, exists(['BB-WOLD123'])), null);
});
