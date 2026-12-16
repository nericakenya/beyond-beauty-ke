// One Conversations row per customer chat: chat memory for Joy, and whether Joy is paused.
// "Phone" holds the chat ID: the customer's number, or — for a customer whose WhatsApp
// username hides their number — Meta's business-scoped user ID (e.g. "KE.1349…").
// "WhatsApp user ID" keeps that ID for every customer, so a known customer is still found
// if Meta later stops sending their number.
const { config } = require('./config');
const airtable = require('./airtable');

const T = config.airtable.tables.conversations;
const MAX_HISTORY_CHARS = 60000;  // Airtable long text holds 100k; keep well under
const MAX_TOOL_RESULT_CHARS = 1500;

async function load(chatId, { userId = null, username = null } = {}) {
  const formula = userId
    ? `OR({Phone} = ${airtable.str(chatId)}, {WhatsApp user ID} = ${airtable.str(userId)})`
    : `{Phone} = ${airtable.str(chatId)}`;
  const recs = await airtable.list(T, { formula, maxRecords: 1 });
  let rec = recs[0];
  if (!rec) {
    rec = await airtable.create(T, { Phone: chatId, ...(userId ? { 'WhatsApp user ID': userId } : {}), ...(username ? { 'WhatsApp username': username } : {}) });
  } else {
    const patch = {};
    if (userId && rec.fields['WhatsApp user ID'] !== userId) patch['WhatsApp user ID'] = userId;
    if (username && rec.fields['WhatsApp username'] !== username) patch['WhatsApp username'] = username;
    if (Object.keys(patch).length) { await airtable.update(T, rec.id, patch); Object.assign(rec.fields, patch); }
  }
  let history = [];
  try { history = JSON.parse(rec.fields.History || '[]'); } catch { history = []; }
  return { id: rec.id, fields: rec.fields, history };
}

function isPaused(conv, now = Date.now()) {
  if (!conv.fields['Bot paused']) return false;
  const until = conv.fields['Paused until'];
  return !until || new Date(until).getTime() > now;
}

// Photos are too big to store. The wording matters: without it Joy took her own earlier answer
// about a photo for a mistake and told the customer she cannot view photos.
const PHOTO_PLACEHOLDER = '[The customer sent a photo here. The picture is not kept in this history; anything you said about it at the time came from seeing it.]';

// What is stored between messages: text, tool calls and (shortened) tool results.
// Thinking blocks are left out on purpose: they are only valid inside the reply that made
// them, and this history gets trimmed — so it never replays a thinking block after an edit.
function compact(messages) {
  return messages.map(m => {
    if (typeof m.content === 'string') return m;
    const content = m.content
      .filter(b => b.type !== 'thinking' && b.type !== 'redacted_thinking')
      .map(b => {
        if (b.type === 'image') return { type: 'text', text: PHOTO_PLACEHOLDER };
        if (b.type === 'tool_result') {
          const text = typeof b.content === 'string' ? b.content : JSON.stringify(b.content);
          return { ...b, content: text.length > MAX_TOOL_RESULT_CHARS ? `${text.slice(0, MAX_TOOL_RESULT_CHARS)}…[shortened]` : text };
        }
        if (b.type === 'text') return { type: 'text', text: b.text };
        if (b.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
        return b;
      });
    return content.length ? { ...m, content } : null;
  }).filter(Boolean);
}

// Drops the oldest exchanges until the history fits, always starting at a plain customer message
// (never at a tool result, which would be orphaned).
function trim(history) {
  let h = history;
  const startsClean = m => m.role === 'user' && (typeof m.content === 'string' || !m.content.some(b => b.type === 'tool_result'));
  while (JSON.stringify(h).length > MAX_HISTORY_CHARS && h.length > 2) {
    let i = 1;
    while (i < h.length && !startsClean(h[i])) i++;
    if (i >= h.length) break;
    h = h.slice(i);
  }
  while (h.length && !startsClean(h[0])) h = h.slice(1);
  return h;
}

async function save(conv, history, extra = {}) {
  const kept = trim(compact(history));
  conv.history = kept;
  await airtable.update(T, conv.id, { History: JSON.stringify(kept), ...extra });
}

async function setFields(conv, fields) {
  await airtable.update(T, conv.id, fields);
  Object.assign(conv.fields, fields);
}

async function pause(conv, reason, hours = null) {
  await setFields(conv, {
    'Bot paused': true,
    'Paused reason': reason,
    'Paused until': hours ? new Date(Date.now() + hours * 3600 * 1000).toISOString() : null,
  });
}

async function release(conv) {
  await setFields(conv, { 'Bot paused': false, 'Paused until': null, 'Needs attention': false });
}

// Finds a chat by phone number, WhatsApp user ID, @username, or the phone given for an order.
async function findByPhone(id) {
  const v = String(id || '').trim();
  if (!v) return null;
  const formula = v.startsWith('@')
    ? `LOWER({WhatsApp username}) = ${airtable.str(v.slice(1).toLowerCase())}`
    : `OR({Phone} = ${airtable.str(v)}, {WhatsApp user ID} = ${airtable.str(v)}, {Order phone} = ${airtable.str(v)})`;
  const recs = await airtable.list(T, { formula, maxRecords: 1 });
  return recs[0] ? { id: recs[0].id, fields: recs[0].fields } : null;
}

// The customer's phone number, if we know it: the chat's own number, or one they gave for an order.
function contactPhone(conv, chatId) {
  const digits = /^\d{7,15}$/;
  if (digits.test(chatId || '')) return chatId;
  if (digits.test(conv.fields.Phone || '')) return conv.fields.Phone;
  return digits.test(conv.fields['Order phone'] || '') ? conv.fields['Order phone'] : null;
}

// Messages for the same phone are handled one at a time, in order.
const queues = new Map();
function enqueue(phone, task) {
  const prev = queues.get(phone) || Promise.resolve();
  const next = prev.then(task, task).catch(e => console.error(`[queue ${phone}]`, e));
  queues.set(phone, next);
  next.finally(() => { if (queues.get(phone) === next) queues.delete(phone); });
  return next;
}

// Resolves when every chat's queue has finished (for a clean shutdown)
const drain = () => Promise.allSettled([...queues.values()]);

// Meta re-sends a webhook if it doesn't get a quick 200; skip message IDs already handled.
const seen = new Map();
function alreadySeen(id) {
  const now = Date.now();
  for (const [k, t] of seen) if (now - t > 24 * 3600 * 1000) seen.delete(k); else break;
  if (seen.has(id)) return true;
  seen.set(id, now);
  return false;
}

module.exports = { load, save, setFields, pause, release, isPaused, findByPhone, contactPhone, enqueue, drain, alreadySeen, compact, trim, PHOTO_PLACEHOLDER };
