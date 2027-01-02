// Payment thank-you: when Janet sets an order's Payment Status to "Paid" in Airtable (after
// checking the till), Joy sends the customer our closing line on WhatsApp.
// Only orders with a Web Ref (made by Joy / the website) are included, so older manual
// orders are never messaged. "Thank-you sent" is ticked so nothing is sent twice.
const { config } = require('./config');
const airtable = require('./airtable');
const wa = require('./whatsapp');
const conversations = require('./conversations');
const { notifyAdmins } = require('./notify');
const { startWithGreeting, greetingDue } = require('./outgoing');

const T = config.airtable.tables;
const WINDOW_MS = 23.5 * 3600 * 1000;
const THANK_YOU = 'Your payment is well received, Thank you for shopping with us! ✨';

// Janet often confirms the payment herself from the WhatsApp Business app. If she has already
// thanked the customer for this order (after it was placed), Joy must not send it again.
const THANKED = /well received|thank you for shopping|payment (is |has been )?(received|confirmed)|received your payment/i;
function janetAlreadyThanked(history, ref) {
  const text = m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content || ''));
  let from = Math.max(0, history.length - 40);
  if (ref) {
    for (let i = history.length - 1; i >= 0; i--) if (text(history[i]).includes(ref)) { from = i; break; }
  }
  return history.slice(from).some(m => m.role === 'assistant' && /^\[Sent as Joy by Janet/.test(text(m)) && THANKED.test(text(m)));
}

async function checkPaid() {
  const orders = await airtable.list(T.orders, {
    formula: `AND({Payment Status} = 'Paid', {Web Ref} != '', NOT({Thank-you sent}))`,
    fields: ['Web Ref', 'Customer'],
    maxRecords: 20,
  });
  for (const o of orders) {
    try {
      const customerId = o.fields.Customer?.[0];
      const customer = customerId ? (await airtable.get(T.customers, customerId)).fields : null;
      const phone = String(customer?.Phone || '').replace(/\D/g, '').replace(/^0/, '254');
      if (!phone) continue;
      // The chat may be under a WhatsApp user ID (customer whose username hides their number,
      // who gave this phone number for the order) — then the thank-you goes to that chat.
      const found = await conversations.findByPhone(phone);
      const chatId = found?.fields.Phone || phone;
      const conv = await conversations.load(chatId);
      const last = conv.fields['Last message at'] ? new Date(conv.fields['Last message at']).getTime() : 0;
      if (janetAlreadyThanked(conv.history, o.fields['Web Ref'])) {
        console.log(`[payments] order ${o.fields['Web Ref']}: Janet already sent the thank-you — not sent again`);
      } else if (Date.now() - last < WINDOW_MS) {
        const message = startWithGreeting(THANK_YOU, { due: greetingDue(conv.fields['Last message at']) });
        await wa.sendText(chatId, message);
        await conversations.save(conv, [...conv.history,
          { role: 'user', content: `[System: no new customer message — Janet confirmed payment for order ${o.fields['Web Ref']} on the till; the thank-you below was sent.]` },
          { role: 'assistant', content: message }]);
      } else {
        await notifyAdmins(`💳 Order ${o.fields['Web Ref']} is marked Paid, but ${wa.chatLabel(chatId, conv.fields['WhatsApp username'])}${chatId !== phone ? ` (order phone +${phone})` : ''} hasn't chatted in 24 hours, so WhatsApp won't let Joy send the thank-you. Please send it yourself as Joy.`);
      }
      await airtable.update(T.orders, o.id, { 'Thank-you sent': true });
    } catch (e) {
      console.error(`[payments] order ${o.fields['Web Ref']}:`, e.message);
    }
  }
}

let running = false;
function start() {
  const minutes = config.paymentCheckMinutes;
  if (!minutes) return;
  const run = async () => {
    if (running) return;
    running = true;
    try { await checkPaid(); } catch (e) { console.error('[payments] check failed:', e.message); }
    finally { running = false; }
  };
  setInterval(run, minutes * 60 * 1000);
  console.log(`Payment thank-yous: checking every ${minutes} min`);
}

module.exports = { checkPaid, start, THANK_YOU, janetAlreadyThanked };
