// Joy's reply loop: Claude with tools, until there is a text reply for the customer.
const { approvedExamples } = require('./learning');
const Anthropic = require('@anthropic-ai/sdk');
const { config, business } = require('./config');
const { SYSTEM_PROMPT } = require('./prompt');
const { TOOLS, runTool } = require('./tools');
const gift = require('./gift-cards');

const client = new Anthropic(); // reads ANTHROPIC_API_KEY
const toolNames = new Map(TOOLS.map(t => [t.name.toLowerCase(), t.name]));

// ── Context for each reply (sent as a mid-conversation system message, so the cached
//    system prompt never changes) ──────────────────────────────────────────────────────
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Greeting by the Nairobi clock: morning before 12:00, afternoon 12:00–17:00, evening after.
const greetingFor = ({ hour }) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');

function nairobiNow(now = new Date()) {
  const d = new Date(now.getTime() + 3 * 3600 * 1000); // Nairobi is UTC+3 all year
  return { day: d.getUTCDay(), hour: d.getUTCHours() + d.getUTCMinutes() / 60, label: `${DAYS[d.getUTCDay()]} ${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}` };
}

// Weekdays 8–18, weekends 8–16 (Nairobi time).
function withinBusinessHours({ day, hour }) {
  const h = business.hours;
  return day >= 1 && day <= 5 ? hour >= h.weekdayOpen && hour < h.weekdayClose : hour >= h.weekendOpen && hour < h.weekendClose;
}

// When an order placed now is processed: within hours today; after closing, the next day
// (Friday evening → Saturday, Sunday evening → Monday).
function dispatchDay(now) {
  const h = business.hours;
  const weekend = now.day === 0 || now.day === 6;
  const open = weekend ? h.weekendOpen : h.weekdayOpen;
  const close = weekend ? h.weekendClose : h.weekdayClose;
  if (now.hour < open) return 'today, from 8am';
  if (now.hour < close) return 'today';
  return `tomorrow (${DAYS[(now.day + 1) % 7]})`;
}

