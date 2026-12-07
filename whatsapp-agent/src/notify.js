// Alerts to the team (ADMIN_WHATSAPP). WhatsApp only delivers a free-form message to a
// number that has messaged the business number in the last 24 hours. When that window is
// closed, the alert is resent with the approved "team_alert" utility template
// (ALERT_TEMPLATE_NAME), whose body is "Hi Janet, {{1}} …". Failures are logged; every alert
// is also kept in Airtable (Conversations → "Needs attention" / Orders).
const { config } = require('./config');
const wa = require('./whatsapp');

// Template parameters can't contain line breaks, tabs or long runs of spaces, and the body
// is limited to 1,024 characters.
function forTemplate(text, max = 900) {
  const flat = String(text)
    .replace(/\s*\n+\s*/g, ' · ')
    .replace(/\t/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/^[\s·]+|[\s·]+$/g, '')
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

const windowClosed = e => e.code === 131047 || /24 hours|re-engagement/i.test(e.message || '');

// WhatsApp only delivers free-form text to someone who messaged the business number in the
// last 24 hours. Remember when each admin last wrote to Joy (in memory — after a restart we
// assume the window is closed and use the template).
const lastInbound = new Map();
const WINDOW_MS = 23.5 * 3600 * 1000;
function noteInbound(phone) {
  if (!config.adminNumbers.includes(phone)) return;
  lastInbound.set(phone, Date.now());
  flushMissed(phone).catch(e => console.error('[notify]', e.message));
}
const windowOpen = phone => Date.now() - (lastInbound.get(phone) || 0) < WINDOW_MS;

// Alerts waiting for their delivery report: message ID → { admin, text, at, via }
const pending = new Map();
const PENDING_MS = 6 * 3600 * 1000;

// Alerts Meta accepted but then failed to deliver even as a template (e.g. while the number's
// sending is LIMITED). They are sent the next time that admin messages Joy, which opens the
// 24-hour window. In memory: lost on a restart (handovers are still listed by #status).
const missed = new Map(); // admin → [{ text, at, error }]
let lastFailure = null;   // { code, title, at } — shown by #status
const MAX_MISSED = 20;

function keepMissed(admin, text, err) {
  const list = missed.get(admin) || [];
  list.push({ text, at: Date.now(), error: err });
  missed.set(admin, list.slice(-MAX_MISSED));
}

const nairobiTime = t => new Date(t).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', weekday: 'short', hour: '2-digit', minute: '2-digit' });

// Called when an admin messages Joy: their window is open again, so deliver what was missed.
async function flushMissed(admin) {
  const list = missed.get(admin);
  if (!list?.length) return;
  missed.delete(admin);
  const header = `📬 ${list.length === 1 ? 'An alert' : `${list.length} alerts`} WhatsApp couldn't deliver earlier:`;
  try {
    await wa.sendText(admin, [header, ...list.map(m => `— ${nairobiTime(m.at)} —\n${m.text}`)].join('\n\n'));
  } catch (e) {
    console.error(`[notify] could not deliver missed alerts to ${admin}: ${e.message}`);
    missed.set(admin, [...list, ...(missed.get(admin) || [])]);
  }
}

async function sendViaTemplate(admin, text) {
  if (!config.meta.alertTemplate) {
    console.error(`[notify] alert to ${admin} not delivered: the 24-hour window is closed and ALERT_TEMPLATE_NAME is not set`);
    keepMissed(admin, text, 'no alert template set');
    return;
  }
  try {
    const ids = await wa.sendTemplate(admin, config.meta.alertTemplate, config.meta.alertTemplateLang, [forTemplate(text)]);
    for (const id of ids || []) pending.set(id, { admin, text, at: Date.now(), via: 'template' });
  } catch (e) {
    console.error(`[notify] template alert to ${admin} failed: ${e.message}`);
    keepMissed(admin, text, e.message);
  }
}

async function notifyAdmins(text) {
  const now = Date.now();
  for (const [id, p] of pending) if (now - p.at > PENDING_MS) pending.delete(id);
  for (const admin of config.adminNumbers) {
    if (!windowOpen(admin) && config.meta.alertTemplate) { await sendViaTemplate(admin, text); continue; }
    try {
      const ids = await wa.sendText(admin, text);
      for (const id of ids || []) pending.set(id, { admin, text, at: now, via: 'text' });
    } catch (e) {
      if (windowClosed(e)) { await sendViaTemplate(admin, text); continue; }
      console.error(`[notify] alert to ${admin} failed: ${e.message}`);
    }
  }
}

// A delivery report for one of our alerts. A failed free-form alert (window closed) is resent
// through the template; a failed template alert is kept for the admin's next message.
async function handleStatus(ev) {
  const err = ev.errors?.[0] || {};
  const p = pending.get(ev.id);
  if (ev.status === 'failed') {
    console.warn(`[status] message ${ev.id} to ${ev.recipient} failed: ${err.code} ${err.title || ''} ${err.error_data?.details || err.message || ''}`.trim());
  }
  if (!p) return;
  if (ev.status === 'delivered' || ev.status === 'read') { pending.delete(ev.id); return; }
  if (ev.status !== 'failed') return;
  pending.delete(ev.id);
  lastFailure = { code: err.code, title: err.title || err.message || '', at: Date.now() };
  if (p.via === 'template') {
    keepMissed(p.admin, p.text, `${err.code} ${err.title || ''}`.trim());
    return;
  }
  lastInbound.delete(p.admin);
  await sendViaTemplate(p.admin, p.text);
}

// For #status: a line about alerts WhatsApp failed to deliver, or '' when all is well.
function alertHealth() {
  if (!lastFailure) return '';
  return `\n\n⚠️ Last alert WhatsApp failed to deliver: ${nairobiTime(lastFailure.at)} (Meta error ${lastFailure.code}${lastFailure.title ? ` — ${lastFailure.title}` : ''}).`;
}

module.exports = { notifyAdmins, forTemplate, noteInbound, handleStatus, alertHealth, _missed: missed };
