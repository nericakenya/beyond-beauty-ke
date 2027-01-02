// Saved-item alerts. Shoppers who turned alerts on at the shop (heart a product, give an email and/or
// WhatsApp number) get told when something they saved drops in price, runs low, or comes back in stock.
//
// The shop works out what is due; Joy only delivers it:
//   GET  {shop}/api/alerts/due   -> groups of { subscriber, alerts[] }
//   POST {shop}/api/alerts/ack   -> { sent: [{ item_id, type, price }] } for what actually went out
//
// Channels: email (Resend) and WhatsApp. A WhatsApp text only reaches someone who messaged us in the
// last 24 hours; anyone else needs the approved template SAVED_ALERT_TEMPLATE_NAME. Anything that could
// not be delivered is left un-acknowledged, so the next pass tries again.
const { config } = require('./config');
const wa = require('./whatsapp');
const { startWithGreeting } = require('./outgoing');
const email = require('./email');
const conversations = require('./conversations');

const WINDOW_MS = 23.5 * 3600 * 1000;
const firstName = n => (n || '').trim().split(/\s+/)[0] || 'there';

async function shop(path, opts = {}) {
  const res = await fetch(`${config.shopUrl}${path}`, {
    ...opts, headers: { 'x-admin-key': config.shopAdminKey, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

async function inWindow(phone) {
  const c = await conversations.findByPhone(phone).catch(() => null);
  const t = c?.fields['Last message at'];
  return !!t && Date.now() - new Date(t).getTime() < WINDOW_MS;
}

async function deliver({ subscriber, alerts }) {
  const name = firstName(subscriber.name);
  const unsubscribeUrl = `${config.shopUrl}/alerts/unsubscribe?token=${subscriber.token}`;
  const lines = alerts.map(email.alertLine);
  let delivered = false;

  if (subscriber.email && email.enabled()) {
    try {
      await email.send({ to: subscriber.email, ...email.savedAlertsEmail({ firstName: name, alerts, shopUrl: config.shopUrl, unsubscribeUrl }) });
      delivered = true;
    } catch (e) { console.error(`[saved-alerts] email to ${subscriber.email} failed:`, e.message); }
  }
  if (subscriber.phone) {
    try {
      const link = `${config.shopUrl}${alerts[0].url || '/saved'}`;
      if (await inWindow(subscriber.phone)) {
        await wa.sendText(subscriber.phone, startWithGreeting(`An update on something you saved, ${name}:\n${lines.map(l => '• ' + l).join('\n')}\n${link}\n\nTo stop these alerts, just tell me here.`));
        delivered = true;
      } else if (config.meta.savedAlertTemplate) {
        await wa.sendTemplate(subscriber.phone, config.meta.savedAlertTemplate, config.meta.savedAlertTemplateLang, [name, lines.join('; ').slice(0, 300), link]);
        delivered = true;
      }
    } catch (e) { console.error(`[saved-alerts] WhatsApp to +${subscriber.phone} failed:`, e.message); }
  }
  return delivered;
}

let running = false;
async function checkAll() {
  if (running || !config.shopAdminKey) return;
  running = true;
  try {
    const { groups } = await shop('/api/alerts/due');
    const sent = [];
    for (const g of groups) {
      if (!(await deliver(g))) continue;
      g.alerts.forEach(a => sent.push({ item_id: a.item_id, type: a.type, price: a.to }));
    }
    if (sent.length) { await shop('/api/alerts/ack', { method: 'POST', body: JSON.stringify({ sent }) }); console.log(`[saved-alerts] sent ${sent.length} alert(s)`); }
  } catch (e) {
    console.error('[saved-alerts] check failed:', e.message);
  } finally { running = false; }
}

function start() {
  const minutes = config.savedAlertsCheckMinutes;
  if (!minutes) return;
  if (!config.shopAdminKey) { console.warn('Saved-item alerts are on but SHOP_ADMIN_KEY is not set'); return; }
  setTimeout(checkAll, 90 * 1000);
  setInterval(checkAll, minutes * 60 * 1000);
  console.log(`Saved-item alerts: checking every ${minutes} min`);
}

module.exports = { checkAll, start, deliver };