function messageSource(text) {
  if (/Gift Card Request/i.test(text || '') && /Ref:\s*GC-\d{4}-\d{5}/i.test(text || '')) return 'website gift card request (follow the gift card steps)';
  if (/I['’]d like to place an order/i.test(text || '')) return 'website checkout';
  if (/I'm interested in/i.test(text || '')) return 'website product page';
  return 'direct WhatsApp message';
}

const JANET_MSG = /^\[Sent as Joy by Janet/;
// Did Janet (as Joy, from the app) write in this chat after Joy's own last reply?
function janetSinceJoy(history) {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role !== 'assistant') continue;
    const t = typeof m.content === 'string' ? m.content : (m.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    if (JANET_MSG.test(t)) return true;
    if (t.trim()) return false;
  }
  return false;
}

function quietFor(prevAt) {
  if (!prevAt) return null;
  const h = (Date.now() - new Date(prevAt).getTime()) / 3600e3;
  if (!(h >= 0)) return null;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} minutes` : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`;
}

function contextNote({ phone, username, profileName, conv, text, prevAt = null }) {
  const now = nairobiNow();
  const quiet = quietFor(prevAt);
  const longBreak = prevAt && Date.now() - new Date(prevAt).getTime() > 6 * 3600e3;
  return [
    'Context for this reply (from the system, not from the customer):',
    `• Time in Nairobi: ${now.label} — ${withinBusinessHours(now) ? 'within business hours' : 'outside business hours'}. An order placed now is processed ${dispatchDay(now)}.`,
    `• Greeting to use if you greet: "${greetingFor(now)}" (by the Nairobi clock — not the customer's own greeting).`,
    phone
      ? `• Customer phone number: +${phone}${profileName ? `; WhatsApp name: ${profileName}` : ''}${username ? `; WhatsApp username: @${username}` : ''}.`
      : `• This customer uses a WhatsApp username${username ? ` (@${username})` : ''}${profileName ? `, WhatsApp name: ${profileName}` : ''}, and WhatsApp has NOT shared their phone number with us. Chat normally. Only when they want to order: use the phone number in their checkout message if there is one; otherwise ask once, warmly, for the phone number for delivery and M-Pesa. Pass it to create_order as phone_given. Don't explain usernames or say we can't see their number.`,
    `• ${conv.history.length ? 'Returning chat (earlier messages above).' : 'First message in this chat — end your reply with the sign-off "Joy, Beyond Beauty".'}`,
    `• This message looks like: ${messageSource(text)}.`,
    quiet ? `• The customer's previous message was ${quiet} ago${longBreak ? ' — a long break: greet them again with their name' : ' — same conversation: no greeting, and no name unless confirming order details'}.` : null,
    janetSinceJoy(conv.history) ? '• Janet has written in this chat (as Joy) since your last reply. Read her messages above first and carry on from where she left off — never repeat anything she already sent (thank-yous, payment confirmations, rider details, order summaries). If everything is done and the customer is only closing or thanking, react instead of replying.' : null,
    conv.fields['Web Ref'] ? `• Latest order reference in this chat: ${conv.fields['Web Ref']} (use my_orders for its status).` : null,
  ].filter(Boolean).join('\n');
}

// A website checkout order paying with a gift card. Joy can't check a card, so the answer is fixed (no model call):
// one line to the customer, and the team takes over the chat.
const GIFT_VERIFY_LINE = 'Give me a moment to verify your gift voucher.';
const isGiftCardOrder = text => /I['’]d like to place an order/i.test(text || '') && /^\W*Gift card:\s*BB-/im.test(text || '');

async function giftCardOrder({ ctx, conv, userContent, text }) {
  const masked = text.replace(/BB-[A-Z0-9]{4}-([A-Z0-9]{4})/gi, 'BB-••••-$1');
  await runTool('handoff_to_human', { reason: 'other', summary: `Website order paid with a gift card. Check the card (search its last 4 characters) at ${config.shopUrl}/admin/gift-cards, then confirm the order.\n\n${masked}` }, ctx);
  const out = conv.history.length ? GIFT_VERIFY_LINE : `${GIFT_VERIFY_LINE}\n\nJoy, Beyond Beauty`;
  return { text: out, messages: [...conv.history, { role: 'user', content: userContent }, { role: 'assistant', content: [{ type: 'text', text: out }] }] };
}

// ── The loop ────────────────────────────────────────────────────────────────────────
async function reply({ conv, chatId, phone, username, profileName, userContent, text, messageId = null, phoneNumberId = null, prevAt = null }) {
  // The most recent website checkout message in this chat (this message or an earlier one)
  const lastCheckout = [{ content: text }, ...[...conv.history].reverse()].map(m => typeof m.content === 'string' ? m.content : (m.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n'))
    .find(t => /I['’]d like to place an order/i.test(t || '')) || null;
  const ctx = { chatId: chatId || phone, phone, username, profileName, conv, checkoutText: lastCheckout, messageId, phoneNumberId };
  if (gift.enabled() && isGiftCardOrder(text)) return giftCardOrder({ ctx, conv, userContent, text });
  const messages = [
    ...conv.history,
    { role: 'user', content: userContent },
    { role: 'system', content: contextNote({ phone, username, profileName, conv, text, prevAt }) },
  ];

  const learned = await approvedExamples(); // Janet's approved examples (Airtable "Joy Learning")
  const turnStart = messages.length; // everything after this is this reply's own work
  for (let round = 0; round < config.claude.maxToolRounds; round++) {
    const res = await client.beta.messages.create({
      model: config.claude.model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: config.claude.effort },
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: SYSTEM_PROMPT + (gift.enabled() ? `\n\n---\n\n${gift.RULES}` : ''), cache_control: { type: 'ephemeral' } }, ...(learned ? [{ type: 'text', text: learned, cache_control: { type: 'ephemeral' } }] : [])],
      tools: TOOLS,
      messages,
    });

    if (res.stop_reason === 'refusal') {
      console.warn(`[agent] refusal (${res.stop_details?.category || 'no category'}) for ${chatId || phone}`);
      return { text: null, refused: true, messages };
    }

    messages.push({ role: 'assistant', content: res.content });

    if (res.stop_reason === 'pause_turn') continue;
    if (res.stop_reason === 'tool_use') {
      const calls = res.content.filter(b => b.type === 'tool_use');
      const results = await Promise.all(calls.map(async call => {
        const name = toolNames.get(call.name.toLowerCase()) || call.name;
        try {
          const out = await runTool(name, call.input || {}, ctx);
          return { type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(out) };
        } catch (e) {
          console.error(`[tool ${name}]`, e.message);
          return { type: 'tool_result', tool_use_id: call.id, is_error: true, content: `Tool failed: ${e.message}. If it keeps failing, tell the customer "Let me check on this and get back to you in a few minutes." and use handoff_to_human.` };
        }
      }));
      messages.push({ role: 'user', content: results });
      continue;
    }

    let textOut = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n\n').trim();
    // A reaction is the whole reply: drop any text written with it (and keep history truthful)
    const isReact = m => m.role === 'assistant' && Array.isArray(m.content) && m.content.some(b => b.type === 'tool_use' && b.name === 'react');
    if (textOut && messages.slice(turnStart).some(isReact)) {
      textOut = '';
      for (const m of messages.slice(turnStart)) if (m.role === 'assistant' && Array.isArray(m.content)) m.content = m.content.filter(b => b.type !== 'text');
    }
    // A reply that is only a reaction can end with an empty turn — never store an empty message
    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role === 'assistant' && Array.isArray(lastMsg.content) && !lastMsg.content.length) messages.pop();
    if (res.stop_reason === 'max_tokens' && !textOut) throw new Error('Reply hit max_tokens with no text');
    return { text: textOut, messages, usage: res.usage };
  }
  throw new Error(`No reply after ${config.claude.maxToolRounds} tool rounds`);
}

module.exports = { reply, contextNote, messageSource, withinBusinessHours, dispatchDay, nairobiNow, greetingFor };
