// Meta WhatsApp Cloud API: signature check, parsing webhooks, sending replies, media download.
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');

// Test chat (/test page): everything Joy would send during a test message is collected here
// instead of going to WhatsApp. Test customers use made-up numbers starting 2540000.
const testCapture = new AsyncLocalStorage();
const isTestNumber = to => String(to).startsWith('2540000') || String(to).startsWith('KE.TEST');

// Customers who use a WhatsApp username may reach us WITHOUT a phone number: Meta then
// identifies them only by a business-scoped user ID (BSUID, e.g. "KE.1349120865530274"),
// and we reply to that ID with "recipient" instead of "to". A chat ID is a phone number
// (digits) or a BSUID.
const isUserId = id => /^[A-Z]{2}\.[A-Za-z0-9.]+$/.test(String(id || ''));
const isPhone = id => /^\d{7,15}$/.test(String(id || ''));
const recipientFields = id => isUserId(id) ? { recipient: id } : { to: id };
// Who the team means in a command: a user ID, a username (with or without "@") or a phone number.
// WhatsApp wraps a copied @username in invisible direction marks, which are dropped first.
const cleanTarget = arg => String(arg || '').replace(/\p{Cf}/gu, '').trim();
function chatTarget(arg) {
  const s = cleanTarget(arg);
  if (isUserId(s) || s.startsWith('@')) return s;
  if (/^[a-z0-9._]*[a-z][a-z0-9._]*$/i.test(s)) return `@${s}`;
  return s.replace(/\D/g, '').replace(/^0/, '254');
}
// How a chat is named in alerts to the team
const chatLabel = (id, username) => isUserId(id) ? (username ? `@${username} (no number shared)` : 'a WhatsApp username customer (no number shared)') : `+${id}`;
function captured(to, text) {
  const store = testCapture.getStore();
  if (store) { store.outbox.push({ to, text }); return true; }
  if (isTestNumber(to)) { console.log(`[test number ${to}] not sent: ${String(text).slice(0, 80)}`); return true; }
  return false;
}
const { config } = require('./config');

const graph = path => `https://graph.facebook.com/${config.meta.graphVersion}/${path}`;
const authHeaders = () => ({ Authorization: `Bearer ${config.meta.accessToken}` });

