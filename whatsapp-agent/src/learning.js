// Joy learns from Janet. Every reply Janet sends as Joy from the WhatsApp Business app is
// saved in Airtable "Joy Learning" with the chat that led to it. When Janet ticks "Teach Joy"
// (and optionally writes the Lesson in her own words), the example is added to Joy's
// instructions, so next time Joy can handle that situation herself.
const airtable = require('./airtable');

const TABLE = 'tblVaFNH4ToAU3WF2'; // Joy Learning
const GROUP_MS = 5 * 60 * 1000;     // Janet's messages sent close together are one example
const MAX_EXAMPLES = 40;
const CACHE_MS = 15 * 60 * 1000;

const NOISE = /^\[(reaction|reacted[^\]]*|edit|revoke|unsupported|image|sticker|audio|video|document)\]$/i;
const JANET = /^\[Sent as Joy by Janet from the WhatsApp Business app\]:\s*/;

const textOf = m => {
  if (typeof m.content === 'string') return m.content;
  return (m.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
};

// The last few real messages, as "Customer: … / Joy: … / Janet: …" (no tool calls or context notes)
function renderChat(history, max = 8) {
  const lines = [];
  for (const m of history) {
    if (m.role === 'system') continue;
    const t = textOf(m).trim();
    if (!t || t.startsWith('[System:')) continue;
    if (m.role === 'user') lines.push(`Customer: ${t}`);
    else if (JANET.test(t)) lines.push(`Janet: ${t.replace(JANET, '')}`);
    else lines.push(`Joy: ${t}`);
  }
  return lines.slice(-max).join('\n').slice(-2500);
}

const lastCustomerText = history => {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role === 'user' && textOf(m).trim() && !textOf(m).startsWith('[System:')) return textOf(m).trim();
  }
  return '';
};

const open = new Map(); // chat → { id, at, reply } — the example Janet is still adding to

// history: the chat BEFORE this echo was added
async function capture(chatId, customerName, history, echoText) {
  // Only real words: WhatsApp markers ("[reacted ❤️]", "[image]", "[edit]"…) teach nothing
  const reply = String(echoText || '').split('\n').filter(l => !NOISE.test(l.trim())).join('\n').trim();
  if (!reply) return;
  try {
    const prev = open.get(chatId);
    const lastMsg = history[history.length - 1];
    const stillJanet = lastMsg && lastMsg.role === 'assistant' && JANET.test(textOf(lastMsg));
    if (prev && stillJanet && Date.now() - prev.at < GROUP_MS) {
      prev.reply = `${prev.reply}\n${reply}`;
      prev.at = Date.now();
      await airtable.update(TABLE, prev.id, { 'Janet replied': prev.reply });
      return;
    }
    const situation = lastCustomerText(history).replace(/\s+/g, ' ').slice(0, 90);
    const rec = await airtable.create(TABLE, {
      Situation: situation || '(Janet wrote first)',
      'Chat before': renderChat(history),
      'Janet replied': reply,
      Customer: `${customerName ? `${customerName} · ` : ''}${chatId}`,
      Date: new Date().toISOString(),
    });
    open.set(chatId, { id: rec.id, at: Date.now(), reply });
  } catch (e) {
    console.warn('[learning] could not save Janet\'s reply:', e.message);
  }
}

// The approved examples, as an extra part of Joy's instructions ('' when there are none)
let cache = { at: 0, text: '' };
async function approvedExamples() {
  if (Date.now() - cache.at < CACHE_MS) return cache.text;
  try {
    const recs = await airtable.list(TABLE, {
      formula: '{Teach Joy}',
      fields: ['Situation', 'Chat before', 'Janet replied', 'Lesson', 'Date'],
      sort: [{ field: 'Date', direction: 'desc' }],
      maxRecords: MAX_EXAMPLES,
    });
    const items = recs.reverse().map((r, i) => {
      const f = r.fields;
      const chat = String(f['Chat before'] || '').split('\n').slice(-4).join('\n');
      return [
        `## Example ${i + 1}${f.Lesson ? ` — lesson: ${f.Lesson.trim()}` : ''}`,
        chat ? `Chat before:\n${chat}` : '',
        `Janet (as Joy) replied:\n${String(f['Janet replied'] || '').trim()}`,
      ].filter(Boolean).join('\n');
    });
    const text = items.length ? `# Learned from Janet's own replies
These are real moments Janet handled herself as Joy, and approved as examples. When the same situation comes up, handle it the way she did, in Joy's voice. Where a lesson is written, follow it. The facts in them (prices, stock, rider names and numbers, dates, order details) belong to that day only — never repeat them; the tools and the business rules still win.

${items.join('\n\n')}` : '';
    cache = { at: Date.now(), text };
  } catch (e) {
    console.warn('[learning] could not load examples:', e.message);
    cache.at = Date.now() - CACHE_MS + 60 * 1000; // try again in a minute
  }
  return cache.text;
}

module.exports = { capture, approvedExamples, renderChat, TABLE };
