// Run with: npm test   (no network, no keys needed). Made-up names: the repo is public.
const test = require('node:test');
const assert = require('node:assert/strict');
const { greetingDue, greetingNow, startWithGreeting, problems, dropProblemSentences } = require('../src/outgoing');

test('a note written before the greeting is never sent', () => {
  const reply = 'Coffee is only in the suede one.\n\nGood afternoon Amina 👋🏽 yes, the *Tote* is available.';
  assert.equal(startWithGreeting(reply, { greeting: 'Good afternoon' }), 'Good afternoon Amina 👋🏽 yes, the *Tote* is available.');
  assert.equal(startWithGreeting('Checked both. Good evening 👋🏽 yes it is.', { greeting: 'Good evening' }), 'Good evening 👋🏽 yes it is.');
});

test('a message without a greeting gets one, with at most one emoji', () => {
  assert.equal(startWithGreeting("i'll check on this.", { greeting: 'Good morning' }), "Good morning 👋🏽\n\nI'll check on this.");
  assert.equal(startWithGreeting('Your payment is well received ✨', { greeting: 'Good morning' }), 'Good morning\n\nYour payment is well received ✨');
  assert.equal(startWithGreeting('Hi Amina, it is ready.', { greeting: 'Good morning' }), 'Good morning 👋🏽\n\nIt is ready.');
});

test('a greeting already there is left alone, and "have a good evening" is not one', () => {
  assert.equal(startWithGreeting('Good morning 👋🏽 yes.', { greeting: 'Good evening' }), 'Good morning 👋🏽 yes.');
  assert.equal(startWithGreeting('Noted. Have a good evening.', { greeting: 'Good evening' }), 'Good evening 👋🏽\n\nNoted. Have a good evening.');
});

test('a greeting is added only when a conversation starts or resumes', () => {
  const now = Date.parse('2027-01-02T12:00:00Z');
  assert.equal(greetingDue(null, now), true);
  assert.equal(greetingDue('2027-01-02T11:00:00Z', now), false);
  assert.equal(greetingDue('2027-01-02T05:00:00Z', now), true);
  assert.equal(startWithGreeting('Yes.', { due: false }), 'Yes.');
  assert.equal(startWithGreeting('Noted both. Good evening 👋🏽 yes.', { due: false }), 'Good evening 👋🏽 yes.');
});

test('the greeting follows the Nairobi clock', () => {
  assert.equal(greetingNow(new Date('2027-01-02T08:59:00Z')), 'Good morning');
  assert.equal(greetingNow(new Date('2027-01-02T09:00:00Z')), 'Good afternoon');
  assert.equal(greetingNow(new Date('2027-01-02T14:00:00Z')), 'Good evening');
});

test('Janet, teams and departments are caught; a customer called Janet may be greeted', () => {
  assert.equal(problems('Janet has confirmed it fits a 13" laptop.').length, 1);
  assert.equal(problems('Let me ask our sales team.').length, 1);
  assert.equal(problems('Good morning Janet 👋🏽 yes it fits.', { customerName: 'Janet Test' }).length, 0);
  assert.equal(problems('Yes, it fits a 13" laptop.').length, 0);
});

test('offers of an actual photo are caught; the refusal is not', () => {
  for (const offer of ['Sure, let me take an actual photo of the bag.', "I've asked for an actual photo of the bag.", "I'll message you as soon as I have the actual photo.", "Sure, I'll send you the actual photo of the *Tote*."]) {
    assert.equal(problems(offer).length, 1, offer);
  }
  assert.equal(problems('Let me record a short video for you.').length, 1);
  assert.equal(problems("I'll get you a video of it.").length, 1);
  assert.equal(problems("I can't send videos.").length, 0);
  assert.equal(problems("Unfortunately I can't do that.").length, 0);
  assert.equal(problems("I can't send actual photos.").length, 0);
  assert.equal(problems('These are actual pictures taken during our photoshoot.').length, 0);
});

test('if a rewrite is still wrong, only the offending sentence is dropped', () => {
  assert.equal(dropProblemSentences('Here are the photos. Janet has confirmed it fits. Shall I go ahead?'), 'Here are the photos. Shall I go ahead?');
});
