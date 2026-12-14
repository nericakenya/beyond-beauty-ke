// Joy waits like a person before replying, and answers a burst of messages once
const test = require('node:test');
const assert = require('node:assert/strict');
const pacing = require('../src/pacing');

test('a message is held 15–50 s before Joy starts on it', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const fired = [];
  pacing.hold('254700000001', { id: 'a' }, evs => fired.push(evs.map(e => e.id)));
  t.mock.timers.tick(14_900);
  assert.equal(fired.length, 0, 'never answers in under 15 s');
  t.mock.timers.tick(35_200);
  assert.deepEqual(fired, [['a']], 'always answers within 50 s');
});

test('messages sent while Joy waits are answered together, once', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const fired = [];
  const fire = evs => fired.push(evs.map(e => e.id));
  pacing.hold('254700000002', { id: 'a' }, fire);
  t.mock.timers.tick(10_000);
  pacing.hold('254700000002', { id: 'b' }, fire);
  t.mock.timers.tick(5_000);
  pacing.hold('254700000002', { id: 'c' }, fire);
  t.mock.timers.tick(11_000);
  assert.equal(fired.length, 0, 'waits at least 12 s after the latest message');
  t.mock.timers.tick(40_000);
  assert.deepEqual(fired, [['a', 'b', 'c']]);
});

test('a chatty customer still gets an answer within 90 s', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const fired = [];
  for (let i = 0; i < 12; i++) {
    pacing.hold('254700000003', { id: String(i) }, evs => fired.push(evs.length));
    t.mock.timers.tick(10_000);
  }
  assert.deepEqual(fired, [9], 'answered the 9 messages sent in the first 90 s');
});

test('shutdown answers held messages at once', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const fired = [];
  pacing.hold('254700000004', { id: 'a' }, evs => fired.push(evs.length));
  pacing.flushAll();
  assert.deepEqual(fired, [1]);
  assert.equal(pacing._held.size, 0);
});
