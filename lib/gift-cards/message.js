// The WhatsApp request the builder sends. The structure is a contract with the sales team (SPEC section 4):
// they read it at a glance, and Joy recognises it by the "Gift Card Request" heading and the Ref line.
const cfg = require('./config');
const { formatKsh } = require('./rules');

function requestMessage({ ref, amount, to, from, message, design }) {
  const lines = [
    "Hi Beyond Beauty, I'd like to buy a gift card:",
    '',
    'Gift Card Request',
    `Ref: ${ref}`,
    `Amount: ${formatKsh(amount)}`,
    `For: ${to}`,
    `From: ${from}`,
  ];
  if (message) lines.push(`Message: ${message}`);
  lines.push(`Design: ${cfg.designs[design].name}`, '', 'Please confirm my gift card and send the M-Pesa payment details. Thank you!');
  return lines.join('\n');
}
const whatsappUrl = (text) => `https://wa.me/${cfg.whatsappNumber}?text=${encodeURIComponent(text)}`;

module.exports = { requestMessage, whatsappUrl };
