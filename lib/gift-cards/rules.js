// Pure rules: no I/O, no clock unless passed in. Everything here is unit tested.
const crypto = require('crypto');
const cfg = require('./config');

// No 0, O, 1, I or L, so a code read aloud or typed from a screenshot can't be misread.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateCode() {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return `BB-${pick()}-${pick()}`;
}
const CODE_RE = new RegExp(`^BB-[${ALPHABET}]{4}-[${ALPHABET}]{4}$`);
// People type codes in any case, with spaces or no hyphens. Returns the canonical form or null.
function normaliseCode(input) {
  const s = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== 10 || !s.startsWith('BB')) return null;
  const c = `BB-${s.slice(2, 6)}-${s.slice(6)}`;
  return CODE_RE.test(c) ? c : null;
}
const maskCode = (code) => (CODE_RE.test(code || '') ? `${code.slice(0, 7)}-••••` : 'BB-••••-••••');
const formatRef = (year, n) => `GC-${year}-${String(n).padStart(5, '0')}`;
const REF_RE = /^GC-(\d{4})-(\d{5})$/;

function validateAmount(v) {
  const n = typeof v === 'string' ? Number(v.replace(/[,\s]/g, '')) : v;
  if (!Number.isInteger(n) || n < cfg.minAmount || n > cfg.maxAmount || n % cfg.step !== 0) {
    return { ok: false, error: 'Enter KSh 1,000 to 50,000, in steps of 100.' };
  }
  return { ok: true, value: n };
}

// Kenyan mobile numbers only: 07xx, 01xx, 7xx, 1xx, 2547xx, +2547xx → +254XXXXXXXXX
function normalisePhone(input) {
  let d = String(input || '').replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1);
  else if (/^[17]\d{8}$/.test(d)) d = '254' + d;
  return /^254[17]\d{8}$/.test(d) ? '+' + d : null;
}

const clean = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[ \t]+/g, ' ').trim();

// The builder's inputs → clean values, or a map of field errors.
function validateRequest(input) {
  const errors = {};
  const out = {};
  if (!cfg.designs[input && input.design]) errors.design = 'Choose a design.';
  else out.design = input.design;
  const a = validateAmount(input && input.amount);
  if (!a.ok) errors.amount = a.error; else out.amount = a.value;
  for (const [k, label] of [['to', 'To'], ['from', 'From']]) {
    const v = clean(input && input[k]);
    if (!v) errors[k] = `Enter who the card is ${k === 'to' ? 'for' : 'from'}.`;
    else if (v.length > cfg.nameMax) errors[k] = `${label} can be up to ${cfg.nameMax} characters.`;
    else out[k] = v;
  }
  const msg = clean(input && input.message);
  if (msg.length > cfg.messageMax) errors.message = `Keep your message to ${cfg.messageMax} characters.`;
  else out.message = msg;
  const phone = normalisePhone(input && input.phone);
  if (!phone) errors.phone = 'Enter a Kenyan mobile number, like 0712 345 678.';
  else out.phone = phone;
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: out };
}

// Card dates are Nairobi dates (EAT, UTC+3, no daylight saving): a card issued at 01:00 on 13 Dec is a 13 Dec card.
const EAT = 3 * 3600 * 1000;
// 3 months from the day of issue (payment confirmed), to the end of that day in Nairobi (issued 12 Dec 2026 → valid until 12 Mar 2027).
function expiryFrom(issuedAt) {
  const d = new Date(new Date(issuedAt).getTime() + EAT);
  const y = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + cfg.validityMonths) / 12);
  const m = (d.getUTCMonth() + cfg.validityMonths) % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last), 23, 59, 59) - EAT).toISOString();
}

// Shown on the card: "12 Dec 2027"
function formatDate(iso) {
  const d = new Date(new Date(iso).getTime() + EAT);
  return `${d.getUTCDate()} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
const formatKsh = (n) => 'KSh ' + Number(n).toLocaleString('en-KE');

module.exports = { ALPHABET, generateCode, normaliseCode, maskCode, formatRef, REF_RE, validateAmount, normalisePhone, validateRequest, expiryFrom, formatDate, formatKsh };
