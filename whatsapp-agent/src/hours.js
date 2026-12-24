// Closure days and when an order is processed.
// The shop WORKS THROUGH PUBLIC HOLIDAYS by default (decided 2026-12-24), so nothing here changes anything until a closure
// is set. A closure day is a date in EXTRA_HOLIDAYS, plus Kenya's built-in calendar (fixed holidays, Good Friday, Easter
// Monday; a holiday on a Sunday moves to the next free day) when CLOSE_ON_PUBLIC_HOLIDAYS=1; OPEN_ON_HOLIDAYS keeps one
// built-in day open. On a closure day Joy still takes orders, but nothing is processed or delivered until the next
// working day. Weekends are working days (shorter hours, see business.hours).
const { config, business } = require('./config');

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FIXED = [['01-01', "New Year's Day"], ['05-01', 'Labour Day'], ['06-01', 'Madaraka Day'], ['10-10', 'Utamaduni Day'], ['10-20', 'Mashujaa Day'], ['12-12', 'Jamhuri Day'], ['12-25', 'Christmas Day'], ['12-26', 'Boxing Day']];

const iso = d => d.toISOString().slice(0, 10);
const addDays = (date, n) => iso(new Date(new Date(`${date}T00:00:00Z`).getTime() + n * 86400000));
const dayOfWeek = date => new Date(`${date}T00:00:00Z`).getUTCDay();
const formatDate = date => { const d = new Date(`${date}T00:00:00Z`); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const nairobiDate = (now = new Date()) => iso(new Date(now.getTime() + 3 * 3600 * 1000)); // Nairobi is UTC+3 all year

// Easter Sunday (anonymous Gregorian algorithm) → "YYYY-MM-DD"
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const cache = new Map();
function holidaysFor(year, { builtin = config.holidays.builtin, extra = config.holidays.extra, open = config.holidays.open } = {}) {
  const key = `${year}|${builtin}|${JSON.stringify(extra)}|${open}`;
  if (cache.has(key)) return cache.get(key);
  const map = new Map();
  if (!builtin) {   // working through public holidays: only the dates listed in EXTRA_HOLIDAYS close the shop
    for (const [d, name] of Object.entries(extra)) if (d.startsWith(`${year}-`)) map.set(d, name);
    for (const d of open) map.delete(d);
    cache.set(key, map);
    return map;
  }
  const fixed = FIXED.map(([md, name]) => [`${year}-${md}`, name]);
  const e = easter(year);
  const movable = [[addDays(e, -2), 'Good Friday'], [addDays(e, 1), 'Easter Monday']];
  for (const [d, name] of [...fixed, ...movable]) map.set(d, name);
  // A holiday on a Sunday moves to the next day that is not already a holiday
  for (const [d, name] of [...fixed, ...movable].sort()) {
    if (dayOfWeek(d) !== 0) continue;
    let n = addDays(d, 1);
    while (map.has(n)) n = addDays(n, 1);
    map.set(n, `${name} (observed)`);
  }
  for (const [d, name] of Object.entries(extra)) if (d.startsWith(`${year}-`)) map.set(d, name);
  for (const d of open) map.delete(d);
  cache.set(key, map);
  return map;
}

const holidayOn = date => (date ? holidaysFor(Number(String(date).slice(0, 4))).get(date) || null : null);

// How an order placed now is handled. now: { day, hour, date? } (date = Nairobi "YYYY-MM-DD"; without it holidays are ignored)
// Returns { when, closed: [{ date, name }], next } — closed lists the holidays that push it back, next is the date it is processed.
function dispatchPlan(now) {
  const h = business.hours;
  const weekend = now.day === 0 || now.day === 6;
  const open = weekend ? h.weekendOpen : h.weekdayOpen;
  const close = weekend ? h.weekendClose : h.weekdayClose;
  const todayHoliday = holidayOn(now.date);
  if (!todayHoliday) {
    if (now.hour < open) return { when: 'today, from 8am', closed: [], next: now.date || null };
    if (now.hour < close) return { when: 'today', closed: [], next: now.date || null };
  }
  const closed = todayHoliday ? [{ date: now.date, name: todayHoliday }] : [];
  let next = now.date ? addDays(now.date, 1) : null;
  while (next && holidayOn(next)) { closed.push({ date: next, name: holidayOn(next) }); next = addDays(next, 1); }
  // after closing with no holiday in the way: plain "tomorrow"
  if (!closed.length) return { when: `tomorrow (${DAYS[(now.day + 1) % 7]})`, closed, next };
  return { when: `on ${formatDate(next)}`, closed, next };
}

const closedList = closed => closed.map(c => `${formatDate(c.date)} (${c.name})`).join(' and ');

// For the tools: set when a public holiday delays the order (today closed, or the next day(s)), else null
function closureNow(now = new Date()) {
  const date = nairobiDate(now);
  const n = new Date(now.getTime() + 3 * 3600 * 1000);
  const plan = dispatchPlan({ day: n.getUTCDay(), hour: n.getUTCHours() + n.getUTCMinutes() / 60, date });
  if (!plan.closed.length) return null;
  return {
    when: plan.when, next: plan.next, closed: plan.closed,
    note: `Public holiday: we are closed on ${closedList(plan.closed)}. We take the order as usual, but it is processed and delivered ${plan.when}, our next working day. Tell the customer so, and don't promise same-day or hours-long delivery.`,
  };
}

module.exports = { holidaysFor, holidayOn, dispatchPlan, closureNow, closedList, nairobiDate, formatDate, addDays, easter };
