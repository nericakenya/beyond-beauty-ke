// The sales team's saved WhatsApp replies (SPEC section 4), filled from the card record.
// Stages 1 and 4 are what the buyer sends; 2, 3 and 5 are ours. The till comes from config, never from copy.
const cfg = require('./config');
const { formatKsh, formatDate } = require('./rules');
const { requestMessage } = require('./message');

const SIGN = 'Beyond Beauty KE sales team';

// opts.sign=false leaves the sign-off off (Joy signs in her own way; the sales team's copies keep it).
function repliesFor(card, opts = {}) {
  const sign = opts.sign === false ? [] : ['', SIGN];
  const amount = formatKsh(card.faceValue);
  const design = (cfg.designs[card.design] || {}).name || card.design;
  const out = [
    { stage: 1, from: 'Buyer', label: 'Request', text: requestMessage({ ref: card.ref, amount: card.faceValue, to: card.to, from: card.from, message: card.message, design: card.design }) },
    { stage: 2, from: 'Sales team', label: 'Confirm the details',
      text: [`Karibu ${card.from}! Here's your gift card:`, '', `Amount: ${amount}`, `For: ${card.to}`, `From: ${card.from}`, `Design: ${design}`, '', 'Is everything correct? Reply YES to continue.', ...sign].join('\n') },
    { stage: 3, from: 'Sales team', label: 'Send payment details',
      text: ['Thank you! Please pay by M-Pesa:', '', `Amount: ${amount}`, `Till Number: ${cfg.till.number}`, `Till name: ${cfg.till.name}`, '', "Then send me the M-Pesa confirmation and I'll issue the card."].join('\n') },
    { stage: 4, from: 'Buyer', label: 'Proof of payment', text: 'The buyer sends the M-Pesa confirmation message. Copy its code into Issue card.' },
  ];
  if (card.code) {
    out.push({ stage: 5, from: 'Sales team', label: 'Send the card',
      text: ['Payment received, thank you!', `Here is ${card.to}'s gift card.`, '', `Code: ${card.code}`, `Value: ${amount}`, `Valid until: ${formatDate(card.expiresAt)}`, '', `${card.to} can use it at checkout on beyondbeauty.co.ke.`, ...sign].join('\n') });
  } else {
    out.push({ stage: 5, from: 'Sales team', label: 'Send the card', text: null });
  }
  return out;
}
module.exports = { repliesFor, SIGN };