// Meta signs each webhook body with the app secret (header X-Hub-Signature-256: sha256=<hex>)
function validSignature(rawBody, header) {
  if (!config.meta.appSecret || !header || !header.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', config.meta.appSecret).update(rawBody).digest('hex');
  const given = header.slice('sha256='.length);
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

// Turns a webhook body into a flat list of events:
//   { kind: 'message', from, phone, userId, username, name, id, type, text, mediaId, mimeType, location, timestamp }
//   { kind: 'echo', to, userId, id, type, text }   (a person replied from the WhatsApp Business app — coexistence)
// "from"/"to" is the chat ID: the phone number when Meta sends it, else the BSUID.
function parseWebhook(body) {
  const events = [];
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const contactFor = (phone, userId) => (v.contacts || []).find(c => (userId && c.user_id === userId) || (phone && c.wa_id === phone)) || {};
      for (const m of v.messages || []) {
        if (m.type === 'system') { console.log(`[webhook] system message ignored: ${m.system?.type || '?'} ${m.system?.body || ''}`); continue; }
        const chatId = m.from || m.from_user_id;
        if (!chatId) { console.warn('[webhook] message with no phone number and no user ID — ignored:', JSON.stringify(m).slice(0, 300)); continue; }
        const contact = contactFor(m.from, m.from_user_id);
        const ev = {
          kind: 'message', from: chatId, phone: m.from || null, userId: m.from_user_id || contact.user_id || null,
          username: contact.profile?.username || null, name: contact.profile?.name || null,
          id: m.id, type: m.type, timestamp: Number(m.timestamp) || null, text: null, phoneNumberId: v.metadata?.phone_number_id || null,
        };
        if (m.type === 'text') ev.text = m.text?.body || '';
        else if (m.type === 'image' || m.type === 'document' || m.type === 'sticker') { ev.mediaId = m[m.type]?.id; ev.mimeType = m[m.type]?.mime_type; ev.text = m[m.type]?.caption || ''; }
        else if (m.type === 'location') ev.location = { lat: m.location?.latitude, lng: m.location?.longitude, name: m.location?.name, address: m.location?.address };
        else if (m.type === 'button') ev.text = m.button?.text || '';
        else if (m.type === 'interactive') ev.text = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '';
        else if (m.type === 'contacts') ev.text = (m.contacts || []).map(c => `${c.name?.formatted_name || 'Contact'}: ${(c.phones || []).map(p => p.phone || p.wa_id).filter(Boolean).join(', ') || 'no number'}${c.origin === 'contact_request' ? ' (their own number, shared from the request button)' : ''}`).join('; ');
        else if (m.type === 'reaction') continue; // ignore emoji reactions
        // A customer edited or deleted ("revoke") an earlier message: ignore it — Joy never asks
        // them to resend it (user rule 2026-12-10)
        if (m.type === 'edit' || m.type === 'revoke' || m.edit || m.revoke) { console.log(`[webhook] ${m.type} from ${chatId} ignored`); continue; }
        events.push(ev);
      }
      // Delivery reports. Meta accepts a message first and reports failures (e.g. 131047, the
      // 24-hour window is closed) a few seconds later in a status webhook.
      for (const s of v.statuses || []) {
        events.push({ kind: 'status', id: s.id, status: s.status, recipient: s.recipient_id, errors: s.errors || [] });
      }
      for (const e of v.message_echoes || []) {
        if (['edit', 'revoke', 'unsupported'].includes(e.type)) continue; // Janet edited/deleted a message: nothing new to remember
        events.push({ kind: 'echo', to: e.to || e.to_user_id, userId: e.to_user_id || null, id: e.id, type: e.type, text: e.text?.body || (e.type === 'reaction' ? `[reacted ${e.reaction?.emoji || ''}]` : `[${e.type}${e[e.type]?.caption ? `: ${e[e.type].caption}` : ''}]`), phoneNumberId: v.metadata?.phone_number_id || null });
      }
    }
  }
  return events;
}

async function post(path, body) {
  const res = await fetch(graph(path), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`WhatsApp API error ${res.status}: ${data.error?.message || JSON.stringify(data).slice(0, 200)}`);
    err.code = data.error?.code;
    throw err;
  }
  return data;
}

// WhatsApp allows 4,096 characters; shorter chunks read better on a phone. Splits on blank lines.
function splitMessage(text, max = 1500) {
  const parts = [];
  let cur = '';
  for (const para of String(text).split(/\n{2,}/)) {
    const next = cur ? `${cur}\n\n${para}` : para;
    if (next.length <= max) { cur = next; continue; }
    if (cur) parts.push(cur);
    if (para.length <= max) { cur = para; continue; }
    // A single very long paragraph: cut at line breaks, then spaces
    let rest = para;
    while (rest.length > max) {
      let cut = rest.lastIndexOf('\n', max);
      if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
      if (cut < max / 2) cut = max;
      parts.push(rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut).trimStart();
    }
    cur = rest;
  }
  if (cur) parts.push(cur);
  return parts;
}

// preview: false stops WhatsApp adding a link preview card (used for team alerts)
async function sendText(to, text, { preview = true, from = null } = {}) {
  if (captured(to, text)) return [];
  const ids = [];
  for (const body of splitMessage(text)) {
    if (config.dryRun) { console.log(`[DRY RUN → ${to}]\n${body}\n`); continue; }
    const res = await post(`${from || config.meta.phoneNumberId}/messages`, {
      messaging_product: 'whatsapp', recipient_type: 'individual', ...recipientFields(to), type: 'text',
      text: { body, preview_url: preview },
    });
    if (res?.messages?.[0]?.id) ids.push(res.messages[0].id);
  }
  return ids; // Meta's message IDs — a later "failed" status webhook refers to these
}

