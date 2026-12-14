// Joy answers at a person's pace. A customer's message is held for a random 15–50 seconds
// before Joy starts on it; writing the reply takes her a few more seconds, so the answer lands
// about 20–60 seconds after the customer's last message. If the customer sends more messages
// while Joy waits, the wait is stretched a little and she answers them all in one reply, the
// way a person reads the whole burst before typing.
//
// REPLY_DELAY_MIN / REPLY_DELAY_MAX (seconds) change the range; REPLY_DELAY_MAX=0 turns it off.
// Held messages live in memory: on shutdown (a deploy) they are answered at once, not lost.
const num = (v, d) => (v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));
const MIN_S = num(process.env.REPLY_DELAY_MIN, 15);
const MAX_S = Math.max(MIN_S, num(process.env.REPLY_DELAY_MAX, 50));
const GAP_S = 12;  // after a follow-up message, wait at least this long for the next one
const CAP_S = 90;  // never hold a chat longer than this after its first waiting message

const held = new Map(); // chat → { evs, first, deadline, timer, fire }

const randomDelay = () => (MIN_S + Math.random() * (MAX_S - MIN_S)) * 1000;

function arm(chat, entry) {
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => release(chat), Math.max(0, entry.deadline - Date.now()));
}

function release(chat) {
  const entry = held.get(chat);
  if (!entry) return;
  held.delete(chat);
  clearTimeout(entry.timer);
  entry.fire(entry.evs);
}

// Hold a customer's message; fire(evs) runs once with every message sent during the wait.
function hold(chat, ev, fire) {
  if (MAX_S <= 0) return fire([ev]);
  const now = Date.now();
  const entry = held.get(chat);
  if (!entry) {
    const e = { evs: [ev], first: now, deadline: now + randomDelay(), timer: null, fire };
    held.set(chat, e);
    return arm(chat, e);
  }
  entry.evs.push(ev);
  entry.deadline = Math.min(Math.max(entry.deadline, now + GAP_S * 1000), entry.first + CAP_S * 1000);
  arm(chat, entry);
}

// Answer everything still waiting (used on shutdown)
function flushAll() {
  for (const chat of [...held.keys()]) release(chat);
}

module.exports = { hold, flushAll, _held: held, settings: { MIN_S, MAX_S, GAP_S, CAP_S } };
