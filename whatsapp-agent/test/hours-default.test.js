// The shop works through public holidays unless closure days are set. Run with: npm test
process.env.CLOSE_ON_PUBLIC_HOLIDAYS = '';
process.env.EXTRA_HOLIDAYS = '2027-03-10=Eid ul-Fitr';
const test = require('node:test');
const assert = require('node:assert/strict');
const hours = require('../src/hours');
const agent = require('../src/agent');

const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+03:00`);
const note = date => agent.contextNote({ phone: '254700000001', conv: { history: [], fields: {} }, text: '', at: at(date, '10:00') });

test('Christmas, Boxing Day and New Year are ordinary working days', () => {
  for (const d of ['2026-12-25', '2026-12-26', '2027-01-01']) {
    assert.equal(hours.holidayOn(d), null);
    assert.equal(hours.closureNow(at(d, '10:00')), null);
    assert.match(note(d), /within business hours. An order placed now is processed today/);
    assert.doesNotMatch(note(d), /PUBLIC HOLIDAY/);
  }
  assert.equal(hours.dispatchPlan({ day: 4, hour: 19, date: '2026-12-24' }).when, 'tomorrow (Friday)'); // Christmas Eve evening: next day as usual
  assert.equal(agent.withinBusinessHours({ day: 5, hour: 10, date: '2026-12-25' }), true);
});

test('only a date you list closes the shop, and Joy then says the order waits for the next working day', () => {
  assert.equal(hours.holidayOn('2027-03-10'), 'Eid ul-Fitr');
  const c = hours.closureNow(at('2027-03-10', '10:00'));
  assert.equal(c.when, 'on Thursday 11 March');
  assert.match(note('2027-03-10'), /PUBLIC HOLIDAY: we are closed on Wednesday 10 March \(Eid ul-Fitr\)/);
});

test('the prompt tells Joy not to mention holidays unless the context says the shop is closed', () => {
  const { SYSTEM_PROMPT } = require('../src/prompt');
  assert.match(SYSTEM_PROMPT, /We work as usual on public holidays, Christmas and New Year included/);
  assert.match(SYSTEM_PROMPT, /Only when the context has a PUBLIC HOLIDAY line is the shop closed/);
});
