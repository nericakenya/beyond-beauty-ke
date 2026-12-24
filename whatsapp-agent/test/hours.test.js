// Run with: npm test   (no network, no keys needed)
process.env.CLOSE_ON_PUBLIC_HOLIDAYS = '1'; // these tests are about the built-in calendar, which is off by default
const test = require('node:test');
const assert = require('node:assert/strict');
const hours = require('../src/hours');
const agent = require('../src/agent');

const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+03:00`); // a Nairobi clock time

test('Easter, and the holidays built in for a year', () => {
  assert.equal(hours.easter(2026), '2026-04-05');
  assert.equal(hours.easter(2027), '2027-03-28');
  const h = hours.holidaysFor(2026);
  assert.equal(h.get('2026-12-25'), 'Christmas Day');
  assert.equal(h.get('2026-12-26'), 'Boxing Day');
  assert.equal(h.get('2026-01-01'), "New Year's Day");
  assert.equal(h.get('2026-04-03'), 'Good Friday');
  assert.equal(h.get('2026-04-06'), 'Easter Monday');
  assert.equal(h.has('2026-12-24'), false);
  assert.equal(h.has('2026-12-27'), false);   // a Sunday, but not a holiday
});

test('a holiday on a Sunday moves to the next free day', () => {
  const h = hours.holidaysFor(2022);            // Christmas 2022 was a Sunday, Boxing Day the Monday
  assert.equal(h.get('2022-12-25'), 'Christmas Day');
  assert.equal(h.get('2022-12-26'), 'Boxing Day');
  assert.match(h.get('2022-12-27'), /Christmas Day \(observed\)/);
  assert.match(hours.holidaysFor(2023).get('2023-01-02'), /observed/);  // New Year's Day 2023 was a Sunday
});

test('Eid and other announced holidays are added by settings; a holiday can be switched off', () => {
  const h = hours.holidaysFor(2031, { extra: { '2031-02-10': 'Eid ul-Fitr' }, open: ['2031-12-12'] });
  assert.equal(h.get('2031-02-10'), 'Eid ul-Fitr');
  assert.equal(h.has('2031-12-12'), false);
  assert.equal(h.get('2031-12-25'), 'Christmas Day');
});

test('an order on Christmas Day, or on Christmas Eve after closing, waits for the next working day', () => {
  const xmas = hours.dispatchPlan({ day: 5, hour: 10, date: '2026-12-25' });
  assert.equal(xmas.when, 'on Sunday 27 December');   // Boxing Day is a holiday too; Sunday is a working day
  assert.deepEqual(xmas.closed.map(c => c.name), ['Christmas Day', 'Boxing Day']);
  const eve = hours.dispatchPlan({ day: 4, hour: 19, date: '2026-12-24' });
  assert.equal(eve.when, 'on Sunday 27 December');
  const early = hours.dispatchPlan({ day: 5, hour: 6, date: '2026-12-25' });   // before opening on a holiday: still closed
  assert.equal(early.when, 'on Sunday 27 December');
  assert.equal(hours.dispatchPlan({ day: 5, hour: 10, date: '2027-01-01' }).when, 'on Saturday 2 January');
});

test('ordinary days are unchanged', () => {
  assert.deepEqual(hours.dispatchPlan({ day: 4, hour: 10, date: '2026-12-24' }), { when: 'today', closed: [], next: '2026-12-24' });
  assert.equal(hours.dispatchPlan({ day: 4, hour: 7, date: '2026-12-24' }).when, 'today, from 8am');
  assert.equal(hours.dispatchPlan({ day: 3, hour: 19, date: '2026-12-23' }).when, 'tomorrow (Thursday)');
  assert.equal(hours.dispatchPlan({ day: 0, hour: 10, date: '2026-12-27' }).when, 'today');       // Sunday is a working day
  assert.equal(hours.dispatchPlan({ day: 0, hour: 17, date: '2026-12-27' }).when, 'tomorrow (Monday)');
});

test('closureNow tells the tools when a holiday delays the order, and is null otherwise', () => {
  const c = hours.closureNow(at('2026-12-25', '10:00'));
  assert.equal(c.when, 'on Sunday 27 December');
  assert.match(c.note, /closed on Friday 25 December \(Christmas Day\) and Saturday 26 December \(Boxing Day\)/);
  assert.match(c.note, /don't promise same-day/);
  assert.equal(hours.closureNow(at('2026-12-24', '10:00')), null);   // open all day: processed today
  assert.equal(hours.closureNow(at('2026-12-23', '19:00')), null);   // closed for the night only
  assert.ok(hours.closureNow(at('2026-12-24', '19:00')));            // Christmas is next: waits for Sunday
});

test('Joy is told about the holiday, and the business-hours helpers know about it', () => {
  const note = agent.contextNote({ phone: '254700000001', conv: { history: [], fields: {} }, text: '', at: at('2026-12-25', '10:00') });
  assert.match(note, /outside business hours. An order placed now is processed on Sunday 27 December/);
  assert.match(note, /PUBLIC HOLIDAY: we are closed on Friday 25 December \(Christmas Day\) and Saturday 26 December \(Boxing Day\)/);
  assert.match(note, /Same-day and "within hours" delivery do not apply/);
  const plain = agent.contextNote({ phone: '254700000001', conv: { history: [], fields: {} }, text: '', at: at('2026-12-24', '10:00') });
  assert.doesNotMatch(plain, /PUBLIC HOLIDAY/);
  assert.match(plain, /within business hours. An order placed now is processed today/);
  assert.equal(agent.withinBusinessHours({ day: 5, hour: 10, date: '2026-12-25' }), false);
  assert.equal(agent.withinBusinessHours({ day: 5, hour: 10, date: '2026-12-18' }), true);
  assert.equal(agent.nairobiNow(at('2026-12-25', '10:00')).date, '2026-12-25');
});

test('the prompt tells Joy what to say on a holiday', () => {
  const { SYSTEM_PROMPT } = require('../src/prompt');
  assert.match(SYSTEM_PROMPT, /Because of the public holiday \(Christmas Day\), your order will be processed and delivered on \*Sunday 27 December\*/);
  assert.match(SYSTEM_PROMPT, /PUBLIC HOLIDAY line/);
});
