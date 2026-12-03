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
function noteInbound(phone) { if (config.adminNumbers.includes(phone)) lastInbound.set(phone, Date.now()); }
const windowOpen = phone => Date.now() - (lastInbound.get(phone) || 0) < WINDOW_MS;

// Free-form alerts waiting for their delivery report: message ID → { admin, text, at }
const pending = new Map();
const PENDING_MS = 30 * 60 * 1000;

async function sendViaTemplate(admin, text) {
  if (!config.meta.alertTemplate) {
    console.error(`[notify] alert to ${admin} not delivered: the 24-hour window is closed and ALERT_TEMPLATE_NAME is not set`);
    return;
  }
  try {
    await wa.sendTemplate(admin, config.meta.alertTemplate, config.meta.alertTemplateLang, [forTemplate(text)]);
  } catch (e) {
    console.error(`[notify] template alert to ${admin} failed: ${e.message}`);
  }
}

async function notifyAdmins(text) {
  const now = Date.now();
  for (const [id, p] of pending) if (now - p.at > PENDING_MS) pending.delete(id);
  for (const admin of config.adminNumbers) {
    if (!windowOpen(admin) && config.meta.alertTemplate) { await sendViaTemplate(admin, text); continue; }
    try {
      const ids = await wa.sendText(admin, text);
      for (const id of ids || []) pending.set(id, { admin, text, at: now });
    } catch (e) {
      if (windowClosed(e)) { await sendViaTemplate(admin, text); continue; }
      console.error(`[notify] alert to ${admin} failed: ${e.message}`);
    }
  }
}

// A delivery report for one of our free-form alerts: if it failed (window closed), resend it
// through the template once.
async function handleStatus(ev) {
  const p = pending.get(ev.id);
  if (!p) return;
  if (ev.status === 'delivered' || ev.status === 'read') { pending.delete(ev.id); return; }
  if (ev.status !== 'failed') return;
  pending.delete(ev.id);
  const err = ev.errors[0] || {};
  console.warn(`[notify] alert to ${p.admin} failed after sending (${err.code} ${err.title || err.message || ''}) — resending as template`);
  lastInbound.delete(p.admin);
  await sendViaTemplate(p.admin, p.text);
}

module.exports = { notifyAdmins, forTemplate, noteInbound, handleStatus };
