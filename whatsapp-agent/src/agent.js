// Joy's reply loop: Claude with tools, until there is a text reply for the customer.
const { approvedExamples } = require('./learning');
const Anthropic = require('@anthropic-ai/sdk');
const { config, business } = require('./config');
const { SYSTEM_PROMPT } = require('./prompt');
const { TOOLS, ADMIN_TOOLS, TELL_TOOLS, runTool } = require('./tools');
const tellRules = require('./tell-rules');
const hours = require('./hours');
const outgoing = require('./outgoing');

const HOLDING_LINE = "Let me check on this and get back to you in a few minutes.";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY
const toolNames = new Map([...TOOLS, ...ADMIN_TOOLS].map(t => [t.name.toLowerCase(), t.name]));

// ── Context for each reply (sent as a mid-conversation system message, so the cached
//    system prompt never changes) ──────────────────────────────────────────────────────
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Greeting by the Nairobi clock: morning before 12:00, afternoon 12:00–17:00, evening after.
const greetingFor = ({ hour }) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');

function nairobiNow(now = new Date()) {
  const d = new Date(now.getTime() + 3 * 3600 * 1000); // Nairobi is UTC+3 all year
  return { day: d.getUTCDay(), hour: d.getUTCHours() + d.getUTCMinutes() / 60, date: d.toISOString().slice(0, 10), label: `${DAYS[d.getUTCDay()]} ${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}` };
}

// Weekdays 8–18, weekends 8–16 (Nairobi time); closed on public holidays.
function withinBusinessHours({ day, hour, date }) {
  if (hours.holidayOn(date)) return false;
  const h = business.hours;
  return day >= 1 && day <= 5 ? hour >= h.weekdayOpen && hour < h.weekdayClose : hour >= h.weekendOpen && hour < h.weekendClose;
}

// When an order placed now is processed: within hours today; after closing, the next day (Friday evening →
// Saturday, Sunday evening → Monday). A public holiday is skipped: the order waits for the next working day.
const dispatchDay = now => hours.dispatchPlan(now).when;

function messageSource(text) {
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

// Public holiday: Joy still takes orders, but must say they are processed and delivered on the next working day
function holidayLines(now) {
  const plan = hours.dispatchPlan(now);
  if (!plan.closed.length) return [];
  return [`• PUBLIC HOLIDAY: we are closed on ${hours.closedList(plan.closed)}. We still take orders as usual, but nothing is processed or delivered on a public holiday: an order placed now is processed and delivered ${plan.when}, our next working day. Say so in the order confirmation (use "${plan.when}", not "today" or "tomorrow") and whenever they ask when they will get it. Same-day and "within hours" delivery do not apply now. Payment terms are unchanged.`];
}

function contextNote({ phone, username, profileName, conv, text, prevAt = null, at = new Date() }) {
  const now = nairobiNow(at);
  const quiet = quietFor(prevAt);
  const longBreak = prevAt && Date.now() - new Date(prevAt).getTime() > 6 * 3600e3;
  return [
    'Context for this reply (from the system, not from the customer):',
    `• Time in Nairobi: ${now.label} — ${withinBusinessHours(now) ? 'within business hours' : 'outside business hours'}. An order placed now is processed ${dispatchDay(now)}.`,
    ...holidayLines(now),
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

// ── The loop ────────────────────────────────────────────────────────────────────────
// instruction: a #tell from Janet. Then there is no customer message: Joy gets Janet's instruction, the
// order tools, and writes the message the customer should receive. admin: { log: [] } collects what was done.
async function reply({ conv, chatId, phone, username, profileName, userContent, text, messageId = null, phoneNumberId = null, prevAt = null, instruction = null, admin = null }) {
  if (instruction) { userContent = `${tellRules.INSTRUCTION_MARK} — not from the customer, never shown to them]: ${instruction}`; text = ''; }
  // The most recent website checkout message in this chat (this message or an earlier one)
  const lastCheckout = [{ content: text }, ...[...conv.history].reverse()].map(m => typeof m.content === 'string' ? m.content : (m.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n'))
    .find(t => /I['’]d like to place an order/i.test(t || '')) || null;
  const ctx = { chatId: chatId || phone, phone, username, profileName, conv, checkoutText: instruction ? null : lastCheckout, messageId, phoneNumberId, admin: instruction ? (admin || { log: [] }) : null };
  const messages = [
    ...conv.history,
    { role: 'user', content: userContent },
    { role: 'system', content: contextNote({ phone, username, profileName, conv, text, prevAt }) },
  ];

  const learned = await approvedExamples(); // Janet's approved examples (Airtable "Joy Learning")
  const turnStart = messages.length; // everything after this is this reply's own work
  const customerName = conv.fields.Name || profileName || '';
  const check = { customerName, photoCheck: !instruction }; // Janet's instruction may say otherwise about photos
  let draftAt = null; // where a rejected draft sits, while Joy rewrites it
  for (let round = 0; round < config.claude.maxToolRounds; round++) {
    const res = await client.beta.messages.create({
      model: config.claude.model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: config.claude.effort },
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }, ...(learned ? [{ type: 'text', text: learned, cache_control: { type: 'ephemeral' } }] : []), ...(instruction ? [{ type: 'text', text: tellRules.RULES }] : [])],
      tools: instruction ? TELL_TOOLS : TOOLS,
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

    // The owner's rules for what a customer may receive (see outgoing.js). A note to Janet is not sent to them.
    if (textOut && !textOut.startsWith(tellRules.NOTE_MARK)) {
      const wrong = outgoing.problems(textOut, check);
      if (wrong.length && draftAt === null) {
        draftAt = messages.length - 1;
        messages.push({ role: 'user', content: `[System check, not from the customer: your draft was NOT sent. ${wrong.join(' ')} Write the whole message again. Do not mention this check.]` });
        continue;
      }
      if (wrong.length) textOut = outgoing.dropProblemSentences(textOut, check) || HOLDING_LINE;
      textOut = outgoing.startWithGreeting(textOut, { due: outgoing.greetingDue(prevAt) });
      // History holds what was really sent: no rejected draft, no check, the final wording
      const final = messages[messages.length - 1];
      final.content = [...final.content.filter(b => b.type !== 'text'), { type: 'text', text: textOut }];
    }
    if (draftAt !== null) messages.splice(draftAt, 2);
    return { text: textOut, messages, usage: res.usage };
  }
  throw new Error(`No reply after ${config.claude.maxToolRounds} tool rounds`);
}

module.exports = { HOLDING_LINE, reply, contextNote, messageSource, withinBusinessHours, dispatchDay, nairobiNow, greetingFor };
