// #tell — Janet instructs Joy from her own chat with Joy, instead of writing to the customer herself:
//   #tell 0700000001 change the clutch to Snake Print and confirm
//   #tell @amina_test say it's unisex and ask if he'd like it
//   #tell BB-WTEST123 swap to Snake Print     (an order reference finds the customer's chat)
// Joy does the work with her tools (including changing the order), writes the message in her own voice,
// sends it, and tells Janet exactly what she sent and did. The customer never learns of the instruction.
const config = require('./config').config;
const wa = require('./whatsapp');
const conversations = require('./conversations');
const airtable = require('./airtable');
const { phoneDigits } = require('./orders');
const { ADMIN_TOOLS } = require('./tools');
const { INSTRUCTION_MARK, NOTE_MARK } = require('./tell-rules');

const USAGE = [
  'Usage: #tell <who> <what Joy should do or say>',
  '<who> = a phone number, @username, KE.… ID, or an order reference (BB-…)',
  'Examples:',
  '#tell 0700000001 change the clutch to Snake Print and confirm',
  '#tell BB-WTEST123 swap to Snake Print, same price',
  '#tell @amina_test say it is unisex and ask if he would like it',
].join('\n');

const ADMIN_NAMES = new Set(ADMIN_TOOLS.map(t => t.name));
const WINDOW_MS = 23.5 * 3600 * 1000; // WhatsApp only delivers free text within 24 h of the customer's last message

function parse(text) {
  const m = String(text || '').trim().match(/^#tell\s+(\S+)\s+([\s\S]+)$/i);
  return m ? { target: m[1], instruction: m[2].trim() } : null;
}

// What the first word means
function normalise(arg) {
  if (/^BB-[A-Z0-9]+$/i.test(arg)) return { kind: 'order', ref: arg.toUpperCase() };
  if (wa.isUserId(arg) || arg.startsWith('@')) return { kind: 'chat', id: arg };
  return { kind: 'chat', id: phoneDigits(arg) };
}

const realDeps = () => ({ conversations, airtable, wa, agent: require('./agent'), orders: require('./orders'), config, now: () => Date.now() });

// The chat for a target: { id, fields } or { error }
async function resolve(t, d) {
  if (t.kind === 'chat') {
    const c = await d.conversations.findByPhone(t.id);
    return c || { error: `No chat found for ${t.id}. (Joy only has chats with people who have messaged this number.)` };
  }
  const order = await d.orders.findOrderByRef(t.ref);
  if (!order) return { error: `No order with reference ${t.ref}.` };
  const linked = order.fields.Conversations?.[0];
  if (linked) {
    const rec = await d.airtable.get(d.config.airtable.tables.conversations, linked).catch(() => null);
    if (rec) return { id: rec.id, fields: rec.fields };
  }
  const cust = order.fields.Customer?.[0] ? await d.airtable.get(d.config.airtable.tables.customers, order.fields.Customer[0]).catch(() => null) : null;
  const byPhone = cust?.fields?.Phone ? await d.conversations.findByPhone(phoneDigits(cust.fields.Phone)) : null;
  return byPhone || { error: `Order ${t.ref} has no WhatsApp chat linked to it. Use the customer's number or @username instead.` };
}

// Keeps the chat memory clean: the order tools only exist during a #tell, so their calls are taken out
// of the stored history, and Janet's instruction line records what was done instead.
function tidyHistory(messages, log) {
  const drop = new Set();
  for (const m of messages) {
    if (m.role === 'assistant' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_use' && ADMIN_NAMES.has(b.name)) drop.add(b.id);
  }
  const out = [];
  for (const m of messages) {
    if (!Array.isArray(m.content)) { out.push(m); continue; }
    const content = m.content.filter(b => !(b.type === 'tool_use' && drop.has(b.id)) && !(b.type === 'tool_result' && drop.has(b.tool_use_id)));
    if (content.length) out.push(content.length === m.content.length ? m : { ...m, content });
  }
  if (log.length) {
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i].role === 'user' && typeof out[i].content === 'string' && out[i].content.startsWith(INSTRUCTION_MARK)) {
        out[i] = { ...out[i], content: `${out[i].content}\n[Done: ${log.join(' ')}]` };
        break;
      }
    }
  }
  return out;
}

