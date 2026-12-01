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

async function notifyAdmins(text) {
  for (const admin of config.adminNumbers) {
    try {
      await wa.sendText(admin, text);
    } catch (e) {
      if (windowClosed(e) && config.meta.alertTemplate) {
        try {
          await wa.sendTemplate(admin, config.meta.alertTemplate, config.meta.alertTemplateLang, [forTemplate(text)]);
        } catch (e2) {
          console.error(`[notify] template alert to ${admin} failed: ${e2.message}`);
        }
        continue;
      }
      const hint = windowClosed(e)
        ? ' (the admin has not messaged the business number in the last 24 hours, and ALERT_TEMPLATE_NAME is not set)'
        : '';
      console.error(`[notify] alert to ${admin} failed: ${e.message}${hint}`);
    }
  }
}

module.exports = { notifyAdmins, forTemplate };
