// Website checkout orders that arrive while Joy is paused (a person is handling the chat).
// The order is still written to Airtable and the team alerted; nothing is sent to the customer.
// No model call: the checkout message has a fixed layout (public/checkout.html, buildMessage).
const { parseCheckoutLines } = require('./orders');

const AREAS = { 'nairobi': 'nairobi', 'greater nairobi': 'metro', 'rest of kenya': 'outside' };

// Returns the create_order input, or null if this is not a checkout message.
function parseCheckout(text) {
  const items = parseCheckoutLines(text);
  if (!items.length) return null;
  const rows = String(text).split('\n').map(r => r.trim());
  const plain = rows.map(r => r.replace(/\*/g, ''));
  const value = re => plain.map(r => r.match(re)?.[1]?.trim()).find(Boolean);

  const from = plain.indexOf('Delivery Address'), to = plain.indexOf('My Order');
  const block = from >= 0 && to > from ? plain.slice(from + 1, to).filter(Boolean) : [];
  const pin = block.map(r => r.match(/^Location pin:\s*(-?[\d.]+),\s*(-?[\d.]+)/i)).find(Boolean);
  const area = value(/^Delivery \(([^)]+)\):/i);

  return {
    ref: value(/^Ref:\s*(BB-[A-Z0-9]+)/i),
    customer_name: value(/^Name:\s*(.+)/i),
    phone_given: value(/^Phone:\s*(.+)/i),
    delivery_address: block.filter(r => !/^Location pin:/i.test(r)).join(', '),
    delivery_area: AREAS[String(area || '').toLowerCase()],
    location_pin: pin ? { lat: Number(pin[1]), lng: Number(pin[2]) } : undefined,
    // "Name · Option" (or "Name (Option)") → name + option, as create_order expects
    items: items.map(({ name, qty }) => {
      const m = name.match(/^(.+?)\s+·\s+(.+)$/) || name.match(/^(.+?)\s*\(([^)]+)\)$/);
      return m ? { name: m[1], option: m[2], qty } : { name, qty };
    }),
  };
}

async function record({ text, conv, chatId, phone, username, profileName }, { runTool, notifyAdmins }) {
  const input = parseCheckout(text);
  if (!input) return;
  const label = `${input.ref || 'no ref'} — ${input.customer_name || profileName || chatId}`;
  const byHand = why => notifyAdmins(`⚠️ Website order NOT recorded (Joy is paused in this chat): ${label}. ${why} Please add it to Airtable yourself.`);
  // A gift card has to be checked by a person before the order is confirmed
  if (/^\W*Gift card:\s*BB-/im.test(text)) return byHand('It is paid with a gift card, which needs checking.');
  if (!input.delivery_area) return byHand('The delivery area could not be read.');
  try {
    const out = await runTool('create_order',
      { ...input, notes: 'Recorded automatically while Joy was paused; Joy sent the customer nothing.' },
      { chatId, phone, username, profileName, conv, checkoutText: text });
    if (!out.ok) await byHand((out.problems || []).join(' '));
  } catch (e) {
    console.error(`[paused order ${chatId}]`, e);
    await byHand(e.message.slice(0, 200));
  }
}

module.exports = { parseCheckout, record };