const bullets = log => (log.length ? `\n${log.map(l => `• ${l}`).join('\n')}` : '');

// say(text) replies to Janet; from = the business phone number ID the command arrived on
async function run({ text, say, from = null }, d = realDeps()) {
  const p = parse(text);
  if (!p) return say(USAGE);
  const found = await resolve(normalise(p.target), d);
  if (found.error) return say(found.error);
  const chatId = found.fields.Phone;
  const ref = normalise(p.target).ref;
  const instruction = ref ? `About order ${ref}: ${p.instruction}` : p.instruction;
  // One thing at a time per chat, in step with the customer's own messages
  return d.conversations.enqueue(chatId, () => carryOut({ chatId, found, instruction, say, from }, d));
}

async function carryOut({ chatId, found, instruction, say, from }, d) {
  const conv = await d.conversations.load(chatId, { userId: found.fields['WhatsApp user ID'] || undefined });
  const username = conv.fields['WhatsApp username'] || null;
  const who = `${d.wa.chatLabel(chatId, username)}${conv.fields.Name ? ` (${conv.fields.Name})` : ''}`;
  const last = conv.fields['Last message at'] || null;

  if (last && d.now() - new Date(last).getTime() > WINDOW_MS) {
    return say(`⚠️ ${who} last wrote more than 23 hours ago, and WhatsApp won't deliver a free message from Joy after 24 hours. Nothing was done. Write to them from the WhatsApp Business app, and change the order yourself in Airtable if needed.`);
  }

  const admin = { log: [] };
  let out;
  try {
    out = await d.agent.reply({ conv, chatId, phone: d.conversations.contactPhone(conv, chatId), username, profileName: conv.fields.Name, instruction, prevAt: last, phoneNumberId: from, admin });
  } catch (e) {
    console.error(`[tell ${chatId}]`, e);
    return say(`⚠️ Joy couldn't carry that out for ${who}: ${String(e.message).slice(0, 200)}. Nothing was sent to them.${bullets(admin.log)}`);
  }

  const reply = (out.text || '').trim();
  if (out.refused || !reply) {
    return say(`⚠️ Joy had nothing to send to ${who}. Nothing was sent.${bullets(admin.log)}`);
  }
  if (reply.startsWith(NOTE_MARK)) {
    return say(`🙋 Joy couldn't finish this for ${who}: ${reply.slice(NOTE_MARK.length).trim()}\nNothing was sent to them.${bullets(admin.log)}`);
  }

  try {
    await d.wa.sendText(chatId, reply, { from });
  } catch (e) {
    return say(`⚠️ Joy wrote this for ${who} but WhatsApp wouldn't deliver it: ${String(e.message).slice(0, 200)}${bullets(admin.log)}\n\nThe message, to send yourself:\n${reply}`);
  }

  await d.conversations.save(conv, tidyHistory(out.messages, admin.log));
  // A chat Joy herself handed over (it needed attention) goes back to her; one Janet took over stays hers
  const handedOver = conv.fields['Bot paused'] && conv.fields['Needs attention'];
  if (handedOver) await d.conversations.release(conv);
  const stillPaused = !handedOver && d.conversations.isPaused(conv);

  return say([
    `✓ Sent to ${who}:`,
    `"${reply}"`,
    bullets(admin.log).trim(),
    handedOver ? 'Joy is back on in this chat.' : stillPaused ? `Joy is still paused in this chat (you took over). Send #release ${chatId} to hand it back.` : null,
  ].filter(Boolean).join('\n'));
}

module.exports = { run, parse, normalise, resolve, tidyHistory, USAGE };
