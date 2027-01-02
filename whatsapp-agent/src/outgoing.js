// The owner's rules for every message a customer receives, checked in code so they hold even when
// the model slips:
//  • it starts with the time-of-day greeting when a conversation starts or resumes;
//  • nothing is written before a greeting;
//  • it never names Janet or mentions a team, a colleague or a department;
//  • it never offers an "actual" photo or a video: the shop only has the website photos.

// By the Nairobi clock (UTC+3 all year): morning before 12:00, afternoon 12:00–17:00, evening after
function greetingNow(now = new Date()) {
  const hour = (now.getUTCHours() + 3) % 24;
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

// A conversation starts with the customer's first message, and resumes after a long break
const LONG_BREAK_MS = 6 * 3600 * 1000;
const greetingDue = (lastMessageAt, now = Date.now()) => !lastMessageAt || now - new Date(lastMessageAt).getTime() > LONG_BREAK_MS;

const GREETED = /^\s*good (morning|afternoon|evening)\b/i;
// A greeting further down means whatever is above it was Joy talking to herself
// ("Coffee is only in the suede one."). Mid-line, only a greeting with 👋 counts.
const LATE_GREETING = /(^|\n)[ \t]*(?=Good (?:morning|afternoon|evening)\b)|[.!?:][ \t]+(?=Good (?:morning|afternoon|evening)\b[^\n.!?]{0,30}👋)/;

const STAFF = /\b(?:the|our|my|a) (?:(?:sales|delivery|accounts|warehouse|support|customer care) )?(?:team|colleague|manager|department|supervisor|owner|staff)\b|\b(?:colleague|department)s?\b/i;
const PHOTO_OFFER = /(?:\bi(?:['’]ll| will| can(?!['’]t|not)|['’]ve asked| have asked| am going to)|\blet me)\b[^.!?\n]{0,60}\b(?:actual|real|live)\b[^.!?\n]{0,40}\b(?:photo|pic|picture|video)s?\b|(?:\bi(?:['’]ll| will| can(?!['’]t|not)|['’]ve asked| have asked| am going to)|\blet me)\b[^.!?\n]{0,40}\b(?:take|send|share|get|record|film|make)\b[^.!?\n]{0,30}\bvideos?\b/i;

function startWithGreeting(text, { due = true, greeting = greetingNow() } = {}) {
  let out = String(text || '').trim();
  if (!out) return out;
  const late = GREETED.test(out) ? null : LATE_GREETING.exec(out);
  if (late) out = out.slice(late.index + late[0].length).trim();
  if (GREETED.test(out) || !due) return out;
  out = out.replace(/^(?:hi|hello|hey)\b[^,\n!.]{0,30}[,!.][ \t]*/i, '');
  const wave = /\p{Extended_Pictographic}/u.test(out) ? '' : ' 👋🏽'; // one emoji per message
  return `${greeting}${wave}\n\n${out.charAt(0).toUpperCase()}${out.slice(1)}`;
}

// What is wrong with a draft, as instructions for rewriting it ([] = fine to send).
// A customer can be called Janet; then the name is allowed.
function problems(text, { customerName = '', photoCheck = true } = {}) {
  const found = [];
  const namesJanet = /\bjanet\b/i.test(text) && !/\bjanet\b/i.test(customerName || '');
  if (namesJanet || STAFF.test(text)) found.push('It mentions Janet, another person, a team or a department. Say it as yourself: you are Joy and there is only you.');
  if (photoCheck && PHOTO_OFFER.test(text)) found.push('It offers an actual photo or a video. We cannot take or send any photo or video beyond the website photos, so say that instead.');
  return found;
}

// Last resort when a rewrite is still wrong: leave out the offending sentences
function dropProblemSentences(text, options) {
  return String(text).split('\n')
    .map(line => line.split(/(?<=[.!?])[ \t]+/).filter(s => !problems(s, options).length).join(' '))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

module.exports = { greetingDue, greetingNow, startWithGreeting, problems, dropProblemSentences };