// A photo by URL (JPEG/PNG up to 5 MB). Returns Meta's message IDs like sendText.
async function sendImage(to, link, { caption = null, from = null } = {}) {
  if (captured(to, `[photo] ${caption ? `${caption} ` : ''}${link}`)) return [];
  if (config.dryRun) { console.log(`[DRY RUN photo → ${to}] ${link}`); return []; }
  const res = await post(`${from || config.meta.phoneNumberId}/messages`, {
    messaging_product: 'whatsapp', recipient_type: 'individual', ...recipientFields(to), type: 'image',
    image: { link, ...(caption ? { caption } : {}) },
  });
  return res?.messages?.[0]?.id ? [res.messages[0].id] : [];
}

// An emoji reaction on one of the customer's messages (e.g. 👍🏽 on "Okay, thanks").
async function sendReaction(to, messageId, emoji, { from = null } = {}) {
  if (captured(to, `[reaction ${emoji}]`)) return [];
  if (config.dryRun) { console.log(`[DRY RUN reaction ${emoji} → ${to}]`); return []; }
  const res = await post(`${from || config.meta.phoneNumberId}/messages`, {
    messaging_product: 'whatsapp', recipient_type: 'individual', ...recipientFields(to), type: 'reaction',
    reaction: { message_id: messageId, emoji },
  });
  return res?.messages?.[0]?.id ? [res.messages[0].id] : [];
}

// An approved message template (needed to message someone who hasn't chatted in 24 hours).
// bodyParams fill {{1}}, {{2}}, … in the template body.
async function sendTemplate(to, name, language, bodyParams = []) {
  if (captured(to, `[template ${name}] ${bodyParams.join(' | ')}`)) return [];
  if (config.dryRun) { console.log(`[DRY RUN template ${name} → ${to}] ${bodyParams.join(' | ')}`); return []; }
  const res = await post(`${config.meta.phoneNumberId}/messages`, {
    messaging_product: 'whatsapp', ...recipientFields(to), type: 'template',
    template: {
      name, language: { code: language },
      components: bodyParams.length ? [{ type: 'body', parameters: bodyParams.map(text => ({ type: 'text', text: String(text) })) }] : [],
    },
  });
  return res?.messages?.[0]?.id ? [res.messages[0].id] : []; // for the later delivery report
}

// Blue ticks + "typing…" while Joy works on the reply
async function markReadAndTyping(messageId, from = null) {
  if (config.dryRun || testCapture.getStore()) return;
  try {
    await post(`${from || config.meta.phoneNumberId}/messages`, {
      messaging_product: 'whatsapp', status: 'read', message_id: messageId, typing_indicator: { type: 'text' },
    });
  } catch (e) {
    console.warn('[wa] mark-read failed:', e.message);
  }
}

// Downloads an image the customer sent; returns { base64, mimeType } (max ~5 MB for Claude)
async function downloadMedia(mediaId) {
  const metaRes = await fetch(graph(mediaId), { headers: authHeaders(), signal: AbortSignal.timeout(15000) });
  if (!metaRes.ok) throw new Error(`Media lookup failed (${metaRes.status})`);
  const meta = await metaRes.json();
  const fileRes = await fetch(meta.url, { headers: authHeaders(), signal: AbortSignal.timeout(30000) });
  if (!fileRes.ok) throw new Error(`Media download failed (${fileRes.status})`);
  const buf = Buffer.from(await fileRes.arrayBuffer());
  if (buf.length > 5 * 1024 * 1024) throw new Error('Image too large');
  return { base64: buf.toString('base64'), mimeType: meta.mime_type || 'image/jpeg' };
}

module.exports = { cleanTarget, chatTarget, validSignature, parseWebhook, sendText, sendImage, sendReaction, sendTemplate, markReadAndTyping, downloadMedia, splitMessage, testCapture, isTestNumber, isUserId, isPhone, recipientFields, chatLabel };
